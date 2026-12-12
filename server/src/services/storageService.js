// All disk access for uploads goes through this file.
// Paths stored in Mongo are relative; clients never see them and never choose them.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';

const ROOT = path.resolve(env.UPLOAD_DIR);

export function orgDir(orgId) {
  return path.join(ROOT, String(orgId));
}

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

// Absolute path (from multer) -> the relative path we store in Mongo.
export function toRelative(absolutePath) {
  return path.relative(ROOT, absolutePath).split(path.sep).join('/');
}

// Resolve a stored path and refuse anything that escapes UPLOAD_DIR.
export function resolvePath(relativePath) {
  const full = path.resolve(ROOT, relativePath);
  if (full !== ROOT && !full.startsWith(ROOT + path.sep)) {
    throw new AppError('NOT_FOUND', 404, 'File not found');
  }
  return full;
}

// Missing files are fine: delete is idempotent.
export async function deleteFile(relativePath) {
  if (!relativePath) return;
  try {
    await fsp.unlink(resolvePath(relativePath));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

// Cleanup for partial multer writes, where we only have the absolute path.
export async function deleteAbsolute(absolutePath) {
  if (!absolutePath) return;
  try {
    await fsp.unlink(absolutePath);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

function safeFilename(name) {
  return (
    String(name ?? 'download')
      .replace(/["\r\n]/g, '')
      .slice(0, 200) || 'download'
  );
}

// Stream a stored file through an authenticated route. Never used from static middleware.
export async function streamFile(res, relativePath, { mimeType, filename, inline = true } = {}) {
  const full = resolvePath(relativePath);
  try {
    await fsp.access(full);
  } catch {
    throw new AppError('NOT_FOUND', 404, 'File not found');
  }

  res.setHeader('Content-Type', mimeType || 'application/octet-stream');
  res.setHeader(
    'Content-Disposition',
    `${inline ? 'inline' : 'attachment'}; filename="${safeFilename(filename)}"`,
  );
  res.sendFile(full);
}
