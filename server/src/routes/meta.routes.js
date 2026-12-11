// Meta routes: health check and, later, stats. Health must stay public.
import { Router } from 'express';
import mongoose from 'mongoose';
import { stats } from '../controllers/meta.controller.js';
import { authenticate } from '../middleware/auth.js';
import { getModelStatus } from '../services/embeddingService.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const router = Router();

router.get('/health', (_req, res) => {
  const db = mongoose.connection.readyState === 1 ? 'up' : 'down';

  res.json({
    status: 'ok',
    db,
    // Reports the real loader state, so a stuck download is visible.
    models: getModelStatus(),
  });
});

// Tenant-scoped counts for the dashboard. Auth is required because the org
// comes from the token, never from the request.
router.get('/stats', authenticate, asyncHandler(stats));

export default router;
