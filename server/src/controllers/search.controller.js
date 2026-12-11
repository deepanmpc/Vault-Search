// Thin HTTP layer for search. Ranking and fusion live in searchService.
import * as searchService from '../services/searchService.js';

export async function search(req, res) {
  const result = await searchService.search({ orgId: req.user.orgId, ...req.query });
  res.status(200).json(result);
}

export async function similar(req, res) {
  const result = await searchService.similar({
    orgId: req.user.orgId,
    assetId: req.params.assetId,
    limit: req.query.limit,
  });
  res.status(200).json(result);
}
