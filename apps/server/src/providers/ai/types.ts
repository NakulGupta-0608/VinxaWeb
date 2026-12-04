import type { AiMeetingAnalysis, CatchUpSummary, TranscriptSegmentDto } from '@meetscribe/shared';

export interface AnalysisTranscriptSegment {
  id: string;
  speakerName: string;
  text: string;
  startMs: number;
  endMs: number;
}

export interface MeetingAnalysisInput {
  meetingTitle: string;
  startedAt: string;
  segments: AnalysisTranscriptSegment[];
}

export interface GroundedDecisionEvidence {
  transcriptSegmentId: string;
  quoteText: string;
  startMs: number;
  endMs: number;
}

export interface GroundedDecision {
  title: string;
  description: string;
  rationale: string | null;
  status: 'confirmed' | 'tentative' | 'revisited';
  evidence: GroundedDecisionEvidence[];
}

export interface GroundedActionItem {
  description: string;
  assigneeName: string | null;
  dueDate: string | null;
  priority: 'low' | 'medium' | 'high';
  sourceSegmentId: string | null;
}

export interface GroundedPromise {
  promisor: string;
  promisee: string | null;
  commitmentText: string;
  dueDate: string | null;
  sourceSegmentId: string | null;
}

export interface GroundedMeetingAnalysis {
  modelName: string;
  overview: string;
  keyTopics: string[];
  healthSnapshot?: Record<string, unknown>;
  decisions: GroundedDecision[];
  actionItems: GroundedActionItem[];
  promises: GroundedPromise[];
}

export interface HandoverBriefInput {
  seriesName: string | null;
  previousMeetingTitle: string | null;
  previousSummaryOverview: string | null;
  openPromises: Array<{ promisor: string; commitmentText: string; dueDate: string | null }>;
  openActionItems: Array<{
    description: string;
    assigneeName: string | null;
    dueDate: string | null;
  }>;
  unresolvedQuestions: Array<{ askedBy: string; questionText: string }>;
}

export interface CatchUpInput {
  meetingTitle: string;
  startedAt: string;
  segments: AnalysisTranscriptSegment[];
  previousCatchUp?: CatchUpSummary;
  unresolvedQuestions?: Array<{ askedBy: string; questionText: string }>;
}

export interface RetrievedMemoryChunk {
  meetingId: string;
  meetingTitle: string;
  startedAt: string;
  startMs: number;
  endMs: number;
  content: string;
  similarity: number;
}

export interface MemoryRagAnswer {
  answer: string;
  citedChunkIndices: number[];
}

export interface AiProvider {
  readonly name: 'gemini';
  readonly modelName: string;
  generateMeetingIntelligence(input: MeetingAnalysisInput): Promise<AiMeetingAnalysis>;
  generateCatchUpSummary?(input: CatchUpInput): Promise<CatchUpSummary>;
  generateHandoverBrief?(input: HandoverBriefInput): Promise<string>;
  embedTexts(texts: string[], dimensions?: number): Promise<number[][]>;
  answerMemoryQuestion(input: {
    question: string;
    chunks: RetrievedMemoryChunk[];
  }): Promise<MemoryRagAnswer>;
}

export type SegmentLookupSource = Pick<TranscriptSegmentDto, 'id' | 'startMs' | 'endMs' | 'text'>;
