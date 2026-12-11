// Thin HTTP layer for auth routes: read the request, call the service, send the result.
import * as authService from '../services/authService.js';

export async function register(req, res) {
  const result = await authService.registerOrganization(req.body);
  res.status(201).json(result);
}

export async function login(req, res) {
  const { email, password } = req.body;
  const result = await authService.login(email, password);
  res.status(200).json(result);
}

export async function me(req, res) {
  const result = await authService.getMe(req.user.id, req.user.orgId);
  res.status(200).json(result);
}
