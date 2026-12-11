// Thin HTTP layer for admin team management.
import * as authService from '../services/authService.js';

export async function list(req, res) {
  const items = await authService.listMembers(req.user.orgId);
  res.status(200).json({ items });
}

export async function create(req, res) {
  const user = await authService.createMember(req.user.orgId, req.body);
  res.status(201).json({ user });
}

export async function remove(req, res) {
  await authService.deleteMember(req.user, req.params.userId);
  res.status(204).send();
}
