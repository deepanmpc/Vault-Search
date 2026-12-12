// Storage helpers without HTTP: the traversal guard, idempotent deletes and the
// response headers that keep a client filename harmless.
import fsp from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { env } from '../../src/config/env.js';
import * as storageService from '../../src/services/storageService.js';

const ROOT = path.resolve(env.UPLOAD_DIR);
const orgDir = path.join(ROOT, 'org-1');

beforeAll(async () => {
  await fsp.mkdir(orgDir, { recursive: true });
  await fsp.writeFile(path.join(orgDir, 'note.txt'), 'hello');
});

afterAll(async () => {
  await fsp.rm(ROOT, { recursive: true, force: true });
});

describe('resolvePath', () => {
  it('resolves a stored path inside UPLOAD_DIR', () => {
    expect(storageService.resolvePath('org-1/note.txt')).toBe(path.join(orgDir, 'note.txt'));
  });

  it.each(['../outside.txt', 'org-1/../../outside.txt', '/etc/passwd'])(
    'refuses %s',
    (candidate) => {
      expect(() => storageService.resolvePath(candidate)).toThrowError(
        expect.objectContaining({ code: 'NOT_FOUND', status: 404 }),
      );
    },
  );
});

describe('paths and deletes', () => {
  it('stores paths relative to UPLOAD_DIR with forward slashes', () => {
    expect(storageService.toRelative(path.join(orgDir, 'note.txt'))).toBe('org-1/note.txt');
  });

  it('deletes a file and stays quiet when it is already gone', async () => {
    const target = path.join(orgDir, 'temporary.txt');
    await fsp.writeFile(target, 'x');

    await storageService.deleteFile('org-1/temporary.txt');
    await expect(fsp.access(target)).rejects.toThrow();

    // Calling it twice must not throw: delete is idempotent.
    await expect(storageService.deleteFile('org-1/temporary.txt')).resolves.toBeUndefined();
    await expect(storageService.deleteFile(undefined)).resolves.toBeUndefined();
    await expect(storageService.deleteAbsolute(undefined)).resolves.toBeUndefined();
  });

  it('deletes a partial multer file by its absolute path', async () => {
    const target = path.join(orgDir, 'partial.bin');
    await fsp.writeFile(target, 'x');

    await storageService.deleteAbsolute(target);

    await expect(fsp.access(target)).rejects.toThrow();
  });
});

describe('streamFile', () => {
  it('sets a safe inline header and sends the file', async () => {
    const sent = {};
    const res = {
      setHeader(name, value) {
        sent[name] = value;
      },
      sendFile(file) {
        sent.file = file;
      },
    };

    await storageService.streamFile(res, 'org-1/note.txt', {
      mimeType: 'text/plain',
      filename: 'my "note"\n.txt',
    });

    expect(sent['Content-Type']).toBe('text/plain');
    expect(sent['Content-Disposition']).toBe('inline; filename="my note.txt"');
    expect(sent.file).toBe(path.join(orgDir, 'note.txt'));
  });

  it('uses attachment when asked, and falls back for a missing mime type', async () => {
    const sent = {};
    const res = {
      setHeader(name, value) {
        sent[name] = value;
      },
      sendFile() {},
    };

    await storageService.streamFile(res, 'org-1/note.txt', { inline: false, filename: '' });

    expect(sent['Content-Type']).toBe('application/octet-stream');
    expect(sent['Content-Disposition']).toBe('attachment; filename="download"');
  });

  it('throws NOT_FOUND for a file that is not on disk', async () => {
    await expect(
      storageService.streamFile({ setHeader() {}, sendFile() {} }, 'org-1/missing.txt'),
    ).rejects.toThrowError(expect.objectContaining({ code: 'NOT_FOUND' }));
  });
});
