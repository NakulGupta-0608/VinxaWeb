import { describe, expect, it } from 'vitest';
import {
  HandoverContextResponseSchema,
  ListPromisesQuerySchema,
  UpdatePromiseRequestSchema,
} from './promises.js';

describe('@meetscribe/shared promise & handover schemas', () => {
  it('validates promise query defaults and rejects empty updates', () => {
    expect(ListPromisesQuerySchema.parse({})).toEqual({ limit: 20, offset: 0 });
    expect(UpdatePromiseRequestSchema.safeParse({}).success).toBe(false);
    expect(UpdatePromiseRequestSchema.safeParse({ status: 'fulfilled' }).success).toBe(true);
  });

  it('validates handover context response structure', () => {
    const parsed = HandoverContextResponseSchema.parse({
      seriesId: null,
      seriesName: null,
      previousMeeting: null,
      openPromises: [],
      openActionItems: [],
      unresolvedQuestions: [],
      handoverBrief: null,
    });
    expect(parsed.openPromises).toEqual([]);
  });
});
