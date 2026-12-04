import { AiMeetingAnalysisSchema, type AiMeetingAnalysis } from '@meetscribe/shared';
import type { GroundedMeetingAnalysis, SegmentLookupSource } from './types.js';

export function parseAndValidateAiJson(rawText: string): AiMeetingAnalysis {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch (err) {
    throw new Error(
      `AI response was not valid JSON: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  return AiMeetingAnalysisSchema.parse(parsedJson);
}

/**
 * Verifies every segmentId returned by the LLM actually exists in the persisted
 * meeting transcript and replaces timestamps with authoritative DB segment bounds.
 */
export function groundAnalysisAgainstSegments(
  analysis: AiMeetingAnalysis,
  segments: SegmentLookupSource[],
  modelName: string,
): GroundedMeetingAnalysis {
  const segmentMap = new Map(segments.map((s) => [s.id, s]));

  const decisions = analysis.decisions.map((decision) => {
    const validEvidence = decision.evidence
      .map((ev) => {
        const segment = segmentMap.get(ev.segmentId);
        if (!segment) return null;
        return {
          transcriptSegmentId: segment.id,
          quoteText: ev.quoteText.trim() || segment.text,
          startMs: segment.startMs,
          endMs: segment.endMs,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    return {
      title: decision.title.trim(),
      description: decision.description.trim(),
      rationale: decision.rationale?.trim() || null,
      status: decision.status,
      evidence: validEvidence,
    };
  });

  const actionItems = analysis.actionItems.map((item) => ({
    description: item.description.trim(),
    assigneeName: item.assigneeName?.trim() || null,
    dueDate: item.dueDate ?? null,
    priority: item.priority,
    sourceSegmentId:
      item.sourceSegmentId && segmentMap.has(item.sourceSegmentId) ? item.sourceSegmentId : null,
  }));

  const promises = analysis.promises.map((promise) => ({
    promisor: promise.promisor.trim(),
    promisee: promise.promisee?.trim() || null,
    commitmentText: promise.commitmentText.trim(),
    dueDate: promise.dueDate ?? null,
    sourceSegmentId:
      promise.sourceSegmentId && segmentMap.has(promise.sourceSegmentId)
        ? promise.sourceSegmentId
        : null,
  }));

  return {
    modelName,
    overview: analysis.overview.trim(),
    keyTopics: analysis.keyTopics.map((t) => t.trim()).filter(Boolean),
    decisions,
    actionItems,
    promises,
  };
}
