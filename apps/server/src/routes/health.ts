import { Router } from 'express';
import type { HealthResponse } from '@meetscribe/shared';
import { env, getProviderStatuses } from '../config/env.js';

export const healthRouter = Router();

healthRouter.get('/', (_req, res) => {
  const payload: HealthResponse = {
    status: 'ok',
    service: 'meetscribe-server',
    environment: env.NODE_ENV,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime() * 100) / 100,
    providers: getProviderStatuses(env),
  };

  res.status(200).json(payload);
});
