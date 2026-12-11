// Background ingestion: one CPU-heavy job at a time, with de-duplication,
// retries and crash recovery. Uploads answer 202 and never wait for this.
import path from 'node:path';
import PQueue from 'p-queue';
import { env } from '../config/env.js';
import { Asset } from '../models/Asset.js';
import { Embedding } from '../models/Embedding.js';
import { AppError } from '../utils/AppError.js';
import { logger } from '../utils/logger.js';
import { chunkText } from './chunkingService.js';
import {
  CLIP_DIM,
  CLIP_MODEL,
  TEXT_DIM,
  TEXT_MODEL,
  embedImage,
  embedTexts,
} from './embeddingService.js';
import { extractText } from './extractionService.js';
import { makeThumbnail } from './imageService.js';
import * as storageService from './storageService.js';

const MAX_ATTEMPTS = 3; // one try plus two retries
const EMBED_BATCH_SIZE = 16;
const RETRY_DELAY_MS = env.NODE_ENV === 'test' ? 25 : 1000;

// Tests replace these functions so no model download happens.
export const ingestionDeps = {
  extractText,
  chunkText,
  embedTexts,
  embedImage,
  makeThumbnail,
};

// Concurrency 1: embedding is CPU-bound and two jobs would compete for it.
const queue = new PQueue({ concurrency: 1 });
// Keys of jobs that are queued, running or waiting for a retry.
const scheduled = new Set();

const jobKey = (assetId, metadataOnly) => `${metadataOnly ? 'meta' : 'full'}:${assetId}`;

// Joins the image metadata exactly as the search text embedding expects it.
function imageMetadataText(asset) {
  return [asset.title, asset.description, asset.tags?.join(', ')]
    .filter((part) => part && String(part).trim())
    .join('. ');
}

// Keeps client-facing errors short and free of stacks or storage paths.
function safeMessage(error) {
  if (error instanceof AppError) return error.message;
  return 'Ingestion failed';
}

async function buildTextEmbeddings(asset) {
  const text = await ingestionDeps.extractText(asset);
  const chunks = ingestionDeps.chunkText(text, { size: 800, overlap: 100 });
  if (chunks.length === 0) throw new AppError('UNPROCESSABLE', 422, 'No chunks to embed');

  const vectors = [];
  // Batch calls keep one model forward pass from growing without a limit.
  for (let start = 0; start < chunks.length; start += EMBED_BATCH_SIZE) {
    const batch = chunks.slice(start, start + EMBED_BATCH_SIZE);
    const batchVectors = await ingestionDeps.embedTexts(batch.map((chunk) => chunk.text));
    vectors.push(...batchVectors);
  }

  return {
    chunkCount: chunks.length,
    thumbnailPath: null,
    embeddings: chunks.map((chunk, position) => ({
      orgId: asset.orgId,
      assetId: asset._id,
      modality: 'text',
      model: TEXT_MODEL,
      dim: TEXT_DIM,
      chunkIndex: chunk.index,
      text: chunk.text,
      vector: vectors[position],
    })),
  };
}

async function buildImageEmbeddings(asset) {
  if (!asset.storagePath) throw new AppError('UNPROCESSABLE', 422, 'Image has no stored file');

  const sourcePath = storageService.resolvePath(asset.storagePath);
  const thumbnailAbs = path.join(
    storageService.orgDir(asset.orgId),
    'thumbnails',
    `${asset._id}.webp`,
  );
  storageService.ensureDir(path.dirname(thumbnailAbs));
  await ingestionDeps.makeThumbnail(sourcePath, thumbnailAbs, 320);
  const thumbnailPath = storageService.toRelative(thumbnailAbs);

  const metadataText = imageMetadataText(asset);
  const [imageVector, [textVector]] = await Promise.all([
    ingestionDeps.embedImage(sourcePath),
    ingestionDeps.embedTexts([metadataText]),
  ]);

  return {
    chunkCount: 1,
    thumbnailPath,
    embeddings: [
      {
        orgId: asset.orgId,
        assetId: asset._id,
        modality: 'image',
        model: CLIP_MODEL,
        dim: CLIP_DIM,
        chunkIndex: 0,
        vector: imageVector,
      },
      {
        orgId: asset.orgId,
        assetId: asset._id,
        modality: 'text',
        model: TEXT_MODEL,
        dim: TEXT_DIM,
        chunkIndex: 0,
        text: metadataText,
        vector: textVector,
      },
    ],
  };
}

