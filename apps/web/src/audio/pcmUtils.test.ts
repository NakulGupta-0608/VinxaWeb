import { describe, expect, it } from 'vitest';
import { formatTimestampMs } from './pcmUtils';

describe('audio timestamp formatting', () => {
  it('formats sub-hour and multi-hour timestamps accurately', () => {
    expect(formatTimestampMs(0)).toBe('00:00');
    expect(formatTimestampMs(65400)).toBe('01:05');
    expect(formatTimestampMs(3661000)).toBe('01:01:01');
  });
});
