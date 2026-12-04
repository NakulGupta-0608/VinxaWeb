import { describe, expect, it } from 'vitest';
import {
  AiMeetingAnalysisSchema,
  ShareLinkResponseSchema,
  UpdateActionItemRequestSchema,
} from './intelligence.js';

describe('@meetscribe/shared intelligence schemas', () => {
  it('validates structured AI meeting analysis output', () => {
    const parsed = AiMeetingAnalysisSchema.parse({
      overview: 'Aligned on Phase 3 delivery.',
      keyTopics: ['Gemini structured JSON', 'Share links'],
      decisions: [
        {
          title: 'Use SHA-256 hashed share tokens',
          description: 'Store only SHA-256 hashes for public links.',
          status: 'confirmed',
          evidence: [
            {
              segmentId: '11111111-1111-4111-8111-111111111111',
              quoteText: 'Let us store only the SHA-256 hash in Postgres.',
            },
          ],
        },
      ],
      actionItems: [
        {
          description: 'Implement /share/:token route',
          assigneeName: 'You',
          priority: 'high',
        },
      ],
      promises: [],
    });

    expect(parsed.decisions).toHaveLength(1);
    expect(parsed.actionItems[0]?.priority).toBe('high');
  });

  it('rejects empty action item updates and validates share responses', () => {
    expect(UpdateActionItemRequestSchema.safeParse({}).success).toBe(false);
    expect(UpdateActionItemRequestSchema.safeParse({ status: 'done' }).success).toBe(true);

    const share = ShareLinkResponseSchema.parse({
      shareEnabled: true,
      shareUrl: 'http://localhost:5173/share/abc123',
      shareExpiresAt: null,
    });
    expect(share.shareEnabled).toBe(true);
  });
});
