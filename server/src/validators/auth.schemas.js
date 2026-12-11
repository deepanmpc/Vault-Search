// Request schemas for auth and team routes. One schema per accepted body.
import { z } from 'zod';

const email = z.string().trim().toLowerCase().email('Invalid email');
const name = z.string().trim().min(2, 'Name must be at least 2 characters').max(60);
const strongPassword = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .regex(/[A-Za-z]/, 'Password must contain a letter')
  .regex(/[0-9]/, 'Password must contain a digit');

export const registerSchema = z.object({
  orgName: z.string().trim().min(2, 'Organization name must be at least 2 characters').max(80),
  name,
  email,
  password: strongPassword,
});

export const loginSchema = z.object({
  email,
  // No strength rule here: only the stored password matters at login.
  password: z.string().min(1, 'Password is required'),
});

export const createMemberSchema = z.object({
  name,
  email,
  password: strongPassword,
  role: z.enum(['admin', 'member']).default('member'),
});
