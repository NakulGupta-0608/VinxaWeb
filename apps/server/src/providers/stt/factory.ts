import type { SttProviderName } from '@meetscribe/shared';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/errors.js';
import { AssemblyAIStreamingProvider } from './assemblyAiProvider.js';
import { DeepgramStreamingProvider } from './deepgramProvider.js';
import type { SpeechToTextProvider } from './types.js';

function isConfiguredKey(value: string | undefined): value is string {
  if (!value) return false;
  const lower = value.toLowerCase();
  return !lower.startsWith('your-') && !lower.includes('placeholder');
}

export function createSttProvider(
  provider: SttProviderName = env.STT_PROVIDER,
): SpeechToTextProvider {
  if (provider === 'deepgram') {
    if (!isConfiguredKey(env.DEEPGRAM_API_KEY)) {
      throw new AppError({
        statusCode: 503,
        code: 'PROVIDER_UNCONFIGURED',
        message: 'Deepgram API key is not configured. Set DEEPGRAM_API_KEY in .env.',
      });
    }
    return new DeepgramStreamingProvider(env.DEEPGRAM_API_KEY, env.DEEPGRAM_MODEL);
  }

  if (!isConfiguredKey(env.ASSEMBLYAI_API_KEY)) {
    throw new AppError({
      statusCode: 503,
      code: 'PROVIDER_UNCONFIGURED',
      message: 'AssemblyAI API key is not configured. Set ASSEMBLYAI_API_KEY in .env.',
    });
  }
  return new AssemblyAIStreamingProvider(env.ASSEMBLYAI_API_KEY, env.ASSEMBLYAI_MODEL);
}
