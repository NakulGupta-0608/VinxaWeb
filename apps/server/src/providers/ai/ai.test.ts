import { describe, expect, it } from 'vitest';
import { chunkSegmentsByCharBudget, formatSegmentsForPrompt } from './geminiProvider.js';
import { groundAnalysisAgainstSegments, parseAndValidateAiJson } from './grounding.js';

describe('AI provider JSON validation & evidence grounding', () => {
  it('rejects malformed or schema-invalid AI JSON', () => {
    expect(() => parseAndValidateAiJson('not json')).toThrow();
    expect(() => parseAndValidateAiJson(JSON.stringify({ overview: '' }))).toThrow();
  });

  it('strips hallucinated segment IDs and attaches authoritative DB timestamps', () => {
    const validSegId = '11111111-1111-4111-8111-111111111111';
    const hallucinatedSegId = '99999999-9999-4999-8999-999999999999';

    const parsed = parseAndValidateAiJson(
      JSON.stringify({
        overview: 'Team finalized the release date.',
        keyTopics: ['Release schedule'],
        decisions: [
          {
            title: 'Ship on Friday',
            description: 'Deploy v1 on Friday morning.',
            rationale: null,
            status: 'confirmed',
            evidence: [
              { segmentId: validSegId, quoteText: 'Let us ship on Friday morning.' },
              { segmentId: hallucinatedSegId, quoteText: 'Invented quote' },
            ],
          },
        ],
        actionItems: [
          {
            description: 'Prepare release checklist',
            assigneeName: 'You',
            priority: 'high',
            sourceSegmentId: hallucinatedSegId,
          },
        ],
        promises: [
          {
            promisor: 'You',
            commitmentText: 'Send release notes by Thursday',
            sourceSegmentId: validSegId,
          },
        ],
      }),
    );

    const grounded = groundAnalysisAgainstSegments(
      parsed,
      [
        {
          id: validSegId,
          startMs: 12400,
          endMs: 16800,
          text: 'Let us ship on Friday morning.',
        },
      ],
      'gemini-3.8-flash',
    );

    expect(grounded.decisions[0]?.evidence).toHaveLength(1);
    expect(grounded.decisions[0]?.evidence[0]).toEqual({
      transcriptSegmentId: validSegId,
      quoteText: 'Let us ship on Friday morning.',
      startMs: 12400,
      endMs: 16800,
    });
    expect(grounded.actionItems[0]?.sourceSegmentId).toBeNull();
    expect(grounded.promises[0]?.sourceSegmentId).toBe(validSegId);
  });

  it('formats and chunks long transcripts cleanly', () => {
    const segs = [
      { id: 's1', speakerName: 'You', text: 'A'.repeat(60), startMs: 0, endMs: 1000 },
      { id: 's2', speakerName: 'Speaker 1', text: 'B'.repeat(60), startMs: 1000, endMs: 2000 },
    ];
    const formatted = formatSegmentsForPrompt(segs);
    expect(formatted).toContain('[segmentId=s1 | 0s-1s | You]');

    const chunks = chunkSegmentsByCharBudget(segs, 180);
    expect(chunks).toHaveLength(2);
  });
});
