import { describe, expect, it } from 'vitest';
import {
  computeParticipationBalanceScore,
  isLikelyQuestion,
  MeetingHealthTracker,
} from './healthMonitor.js';

describe('MeetingHealthTracker & participation math', () => {
  it('computes Shannon-entropy participation balance accurately', () => {
    expect(computeParticipationBalanceScore([])).toBe(100);
    expect(computeParticipationBalanceScore([10000])).toBe(0);
    expect(computeParticipationBalanceScore([5000, 5000])).toBe(100);
    expect(computeParticipationBalanceScore([9000, 1000])).toBeLessThan(55);
  });

  it('detects questions and marks them answered when another speaker replies', () => {
    expect(isLikelyQuestion('Can we ship this by Thursday?')).toBe(true);
    expect(isLikelyQuestion('Sounds good to me.')).toBe(false);

    const tracker = new MeetingHealthTracker();
    const first = tracker.recordFinalSegment({
      speakerKey: 'you',
      displayName: 'You',
      durationMs: 3000,
      sequenceNum: 1,
      text: 'When is the staging deploy?',
    });
    expect(first.newQuestionText).toBe('When is the staging deploy?');

    tracker.registerQuestion({
      id: 'q-1',
      segmentId: 'seg-1',
      speakerKey: 'you',
      askedBy: 'You',
      text: first.newQuestionText!,
      sequenceNum: 1,
      status: 'unanswered',
    });

    expect(tracker.getSnapshot().unansweredQuestionsCount).toBe(1);

    const reply = tracker.recordFinalSegment({
      speakerKey: 'speaker_0',
      displayName: 'Speaker 1',
      durationMs: 3000,
      sequenceNum: 2,
      text: 'Tomorrow at 10 AM.',
    });
    expect(reply.answeredQuestions).toHaveLength(1);

    const snap = tracker.getSnapshot();
    expect(snap.unansweredQuestionsCount).toBe(0);
    expect(snap.balanceScore).toBe(100);
    expect(snap.totalSpeakingMs).toBe(6000);
  });
});
