// Asset routes. All are authenticated; ownership and admin rights are checked in the service.
import { Router } from 'express';
import {
  createNote,
  file,
  get,
  list,
  patch,
  remove,
  reprocess,
  thumbnail,
  upload,
} from '../controllers/asset.controller.js';
import { authenticate } from '../middleware/auth.js';
import { cleanupOnError, uploadSingle } from '../middleware/upload.js';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  assetIdParamsSchema,
  createNoteSchema,
  listQuerySchema,
  patchAssetSchema,
  uploadMetaSchema,
} from '../validators/asset.schemas.js';

const router = Router();

router.use(authenticate);

router.post(
  '/upload',
  uploadSingle,
  // If the metadata is invalid after the file was saved, this removes the file again.
  cleanupOnError(validate({ body: uploadMetaSchema })),
  asyncHandler(upload),
);

router.post('/note', validate({ body: createNoteSchema }), asyncHandler(createNote));

router.get('/', validate({ query: listQuerySchema }), asyncHandler(list));

router.get('/:id', validate({ params: assetIdParamsSchema }), asyncHandler(get));
router.get('/:id/file', validate({ params: assetIdParamsSchema }), asyncHandler(file));
router.get('/:id/thumbnail', validate({ params: assetIdParamsSchema }), asyncHandler(thumbnail));

router.patch(
  '/:id',
  validate({ params: assetIdParamsSchema, body: patchAssetSchema }),
  asyncHandler(patch),
);

router.delete('/:id', validate({ params: assetIdParamsSchema }), asyncHandler(remove));
router.post(
  '/:id/reprocess',
  validate({ params: assetIdParamsSchema }),
  asyncHandler(reprocess),
);

export default router;
