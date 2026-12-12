// Small factories for API-shaped data and errors, shared by the suites.
export function apiError({
  status = 401,
  code = 'UNAUTHORIZED',
  message = 'Invalid email or password',
  details,
} = {}) {
  const error = new Error(message);
  error.name = 'ApiError';
  error.code = code;
  error.status = status;
  error.details = details;
  return error;
}

export const sampleAsset = {
  id: '507f1f77bcf86cd799439011',
  type: 'document',
  title: 'Invoice for March',
  description: 'Payment terms and totals.',
  tags: ['finance'],
  status: 'ready',
  chunkCount: 3,
  originalName: 'invoice.pdf',
  mimeType: 'application/pdf',
  sizeBytes: 2048,
  fileUrl: '/api/assets/507f1f77bcf86cd799439011/file',
  thumbnailUrl: null,
  createdAt: '2026-01-05T10:00:00.000Z',
  updatedAt: '2026-01-05T10:00:00.000Z',
};
