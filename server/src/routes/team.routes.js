// Admin-only team management. Every route here needs a valid admin token.
import { Router } from 'express';
import { z } from 'zod';
import { create, list, remove } from '../controllers/team.controller.js';
import { authenticate } from '../middleware/auth.js';
import { requireRole } from '../middleware/requireRole.js';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { createMemberSchema } from '../validators/auth.schemas.js';
import { objectIdSchema } from '../validators/common.js';

const router = Router();

router.use(authenticate, requireRole('admin'));

router.get('/', asyncHandler(list));
router.post('/', validate({ body: createMemberSchema }), asyncHandler(create));
router.delete(
  '/:userId',
  validate({ params: z.object({ userId: objectIdSchema }) }),
  asyncHandler(remove),
);

export default router;
