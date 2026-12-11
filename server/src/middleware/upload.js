// Multer setup for asset uploads: disk storage, MIME + extension allow-list, size cap.
// Rejected uploads leave no file behind.
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import multer from 'multer';
import { env } from '../config/env.js';
import * as storageService from '../services/storageService.js';
import { AppError } from '../utils/AppError.js';

// Extension -> the MIME types a browser may send for it. Both must match.
const ALLOWED = new Map([
  ['.png', ['image/png']],
  ['.jpg', ['image/jpeg']],
  ['.jpeg', ['image/jpeg']],
  ['.webp', ['image/webp']],
  ['.pdf', ['application/pdf']],
  ['.txt', ['text/plain']],
  // Some clients send text/plain for .md files.
  ['.md', ['text/markdown', 'text/plain']],
]);

function isAllowed(file) {
  const extension = path.extname(file.originalname).toLowerCase();
  return Boolean(ALLOWED.get(extension)?.includes(file.mimetype));
}

const storage = multer.diskStorage({
  destination(req, _file, done) {
    const dir = storageService.orgDir(req.user.orgId);
    storageService.ensureDir(dir);
    done(null, dir);
  },
  filename(_req, file, done) {
    // The stored name is always a random uuid + the original extension.
    // The original filename is only kept as metadata, never used as a path.
    const extension = path.extname(file.originalname).toLowerCase();
    done(null, `${randomUUID()}${extension}`);
  },
});

const uploader = multer({
  storage,
  limits: { fileSize: env.MAX_FILE_MB * 1024 * 1024 },
  fileFilter(_req, file, done) {
    if (isAllowed(file)) return done(null, true);
    return done(
      new AppError(
        'UNSUPPORTED_MEDIA_TYPE',
        415,
        `File type not allowed (${file.mimetype || 'unknown'})`,
      ),
    );
  },
});

// Runs multer, then reports a missing file as a validation error.
export function uploadSingle(req, res, next) {
  uploader.single('file')(req, res, (error) => {
    if (error) {
      // Multer may leave a partial file when the size limit trips.
      const leftover = req.file?.path;
      if (leftover) return storageService.deleteAbsolute(leftover).finally(() => next(error));
      return next(error);
    }

    if (!req.file) {
      return next(new AppError('VALIDATION_ERROR', 400, 'A file is required in the "file" field'));
    }
    return next();
  });
}

// Wraps later middleware (validation, controller) so a rejected upload deletes its file.
export function cleanupOnError(handler) {
  return (req, res, next) => {
    handler(req, res, (error) => {
      if (!error) return next();
      const leftover = req.file?.path;
      if (!leftover) return next(error);
      return storageService.deleteAbsolute(leftover).finally(() => next(error));
    });
  };
}
