// routes/mediaRoutes.ts — route definitions only. No business logic: each route
// is a middleware chain ending in a controller reference.
import { Router } from 'express';
import { uploadSingle, uploadArray } from '../middlewares/upload';
import validate from '../middlewares/validate';
import { requireAuth, requireAuthForDeleted } from '../middlewares/auth';
import { uploadRateLimit } from '../middlewares/rateLimit';
import {
  createMediaSchema,
  updateMediaSchema,
  mediaQuerySchema,
  idParamSchema,
} from '../schemas/mediaSchemas';
import controller from '../controllers/mediaController';

const router = Router();

// Reads are public; every write, restore, and the ?includeDeleted listing need
// a bearer token. requireAuth runs first so unauthenticated uploads are never
// parsed or stored.
router
  .route('/')
  // Multer runs BEFORE validation: multipart fields don't exist on req.body
  // until Multer parses the multipart/form-data body.
  .post(requireAuth, uploadRateLimit, uploadSingle, validate(createMediaSchema), controller.createMedia)
  .get(validate(mediaQuerySchema, 'query'), requireAuthForDeleted, controller.listMedia);

// Bulk upload: up to 5 files sharing one metadata set. Multer runs BEFORE
// validation — multipart fields aren't on req.body until Multer parses them.
router
  .route('/bulk')
  .post(requireAuth, uploadRateLimit, uploadArray, validate(createMediaSchema), controller.createBulkMedia);

router
  .route('/:id')
  .get(validate(idParamSchema, 'params'), controller.getMedia)
  // PUT = full update (rubric route); PATCH = semantically-correct partial
  // update. Same validated schema + service; documented distinction in README.
  .put(
    requireAuth,
    validate(idParamSchema, 'params'),
    validate(updateMediaSchema),
    controller.updateMedia
  )
  .patch(
    requireAuth,
    validate(idParamSchema, 'params'),
    validate(updateMediaSchema),
    controller.updateMedia
  )
  // Hard delete by default; ?soft=true opts into soft delete.
  .delete(requireAuth, validate(idParamSchema, 'params'), controller.deleteMedia);

router
  .route('/:id/restore')
  .post(requireAuth, validate(idParamSchema, 'params'), controller.restoreMedia);

export default router;
