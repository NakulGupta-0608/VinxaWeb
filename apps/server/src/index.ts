import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './utils/logger.js';
import { attachTranscribeGateway } from './ws/transcribeGateway.js';

const app = createApp();

const server = app.listen(env.PORT, () => {
  logger.info('Server listening', {
    url: `http://localhost:${env.PORT}`,
    environment: env.NODE_ENV,
  });
});

const wss = attachTranscribeGateway(server);

function shutdown(signal: string): void {
  logger.info('Shutdown signal received', { signal });
  wss.close();
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
