// Hybrid search: semantic text, semantic image and keyword lists fused by rank.
// Every query starts with orgId from the caller, never from the request body.
import { Asset } from '../models/Asset.js';
import { Embedding } from '../models/Embedding.js';
import {
  IMAGE_TOP_K,
  KEYWORD_TOP_K,
  MIN_CLIP_SCORE,
  MIN_TEXT_SCORE,
  RRF_K,
  SNIPPET_MAX_CHARS,
  TEXT_TOP_K,
} from '../config/searchConfig.js';
import { AppError } from '../utils/AppError.js';
import { logger } from '../utils/logger.js';
import { embedQueryForClip, embedTexts } from './embeddingService.js';
import { topK } from './similarity.js';

// Tests replace this so search never loads a real model.
export const searchDeps = { embedTexts, embedQueryForClip };

// Rank-based fusion. Scores from MiniLM, CLIP and Mongo textScore have no common
// scale, so only the position in each list matters: 1 / (k + rank).
export function fuseRankedLists(lists, { k = RRF_K } = {}) {
  const fused = new Map();

  for (const list of lists) {
    // One rank per asset per list. Otherwise a document with ten matching chunks
    // would collect ten RRF points and outrank a better single match.
    const seenInList = new Set();

    list.items.forEach((item, index) => {
      const assetId = String(item.assetId);
      if (seenInList.has(assetId)) return;
      seenInList.add(assetId);
      const rank = index + 1;
      const entry = fused.get(assetId) ?? {
        assetId,
        score: 0,
        matchedBy: [],
        bestChunk: null,
        bestChunkScore: -Infinity,
      };

      entry.score += 1 / (k + rank);
      if (!entry.matchedBy.includes(list.source)) entry.matchedBy.push(list.source);

      // Keep the strongest chunk this asset showed in any list.
      const chunkScore = item.score ?? 0;
      if (item.text && chunkScore > entry.bestChunkScore) {
        entry.bestChunk = item.text;
        entry.bestChunkScore = chunkScore;
      }

      fused.set(assetId, entry);
    });
  }

  // Sort is stable, so equal scores keep the order they were first seen in.
  return [...fused.values()]
    .map(({ bestChunkScore: _bestChunkScore, ...entry }) => entry)
    .sort((a, b) => b.score - a.score);
}

function makeSnippet(value) {
  const text = String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= SNIPPET_MAX_CHARS) return text;

  const cut = text.slice(0, SNIPPET_MAX_CHARS - 1);
  const boundary = cut.lastIndexOf(' ');
  // Prefer a whole word, but never throw away most of the window for one space.
  const body = boundary > SNIPPET_MAX_CHARS * 0.6 ? cut.slice(0, boundary) : cut;
  return `${body.trim()}…`;
}

function toResult(asset, entry) {
  const id = asset._id.toString();
  const snippetSource =
    asset.type === 'image' ? asset.description || asset.title : entry.bestChunk || asset.title;

  return {
    assetId: id,
    type: asset.type,
    title: asset.title,
    tags: asset.tags ?? [],
    snippet: makeSnippet(snippetSource),
    score: entry.score,
    matchedBy: entry.matchedBy,
    thumbnailUrl:
      asset.type === 'image' && asset.thumbnailPath ? `/api/assets/${id}/thumbnail` : null,
    createdAt: asset.createdAt,
  };
}

// One query for every fused asset, then keep only rows that are still ready.
async function hydrate(orgId, entries, limit) {
  const ids = entries.map((entry) => entry.assetId);
  const assets = await Asset.find({ _id: { $in: ids }, orgId, status: 'ready' }).lean();
  const byId = new Map(assets.map((asset) => [asset._id.toString(), asset]));

  const results = [];
  for (const entry of entries) {
    const asset = byId.get(entry.assetId);
    if (!asset) continue;
    results.push(toResult(asset, entry));
    if (results.length >= limit) break;
  }
  return results;
}

// Mongo $text fails if the index is still building or the collection is empty.
// A missing keyword leg must not fail the whole search.
async function keywordHits({ orgId, q, candidateIds }) {
  try {
    const filter = {
      orgId,
      ...(candidateIds ? { assetId: { $in: candidateIds } } : {}),
      $text: { $search: q },
    };
    return await Embedding.find(filter)
      .select({ assetId: 1, text: 1, score: { $meta: 'textScore' } })
      .sort({ score: { $meta: 'textScore' } })
      .limit(KEYWORD_TOP_K)
      .lean();
  } catch (error) {
    logger.warn(`Keyword leg skipped: ${error.message}`);
    return [];
  }
}

