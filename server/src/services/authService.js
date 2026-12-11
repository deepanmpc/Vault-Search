// Business logic for accounts: register an org, log in, manage members.
// Controllers pass plain data in; this file owns bcrypt, JWT and tenant rules.
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { Organization } from '../models/Organization.js';
import { User } from '../models/User.js';
import { AppError } from '../utils/AppError.js';

const BCRYPT_ROUNDS = 10;

// A real hash of a throwaway password. When the email is unknown we still run bcrypt,
// so response time does not reveal whether the account exists.
const DUMMY_HASH = '$2a$10$LwHNFylwwHEM03x.5IVsruv.eHRI9EwOHugVzqwvGABLWexDtsX2C';

// Only these fields may leave the API. passwordHash is never included.
export function toPublicUser(user) {
  return {
    id: user._id.toString(),
    orgId: user.orgId.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt,
  };
}

export function toPublicOrganization(organization) {
  return {
    id: organization._id.toString(),
    name: organization.name,
    createdAt: organization.createdAt,
  };
}

// The payload is the contract every later route trusts: sub, orgId, role. Nothing else.
function signToken(user) {
  return jwt.sign(
    { sub: user._id.toString(), orgId: user.orgId.toString(), role: user.role },
    env.JWT_SECRET,
    { expiresIn: env.JWT_EXPIRES_IN },
  );
}

async function hashPassword(password) {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

async function assertEmailIsFree(email) {
  if (await User.exists({ email })) {
    throw new AppError('CONFLICT', 409, 'A user with this email already exists');
  }
}

export async function registerOrganization(input) {
  await assertEmailIsFree(input.email);

  const organization = await Organization.create({ name: input.orgName });

  try {
    const user = await User.create({
      orgId: organization._id,
      name: input.name,
      email: input.email,
      passwordHash: await hashPassword(input.password),
      role: 'admin',
    });

    return {
      token: signToken(user),
      user: toPublicUser(user),
      organization: toPublicOrganization(organization),
    };
  } catch (error) {
    // No Mongo transactions on a plain local server, so undo by hand: no orphan orgs.
    await Organization.deleteOne({ _id: organization._id });

    // A race between the check above and create still ends as a clean 409.
    if (error?.code === 11000) {
      throw new AppError('CONFLICT', 409, 'A user with this email already exists');
    }
    throw error;
  }
}

export async function login(email, password) {
  // passwordHash is select:false, so ask for it explicitly here only.
  const user = await User.findOne({ email }).select('+passwordHash');
  const passwordMatches = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);

  // One generic error for both cases, so the API never confirms which emails exist.
  if (!user || !passwordMatches) {
    throw new AppError('UNAUTHORIZED', 401, 'Invalid email or password');
  }

  return { token: signToken(user), user: toPublicUser(user) };
}

export async function getMe(userId, orgId) {
  const user = await User.findOne({ _id: userId, orgId });
  if (!user) throw new AppError('UNAUTHORIZED', 401, 'Session is no longer valid');

  const organization = await Organization.findById(orgId);
  if (!organization) throw new AppError('NOT_FOUND', 404, 'Organization not found');

  return { user: toPublicUser(user), organization: toPublicOrganization(organization) };
}

export async function createMember(orgId, input) {
  await assertEmailIsFree(input.email);

  const user = await User.create({
    orgId,
    name: input.name,
    email: input.email,
    passwordHash: await hashPassword(input.password),
    role: input.role,
  });

  return toPublicUser(user);
}

export async function listMembers(orgId) {
  const users = await User.find({ orgId }).sort({ createdAt: 1 });
  return users.map(toPublicUser);
}

export async function deleteMember(actor, targetUserId) {
  // orgId in the filter is the tenant guard: another org's id simply does not match.
  const target = await User.findOne({ _id: targetUserId, orgId: actor.orgId });
  if (!target) throw new AppError('NOT_FOUND', 404, 'User not found');

  if (target._id.toString() === actor.id) {
    throw new AppError('FORBIDDEN', 403, 'You cannot delete your own account');
  }

  if (target.role === 'admin') {
    const adminCount = await User.countDocuments({ orgId: actor.orgId, role: 'admin' });
    if (adminCount <= 1) {
      throw new AppError('FORBIDDEN', 403, 'Cannot delete the last admin');
    }
  }

  await target.deleteOne();
}
