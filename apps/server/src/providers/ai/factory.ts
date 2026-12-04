import { env } from '../../config/env.js';
import { AppError } from '../../utils/errors.js';
import { GeminiAiProvider } from './geminiProvider.js';
import type { AiProvider } from './types.js';

function isConfiguredKey(value: string | undefined): value is string {
  if (!value) return false;
  const lower = value.toLowerCase();
  return !lower.startsWith('your-') && !lower.includes('placeholder');
}

export function createAiProvider(): AiProvider {
  if (!isConfiguredKey(env.GEMINI_API_KEY)) {
    throw new AppError({
      statusCode: 503,
      code: 'PROVIDER_UNCONFIGURED',
      message: 'Gemini API key is not configured. Set GEMINI_API_KEY in .env.',
    });
  }

  return new GeminiAiProvider(
    env.GEMINI_API_KEY,
    env.GEMINI_MODEL,
    env.GEMINI_EMBEDDING_MODEL,
    env.GEMINI_EMBEDDING_DIMENSIONS,
  );
}
