// middlewares/auth.ts — bearer-token authentication. Verifies an HS256 JWT
// signed with JWT_SECRET (mint one with `npm run token`). Fails closed: when
// JWT_SECRET is not configured, every protected route rejects the request.
import { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import config from '../config/env';
import AppError from '../utils/AppError';

const BEARER_PATTERN = /^Bearer\s+(\S+)$/i;

export const requireAuth: RequestHandler = (req, res, next) => {
  res.setHeader('WWW-Authenticate', 'Bearer');
  const match = BEARER_PATTERN.exec(req.headers.authorization ?? '');
  if (!match) return next(new AppError(401, 'Authentication required'));
  if (!config.jwtSecret) return next(new AppError(401, 'Authentication is not configured'));

  try {
    jwt.verify(match[1], config.jwtSecret, { algorithms: ['HS256'] });
  } catch {
    return next(new AppError(401, 'Invalid or expired token'));
  }
  return next();
};

// GET /media is public, but listing soft-deleted records is not. Runs after
// validate(mediaQuerySchema), so includeDeleted is already a boolean.
export const requireAuthForDeleted: RequestHandler = (req, res, next) => {
  const { includeDeleted } = req.query as { includeDeleted?: boolean };
  if (includeDeleted) return requireAuth(req, res, next);
  return next();
};
