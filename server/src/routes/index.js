// Mounts every route module under /api. Feature routers land here in later steps.
import { Router } from 'express';
import assetRoutes from './asset.routes.js';
import authRoutes from './auth.routes.js';
import metaRoutes from './meta.routes.js';
import teamRoutes from './team.routes.js';

const router = Router();

router.use('/', metaRoutes);
router.use('/auth', authRoutes);
router.use('/team', teamRoutes);
router.use('/assets', assetRoutes);

export default router;
