// The server's extension -> MIME allow-list and size cap, repeated for a fast
// first check. The server runs the same rules again; this copy is never trusted.
import { formatBytes } from './format.js';

export const MAX_FILE_MB = 10;

const ALLOWED_TYPES = new Map([
  ['.png', ['image/png']],
  ['.jpg', ['image/jpeg']],
  ['.jpeg', ['image/jpeg']],
  ['.webp', ['image/webp']],
  ['.pdf', ['application/pdf']],
  ['.txt', ['text/plain']],
  // Browsers disagree about the type of a .md file.
  ['.md', ['text/markdown', 'text/plain']],
]);

export const ACCEPT = [...ALLOWED_TYPES.keys()].join(',');

export function fileProblem(file) {
  const extension = `.${file.name.split('.').pop()?.toLowerCase() ?? ''}`;
  const mimes = ALLOWED_TYPES.get(extension);

  if (!mimes) {
    return `${file.name} is not a supported type. Use PNG, JPG, WEBP, PDF, TXT or MD.`;
  }
  if (file.type && !mimes.includes(file.type)) {
    return `${file.name} has a type that does not match its extension.`;
  }
  if (file.size > MAX_FILE_MB * 1024 * 1024) {
    return `${file.name} is ${formatBytes(file.size)}; the limit is ${MAX_FILE_MB} MB.`;
  }
  return null;
}
