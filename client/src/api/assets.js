// Asset API calls. Components never build paths or read response wrappers.
import { api } from './client.js';

export async function upload(file, { title, description, tags } = {}, onProgress) {
  const form = new FormData();
  form.append('file', file);
  if (title) form.append('title', title);
  if (description) form.append('description', description);
  if (tags?.length) form.append('tags', tags.join(','));

  const { data } = await api.post('/assets/upload', form, {
    // A 10 MB upload on a slow link needs more than the 20 s JSON timeout.
    timeout: 120000,
    onUploadProgress(event) {
      if (!onProgress || !event.total) return;
      onProgress(Math.round((event.loaded / event.total) * 100));
    },
  });
  return data.asset;
}

export async function createNote({ title, content, tags = [] }) {
  const { data } = await api.post('/assets/note', { title, content, tags });
  return data.asset;
}

export async function list({ type, status, tag, page = 1, limit = 20 } = {}) {
  const { data } = await api.get('/assets', { params: { type, status, tag, page, limit } });
  return data;
}

export async function get(id) {
  const { data } = await api.get(`/assets/${id}`);
  return data.asset;
}

export async function update(id, patch) {
  const { data } = await api.patch(`/assets/${id}`, patch);
  return data.asset;
}

export async function remove(id) {
  await api.delete(`/assets/${id}`);
}

export async function reprocess(id) {
  const { data } = await api.post(`/assets/${id}/reprocess`);
  return data.asset;
}

export async function stats() {
  const { data } = await api.get('/stats');
  return data;
}
