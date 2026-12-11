// Everything about assets: create, list, read, update, delete, stats, status helpers.
// Every query takes orgId so one tenant can never see another tenant's rows.
import path from 'node:path';
import mongoose from 'mongoose';
import { Asset } from '../models/Asset.js';
import { Embedding } from '../models/Embedding.js';
import { AppError } from '../utils/AppError.js';
import { enqueueIngestion } from './ingestionQueue.js';
import * as storageService from './storageService.js';

// Removes internal fields (storage paths, note body) and adds the URLs the client uses.
export function toPublicAsset(asset) {
  const id = asset._id.toString();
  const hasFile = Boolean(asset.storagePath);

  return {
    id,
    type: asset.type,
    title: asset.title,
    description: asset.description ?? '',
    tags: asset.tags ?? [],
    status: asset.status,
    errorMessage: asset.errorMessage ?? null,
    chunkCount: asset.chunkCount ?? 0,
    originalName: asset.originalName ?? null,
    mimeType: asset.mimeType ?? null,
    sizeBytes: asset.sizeBytes ?? null,
    fileUrl: hasFile ? `/api/assets/${id}/file` : null,
    thumbnailUrl: asset.thumbnailPath ? `/api/assets/${id}/thumbnail` : null,
    createdAt: asset.createdAt,
    updatedAt: asset.updatedAt,
  };
}

// Detail responses include the note body so the client can render it.
// List responses stay lean, and files never expose their storage paths.
export function toPublicAssetDetail(asset) {
  const publicAsset = toPublicAsset(asset);
  if (asset.type === 'note') publicAsset.noteContent = asset.noteContent ?? '';
  return publicAsset;
}

function deriveType(mimeType) {
  return mimeType.startsWith('image/') ? 'image' : 'document';
}

// "Q3 report.pdf" -> "Q3 report". Titles are capped at the schema limit.
function titleFromFilename(originalName) {
  const base = path.basename(originalName ?? 'upload', path.extname(originalName ?? ''));
  return (base.trim() || 'Untitled').slice(0, 150);
}

function assertCanModify(asset, actor) {
  const isOwner = asset.ownerId.toString() === actor.id;
  if (!isOwner && actor.role !== 'admin') {
    throw new AppError('FORBIDDEN', 403, 'You can only change your own assets');
  }
}

export async function createFromUpload(owner, file, meta) {
  const relativePath = storageService.toRelative(file.path);

  try {
    const asset = await Asset.create({
      orgId: owner.orgId,
      ownerId: owner.id,
      type: deriveType(file.mimetype),
      title: meta.title ?? titleFromFilename(file.originalname),
      description: meta.description ?? '',
      tags: meta.tags ?? [],
      originalName: file.originalname,
      mimeType: file.mimetype,
      sizeBytes: file.size,
      storagePath: relativePath,
      status: 'pending',
    });

    enqueueIngestion(asset);
    return toPublicAsset(asset);
  } catch (error) {
    // The row is the record of the file; without it the file is an orphan.
    await storageService.deleteFile(relativePath);
    throw error;
  }
}

export async function createNote(owner, input) {
  const asset = await Asset.create({
    orgId: owner.orgId,
    ownerId: owner.id,
    type: 'note',
    title: input.title,
    tags: input.tags ?? [],
    noteContent: input.content,
    status: 'pending',
  });

  enqueueIngestion(asset);
  return toPublicAsset(asset);
}

export async function list(orgId, { type, status, tag, page = 1, limit = 20 }) {
  const filter = { orgId };
  if (type) filter.type = type;
  if (status) filter.status = status;
  if (tag) filter.tags = tag.toLowerCase();

  const [items, total] = await Promise.all([
    Asset.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Asset.countDocuments(filter),
  ]);

  return { items: items.map(toPublicAsset), total, page, limit };
}

// Dashboard totals, grouped by type and by status in one database round trip
// per grouping. Missing keys are filled with zero so the client has a stable shape.
export async function stats(orgId) {
  const tenantId = new mongoose.Types.ObjectId(orgId);
  const [typeRows, statusRows, total] = await Promise.all([
    Asset.aggregate([
      { $match: { orgId: tenantId } },
      { $group: { _id: '$type', count: { $sum: 1 } } },
    ]),
    Asset.aggregate([
      { $match: { orgId: tenantId } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
    Asset.countDocuments({ orgId: tenantId }),
  ]);

  const fill = (keys, rows) =>
    Object.fromEntries(
      keys.map((key) => [key, rows.find((row) => row._id === key)?.count ?? 0]),
    );

  return {
    byType: fill(['document', 'image', 'note'], typeRows),
    byStatus: fill(['pending', 'processing', 'ready', 'failed'], statusRows),
    total,
  };
}

export async function getById(orgId, assetId) {
  const asset = await Asset.findOne({ _id: assetId, orgId });
  if (!asset) throw new AppError('NOT_FOUND', 404, 'Asset not found');
  return asset;
}

export async function update(actor, assetId, patch) {
  const asset = await getById(actor.orgId, assetId);
  assertCanModify(asset, actor);

  for (const field of ['title', 'description', 'tags']) {
    if (patch[field] !== undefined) asset[field] = patch[field];
  }

  const metadataChanged = ['title', 'description', 'tags'].some(
    (field) => patch[field] !== undefined,
  );
  await asset.save();

  // An image's text embedding is built from its metadata. Refresh that one row
  // and keep the CLIP image vector, which does not depend on the title.
  if (metadataChanged && asset.type === 'image') {
    enqueueIngestion(asset._id, { metadataOnly: true });
  }

  return toPublicAsset(asset);
}

export async function remove(actor, assetId) {
  const asset = await getById(actor.orgId, assetId);
  assertCanModify(asset, actor);

  await Embedding.deleteMany({ assetId: asset._id, orgId: asset.orgId });
  // Delete files before the row: if a file delete fails, the path is still known.
  await storageService.deleteFile(asset.storagePath);
  await storageService.deleteFile(asset.thumbnailPath);
  await asset.deleteOne();
}

export async function reprocess(actor, assetId) {
  const asset = await getById(actor.orgId, assetId);
  assertCanModify(asset, actor);

  if (asset.status !== 'failed') {
    throw new AppError('CONFLICT', 409, 'Only failed assets can be reprocessed');
  }

  // Fresh run: clear the old error and give the retry budget back.
  asset.status = 'pending';
  asset.errorMessage = null;
  asset.attempts = 0;
  await asset.save();

  enqueueIngestion(asset);
  return toPublicAsset(asset);
}

// Status helpers for the ingestion queue in step 5. Kept here so the asset
// lifecycle has one owner.
export async function markProcessing(assetId) {
  await Asset.updateOne({ _id: assetId }, { status: 'processing' });
}

export async function markReady(assetId, chunkCount = 0) {
  await Asset.updateOne(
    { _id: assetId },
    { status: 'ready', chunkCount, errorMessage: null },
  );
}

export async function markFailed(assetId, message) {
  await Asset.updateOne(
    { _id: assetId },
    { $inc: { attempts: 1 }, $set: { status: 'failed', errorMessage: message } },
  );
}
