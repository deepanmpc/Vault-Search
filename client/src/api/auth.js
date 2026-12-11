// Auth and team endpoints. Components never build URLs or call axios directly.
import { api } from './client.js';

export async function register(payload) {
  const { data } = await api.post('/auth/register', payload);
  return data;
}

export async function login(payload) {
  const { data } = await api.post('/auth/login', payload);
  return data;
}

export async function me() {
  const { data } = await api.get('/auth/me');
  return data;
}

export async function listTeam() {
  const { data } = await api.get('/team');
  return data.items;
}

export async function createMember(payload) {
  const { data } = await api.post('/team', payload);
  return data.user;
}

export async function deleteMember(userId) {
  await api.delete(`/team/${userId}`);
}
