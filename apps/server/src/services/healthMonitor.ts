import type { MeetingParticipantDto } from '@meetscribe/shared';

export interface SpeakerHealthEntry {
  speakerKey: string;
  displayName: string;
  speakingMs: number;
  sharePercent: number;
}

export interface HealthSnapshot {
  totalSpeakingMs: number;
  balanceScore: number;
  speakers: SpeakerHealthEntry[];
  unansweredQuestionsCount: number;
}

export interface TrackedQuestion {
  id: string;
  segmentId: string;
  speakerKey: string;
  askedBy: string;
  text: string;
  sequenceNum: number;
  status: 'unanswered' | 'answered' | 'deferred';
}

const INTERROGATIVE_START =
  /^(who|what|when|where|why|how|can|could|would|should|do|does|did|is|are|was|were|will|have|has|had)\b/i;

export function isLikelyQuestion(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 6) return false;
  if (trimmed.endsWith('?')) return true;
  // Clear multi-word interrogative sentence even without trailing punctuation
  const words = trimmed.split(/\s+/);
  return words.length >= 4 && INTERROGATIVE_START.test(trimmed);
}

/**
 * Normalized Shannon entropy (0..100) across active speakers.
 * - 0 speakers with speaking time -> 100 (neutral)
 * - 1 active speaker -> 0 (single-speaker monologue)
 * - Equal speaking time across N>=2 speakers -> 100
 */
export function computeParticipationBalanceScore(speakingMsList: number[]): number {
  const positive = speakingMsList.filter((ms) => ms > 0);
  if (positive.length === 0) return 100;
  if (positive.length === 1) return 0;

  const total = positive.reduce((sum, ms) => sum + ms, 0);
  let entropy = 0;
  for (const ms of positive) {
    const p = ms / total;
    entropy -= p * Math.log(p);
  }

  const maxEntropy = Math.log(positive.length);
  if (maxEntropy <= 0) return 0;

  return Math.max(0, Math.min(100, Math.round((entropy / maxEntropy) * 100)));
}

export function computeHealthFromParticipants(
  participants: Pick<MeetingParticipantDto, 'speakerKey' | 'displayName' | 'speakingMs'>[],
  unansweredQuestionsCount: number,
): HealthSnapshot {
  const totalSpeakingMs = participants.reduce((sum, p) => sum + Math.max(0, p.speakingMs), 0);
  const sorted = [...participants].sort((a, b) => b.speakingMs - a.speakingMs);

  const speakers: SpeakerHealthEntry[] = sorted.map((p) => ({
    speakerKey: p.speakerKey,
    displayName: p.displayName,
    speakingMs: Math.max(0, p.speakingMs),
    sharePercent:
      totalSpeakingMs > 0 ? Math.round((Math.max(0, p.speakingMs) / totalSpeakingMs) * 100) : 0,
  }));

  return {
    totalSpeakingMs,
    balanceScore: computeParticipationBalanceScore(speakers.map((s) => s.speakingMs)),
    speakers,
    unansweredQuestionsCount,
  };
}

export class MeetingHealthTracker {
  private readonly speakers = new Map<string, { displayName: string; speakingMs: number }>();
  private readonly questions: TrackedQuestion[] = [];

  public seedParticipants(
    participants: Array<{ speakerKey: string; displayName: string; speakingMs: number }>,
  ): void {
    for (const p of participants) {
      this.speakers.set(p.speakerKey, {
        displayName: p.displayName,
        speakingMs: Math.max(0, p.speakingMs),
      });
    }
  }

  public recordFinalSegment(input: {
    speakerKey: string;
    displayName: string;
    durationMs: number;
    sequenceNum: number;
    text: string;
  }): {
    answeredQuestions: TrackedQuestion[];
    newQuestionText: string | null;
  } {
    const existing = this.speakers.get(input.speakerKey);
    this.speakers.set(input.speakerKey, {
      displayName: input.displayName,
      speakingMs: (existing?.speakingMs ?? 0) + Math.max(0, input.durationMs),
    });

    // Check if this turn from a different speaker answers recent open questions
    const answeredQuestions: TrackedQuestion[] = [];
    const wordCount = input.text.trim().split(/\s+/).filter(Boolean).length;
    if (wordCount >= 2) {
      for (const q of this.questions) {
        if (
          q.status === 'unanswered' &&
          q.speakerKey !== input.speakerKey &&
          input.sequenceNum - q.sequenceNum <= 4
        ) {
          q.status = 'answered';
          answeredQuestions.push(q);
        }
      }
    }

    const newQuestionText = isLikelyQuestion(input.text) ? input.text.trim() : null;

    return {
      answeredQuestions,
      newQuestionText,
    };
  }

  public registerQuestion(question: TrackedQuestion): void {
    this.questions.push(question);
  }

  public getSnapshot(): HealthSnapshot {
    const list = Array.from(this.speakers.entries()).map(([speakerKey, data]) => ({
      speakerKey,
      displayName: data.displayName,
      speakingMs: data.speakingMs,
    }));

    const unansweredCount = this.questions.filter((q) => q.status === 'unanswered').length;
    return computeHealthFromParticipants(list, unansweredCount);
  }
}
