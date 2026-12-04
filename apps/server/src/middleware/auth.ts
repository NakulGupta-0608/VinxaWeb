import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { getSupabaseAdminClient } from '../db/supabase.js';
import { AppError } from '../utils/errors.js';

export interface AuthContext {
  userId: string;
  email?: string;
  accessToken: string;
}

declare module 'express-serve-static-core' {
  interface Request {
    auth?: AuthContext;
  }
}

export type TokenVerifier = (token: string) => Promise<{ id: string; email?: string } | null>;

export const verifySupabaseJwt: TokenVerifier = async (token: string) => {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.auth.getUser(token);

  if (error || !data.user) {
    return null;
  }

  return {
    id: data.user.id,
    email: data.user.email,
  };
};

export function createRequireAuth(verifier: TokenVerifier = verifySupabaseJwt): RequestHandler {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const authHeader = req.header('authorization');
      if (!authHeader) {
        throw new AppError({
          statusCode: 401,
          code: 'UNAUTHORIZED',
          message: 'Missing Authorization header.',
        });
      }

      const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
      const token = match?.[1]?.trim();
      if (!token) {
        throw new AppError({
          statusCode: 401,
          code: 'UNAUTHORIZED',
          message: 'Authorization header must use Bearer token format.',
        });
      }

      const user = await verifier(token);
      if (!user) {
        throw new AppError({
          statusCode: 401,
          code: 'UNAUTHORIZED',
          message: 'Invalid or expired access token.',
        });
      }

      req.auth = {
        userId: user.id,
        email: user.email,
        accessToken: token,
      };
      next();
    } catch (err) {
      next(err);
    }
  };
}

export const requireAuth = createRequireAuth();
