// Thin HTTP layer for stats. The aggregation lives in assetService.
import * as assetService from '../services/assetService.js';

export async function stats(req, res) {
  const result = await assetService.stats(req.user.orgId);
  res.status(200).json(result);
}