// status=ready is the only status whose embeddings should be visible, but
// filtering ids here also makes type/tag filters cheap before any vector work.
async function candidateAssetIds(orgId, { type, tags }) {
  if (!type && (!tags || tags.length === 0)) return null;

  const filter = { orgId, status: 'ready' };
  if (type) filter.type = type;
  if (tags?.length) filter.tags = { $all: tags };

  const assets = await Asset.find(filter).select('_id').lean();
  return assets.map((asset) => asset._id);
}

function toItems(rows) {
  return rows.map((row) => ({
    assetId: row.assetId.toString(),
    text: row.text,
    // Convert once per request: topK then compares Float32Array directly.
    vector: Float32Array.from(row.vector),
    score: row.score,
  }));
}

export async function search({ orgId, q, type, tags, limit = 20 }) {
  const started = performance.now();
  const empty = () => ({
    query: q,
    tookMs: Math.round(performance.now() - started),
    total: 0,
    results: [],
  });

  const candidateIds = await candidateAssetIds(orgId, { type, tags });
  if (candidateIds && candidateIds.length === 0) return empty();

  const includeImages = !type || type === 'image';
  const scope = {
    orgId,
    ...(candidateIds ? { assetId: { $in: candidateIds } } : {}),
  };

  const [textRows, imageRows, keywordRows, [qText], qClip] = await Promise.all([
    Embedding.find({ ...scope, modality: 'text' })
      .select('assetId text vector')
      .lean(),
    includeImages
      ? Embedding.find({ ...scope, modality: 'image' })
          .select('assetId vector')
          .lean()
      : [],
    keywordHits({ orgId, q, candidateIds }),
    searchDeps.embedTexts([q]),
    includeImages ? searchDeps.embedQueryForClip(q) : null,
  ]);

  const textItems = toItems(textRows);
  const imageItems = toItems(imageRows);

  const lists = [
    {
      source: 'semantic-text',
      items: topK(qText, textItems, TEXT_TOP_K, MIN_TEXT_SCORE),
    },
  ];

  if (includeImages) {
    lists.push({
      source: 'semantic-image',
      items: topK(qClip, imageItems, IMAGE_TOP_K, MIN_CLIP_SCORE),
    });
  }

  if (keywordRows.length > 0) {
    lists.push({
      source: 'keyword',
      items: keywordRows.map((row) => ({
        assetId: row.assetId.toString(),
        text: row.text,
        score: row.score,
      })),
    });
  }

  const fused = fuseRankedLists(lists, { k: RRF_K });
  const results = await hydrate(orgId, fused, limit);
  const tookMs = Math.round(performance.now() - started);

  logger.info(`Search "${q}" returned ${results.length} result(s) in ${tookMs} ms`);

  return { query: q, tookMs, total: results.length, results };
}

export async function similar({ orgId, assetId, limit = 20 }) {
  const asset = await Asset.findOne({ _id: assetId, orgId }).lean();
  if (!asset) throw new AppError('NOT_FOUND', 404, 'Asset not found');
  if (asset.status !== 'ready') {
    throw new AppError('CONFLICT', 409, 'Asset is not ready yet');
  }

  const isImage = asset.type === 'image';
  const ownRows = await Embedding.find({ orgId, assetId: asset._id }).lean();
  const seed = isImage
    ? ownRows.find((row) => row.modality === 'image')
    : ownRows
        .filter((row) => row.modality === 'text')
        .sort((a, b) => a.chunkIndex - b.chunkIndex)[0];

  // A ready asset without vectors should not happen, but fail soft over crashing.
  if (!seed) return { results: [] };

  const rows = await Embedding.find({
    orgId,
    modality: isImage ? 'image' : 'text',
    assetId: { $ne: asset._id },
  })
    .select('assetId text vector')
    .lean();

  const source = isImage ? 'semantic-image' : 'semantic-text';
  const hits = topK(
    Float32Array.from(seed.vector),
    toItems(rows),
    isImage ? IMAGE_TOP_K : TEXT_TOP_K,
    isImage ? MIN_CLIP_SCORE : MIN_TEXT_SCORE,
  );

  // Only one ranked list, so RRF would just rescale the cosine order. Keep the
  // real similarity as the score and reuse the same hydration path.
  const entries = hits.map((hit) => ({
    assetId: hit.assetId,
    score: hit.score,
    matchedBy: [source],
    bestChunk: hit.text,
  }));

  return { results: await hydrate(orgId, entries, limit) };
}
