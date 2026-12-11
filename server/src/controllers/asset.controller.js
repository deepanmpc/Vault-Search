// Thin HTTP layer for asset routes. Business rules live in assetService.
import * as assetService from '../services/assetService.js';
import * as storageService from '../services/storageService.js';
import { AppError } from '../utils/AppError.js';

export async function upload(req, res) {
  const asset = await assetService.createFromUpload(req.user, req.file, req.body);
  res.status(202).json({ asset });
}

export async function createNote(req, res) {
  const asset = await assetService.createNote(req.user, req.body);
  res.status(202).json({ asset });
}

export async function list(req, res) {
  const result = await assetService.list(req.user.orgId, req.query);
  res.status(200).json(result);
}

export async function get(req, res) {
  const asset = await assetService.getById(req.user.orgId, req.params.id);
  res.status(200).json({ asset: assetService.toPublicAssetDetail(asset) });
}

export async function file(req, res) {
  const asset = await assetService.getById(req.user.orgId, req.params.id);
  if (!asset.storagePath) throw new AppError('NOT_FOUND', 404, 'This asset has no file');

  // Images and PDFs open in the browser; other text files download.
  const inline =
    asset.mimeType?.startsWith('image/') || asset.mimeType === 'application/pdf';

  await storageService.streamFile(res, asset.storagePath, {
    mimeType: asset.mimeType,
    filename: asset.originalName || asset.title,
    inline,
  });
}

export async function thumbnail(req, res) {
  const asset = await assetService.getById(req.user.orgId, req.params.id);
  if (!asset.thumbnailPath) throw new AppError('NOT_FOUND', 404, 'No thumbnail yet');

  await storageService.streamFile(res, asset.thumbnailPath, {
    mimeType: 'image/webp',
    filename: `thumbnail-${asset._id}.webp`,
  });
}

export async function patch(req, res) {
  const asset = await assetService.update(req.user, req.params.id, req.body);
  res.status(200).json({ asset });
}

export async function remove(req, res) {
  await assetService.remove(req.user, req.params.id);
  res.status(204).send();
}

export async function reprocess(req, res) {
  const asset = await assetService.reprocess(req.user, req.params.id);
  res.status(202).json({ asset });
}
