// middlewares/rateLimit.ts — per-client request limits. Uploads are the
// expensive routes (body buffering, storage writes, image decoding), so they
// are throttled before Multer parses the multipart/form-data body. Rejections
// surface as AppError(429) so the central errorHandler keeps the envelope.
import rateLimit from 'express-rate-limit';
import AppError from '../utils/AppError';

export const UPLOAD_RATE_LIMIT = { windowMs: 15 * 60 * 1000, limit: 30 };

export const uploadRateLimit = rateLimit({
  windowMs: UPLOAD_RATE_LIMIT.windowMs,
  limit: UPLOAD_RATE_LIMIT.limit,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req, _res, next) => {
    next(new AppError(429, 'Too many upload requests, please try again later'));
  },
});