// Replaces all embeddings for one asset, then marks it ready. If the row was
// deleted while we worked, the new rows and thumbnail are removed again.
async function storeResult(asset, result) {
  await Embedding.deleteMany({ assetId: asset._id, orgId: asset.orgId });
  await Embedding.insertMany(result.embeddings);

  const updated = await Asset.updateOne(
    { _id: asset._id, orgId: asset.orgId },
    {
      status: 'ready',
      chunkCount: result.chunkCount,
      errorMessage: null,
      ...(result.thumbnailPath ? { thumbnailPath: result.thumbnailPath } : {}),
    },
  );

  if (updated.matchedCount === 0) {
    await Embedding.deleteMany({ assetId: asset._id, orgId: asset.orgId });
    if (result.thumbnailPath) await storageService.deleteFile(result.thumbnailPath);
  }
}

export async function processAsset(assetId) {
  const asset = await Asset.findById(assetId);
  // Deleted before the job ran: nothing to do, no rows written.
  if (!asset) return;

  const started = await Asset.updateOne(
    { _id: asset._id, orgId: asset.orgId },
    { status: 'processing', errorMessage: null },
  );
  if (started.matchedCount === 0) return;

  const result =
    asset.type === 'image' ? await buildImageEmbeddings(asset) : await buildTextEmbeddings(asset);

  await storeResult(asset, result);
}

// PATCH of an image only changes the text embedding; the CLIP vector is kept.
export async function reindexImageMetadata(assetId) {
  const asset = await Asset.findById(assetId);
  if (!asset || asset.type !== 'image') return;

  const text = imageMetadataText(asset);
  const [vector] = await ingestionDeps.embedTexts([text]);
  if (!(await Asset.exists({ _id: asset._id }))) return;

  await Embedding.deleteMany({ assetId: asset._id, orgId: asset.orgId, modality: 'text' });
  await Embedding.create({
    orgId: asset.orgId,
    assetId: asset._id,
    modality: 'text',
    model: TEXT_MODEL,
    dim: TEXT_DIM,
    chunkIndex: 0,
    text,
    vector,
  });
}

// Counts one attempt. Returns true when another try is allowed.
async function handleFailure(assetId, error) {
  logger.error(`Ingestion failed for asset ${assetId}:`, error);
  const asset = await Asset.findByIdAndUpdate(assetId, { $inc: { attempts: 1 } }, { new: true });
  if (!asset) return false;

  if (asset.attempts < MAX_ATTEMPTS) return true;

  await Asset.updateOne({ _id: assetId }, { status: 'failed', errorMessage: safeMessage(error) });
  return false;
}

export function enqueueIngestion(assetOrId, { metadataOnly = false, delayMs = 0 } = {}) {
  const assetId = assetOrId?._id ?? assetOrId;
  const key = jobKey(String(assetId), metadataOnly);

  // Uploading and patching the same asset must not build two copies of the work.
  if (scheduled.has(key)) return false;
  scheduled.add(key);

  const run = async () => {
    let retry = false;
    try {
      if (metadataOnly) await reindexImageMetadata(assetId);
      else {
        const started = performance.now();
        await processAsset(assetId);
        logger.info(`Asset ${assetId} ingested in ${Math.round(performance.now() - started)} ms`);
      }
    } catch (error) {
      // A metadata-only failure leaves the existing vectors in place.
      if (!metadataOnly) retry = await handleFailure(assetId, error);
      else logger.error(`Metadata re-index failed for asset ${assetId}:`, error);
    } finally {
      scheduled.delete(key);
      if (retry) enqueueIngestion(assetId, { delayMs: RETRY_DELAY_MS });
    }
  };

  if (delayMs > 0) {
    // Back off so a temporary failure does not spin; unref keeps shutdown clean.
    const timer = setTimeout(() => queue.add(run).catch(() => {}), delayMs);
    timer.unref?.();
  } else {
    queue.add(run).catch(() => {});
  }

  return true;
}

// Crash recovery: anything left pending or processing is queued again.
export async function requeueUnfinished() {
  const assets = await Asset.find({ status: { $in: ['pending', 'processing'] } }).select('_id');
  for (const asset of assets) enqueueIngestion(asset._id);
  return assets.length;
}

// Test helper: resolves when the queue and running job are done.
export function ingestionIdle() {
  return queue.onIdle();
}
