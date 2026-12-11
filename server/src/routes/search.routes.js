// Search routes. The org always comes from the token; the query never carries it.
import { Router } from 'express';
import { search, similar } from '../controllers/search.controller.js';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  searchAssetParamsSchema,
  searchQuerySchema,
  similarQuerySchema,
} from '../validators/search.schemas.js';

const router = Router();

router.use(authenticate);

router.get('/', validate({ query: searchQuerySchema }), asyncHandler(search));
router.get(
  '/similar/:assetId',
  validate({ params: searchAssetParamsSchema, query: similarQuerySchema }),
  asyncHandler(similar),
);

export default router;
