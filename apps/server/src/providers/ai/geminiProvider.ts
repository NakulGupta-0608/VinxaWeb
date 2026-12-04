import { GoogleGenAI, Type, type Schema } from '@google/genai';
import { z } from 'zod';
import {
  CatchUpSummarySchema,
  type AiMeetingAnalysis,
  type CatchUpSummary,
} from '@meetscribe/shared';
import { parseAndValidateAiJson } from './grounding.js';
import type {
  AiProvider,
  AnalysisTranscriptSegment,
  CatchUpInput,
  HandoverBriefInput,
  MeetingAnalysisInput,
  MemoryRagAnswer,
  RetrievedMemoryChunk,
} from './types.js';

const MAX_DIRECT_TRANSCRIPT_CHARS = 90000;
const CHUNK_CHAR_BUDGET = 45000;

const MEETING_ANALYSIS_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  required: ['overview', 'keyTopics', 'decisions', 'actionItems', 'promises'],
  properties: {
    overview: {
      type: Type.STRING,
      description: 'Concise factual summary of what was actually discussed in the transcript.',
    },
    keyTopics: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    decisions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        required: ['title', 'description', 'status', 'evidence'],
        properties: {
          title: { type: Type.STRING },
          description: { type: Type.STRING },
          rationale: { type: Type.STRING, nullable: true },
          status: { type: Type.STRING, enum: ['confirmed', 'tentative', 'revisited'] },
          evidence: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              required: ['segmentId', 'quoteText'],
              properties: {
                segmentId: { type: Type.STRING },
                quoteText: { type: Type.STRING },
              },
            },
          },
        },
      },
    },
    actionItems: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        required: ['description', 'priority'],
        properties: {
          description: { type: Type.STRING },
          assigneeName: { type: Type.STRING, nullable: true },
          dueDate: {
            type: Type.STRING,
            nullable: true,
            description: 'ISO date YYYY-MM-DD only if explicitly stated, otherwise null.',
          },
          priority: { type: Type.STRING, enum: ['low', 'medium', 'high'] },
          sourceSegmentId: { type: Type.STRING, nullable: true },
        },
      },
    },
    promises: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        required: ['promisor', 'commitmentText'],
        properties: {
          promisor: { type: Type.STRING },
          promisee: { type: Type.STRING, nullable: true },
          commitmentText: { type: Type.STRING },
          dueDate: { type: Type.STRING, nullable: true },
          sourceSegmentId: { type: Type.STRING, nullable: true },
        },
      },
    },
  },
};

const CATCH_UP_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  required: [
    'meetingOverview',
    'importantPoints',
    'decisionsMade',
    'actionItems',
    'currentDiscussion',
    'pendingQuestions',
  ],
  properties: {
    meetingOverview: { type: Type.STRING },
    importantPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
    decisionsMade: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        required: ['statement', 'status'],
        properties: {
          statement: { type: Type.STRING },
          status: { type: Type.STRING, enum: ['confirmed', 'tentative'] },
        },
      },
    },
    actionItems: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        required: ['task'],
        properties: {
          task: { type: Type.STRING },
          owner: { type: Type.STRING, nullable: true },
          deadline: { type: Type.STRING, nullable: true },
        },
      },
    },
    currentDiscussion: { type: Type.STRING },
    pendingQuestions: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
};

export function formatSegmentsForPrompt(segments: AnalysisTranscriptSegment[]): string {
  return segments
    .map(
      (s) =>
        `[segmentId=${s.id} | ${Math.floor(s.startMs / 1000)}s-${Math.floor(s.endMs / 1000)}s | ${s.speakerName}]: ${s.text}`,
    )
    .join('\n');
}

export function chunkSegmentsByCharBudget(
  segments: AnalysisTranscriptSegment[],
  maxChars = CHUNK_CHAR_BUDGET,
): AnalysisTranscriptSegment[][] {
  const chunks: AnalysisTranscriptSegment[][] = [];
  let current: AnalysisTranscriptSegment[] = [];
  let currentChars = 0;

  for (const seg of segments) {
    const lineLen = seg.text.length + 96;
    if (current.length > 0 && currentChars + lineLen > maxChars) {
      chunks.push(current);
      current = [];
      currentChars = 0;
    }
    current.push(seg);
    currentChars += lineLen;
  }

  if (current.length > 0) {
    chunks.push(current);
  }

  return chunks;
}

function isRetryableGeminiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.toLowerCase().includes('timeout')
  );
}

function isFailoverEligibleError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    isRetryableGeminiError(err) ||
    msg.includes('404') ||
    msg.includes('NOT_FOUND') ||
    msg.toLowerCase().includes('no longer available')
  );
}

const DEFAULT_FALLBACK_GEMINI_MODELS = [
  'gemini-3.1-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-3-flash-preview',
  'gemini-3.8-flash',
] as const;

async function withBackoff<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let attempt = 0;
  let lastError: unknown;

  while (attempt < maxAttempts) {
    attempt += 1;
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (!isRetryableGeminiError(err) || attempt >= maxAttempts) {
        throw err;
      }
      const delayMs = 800 * Math.pow(2, attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  throw lastError;
}

export class GeminiAiProvider implements AiProvider {
  public readonly name = 'gemini' as const;
  private readonly client: GoogleGenAI;

  constructor(
    apiKey: string,
    public readonly modelName = 'gemini-3.1-flash-lite',
    private readonly embeddingModelName = 'gemini-embedding-001',
    private readonly defaultEmbeddingDimensions = 768,
  ) {
    this.client = new GoogleGenAI({ apiKey });
  }

  private async generateWithModelFallback(params: {
    contents: string;
    config?: {
      temperature?: number;
      responseMimeType?: string;
      responseSchema?: Schema;
      abortSignal?: AbortSignal;
    };
  }) {
    const candidates = Array.from(
      new Set([this.modelName, ...DEFAULT_FALLBACK_GEMINI_MODELS].filter(Boolean)),
    );

    let lastError: unknown;
    for (const candidateModel of candidates) {
      try {
        return await withBackoff(
          () =>
            this.client.models.generateContent({
              model: candidateModel,
              contents: params.contents,
              config: {
                ...params.config,
                abortSignal: params.config?.abortSignal ?? AbortSignal.timeout(25_000),
              },
            }),
          2,
        );
      } catch (err) {
        lastError = err;
        if (!isFailoverEligibleError(err)) {
          throw err;
        }
      }
    }

    throw lastError;
  }

  private async analyzeSingleBlock(
    meetingTitle: string,
    startedAt: string,
    formattedTranscript: string,
  ): Promise<AiMeetingAnalysis> {
    const prompt = [
      'You are MeetScribe AI, a strict factual meeting analyst.',
      'Analyze ONLY the provided transcript lines. Follow these rules strictly:',
      '1. Never invent speakers, decisions, action items, promises, dates, or segment IDs.',
      '2. If no decisions, action items, or promises were made, return empty arrays [].',
      '3. Every decision evidence item MUST cite an exact segmentId from `[segmentId=...]` and a verbatim quoteText from that line.',
      '4. Only include dueDate (YYYY-MM-DD) when explicitly mentioned in the meeting; otherwise use null.',
      '',
      `Meeting Title: ${meetingTitle}`,
      `Meeting Started At: ${startedAt}`,
      '',
      'Transcript:',
      formattedTranscript,
    ].join('\n');

    const response = await this.generateWithModelFallback({
      contents: prompt,
      config: {
        temperature: 0.1,
        responseMimeType: 'application/json',
        responseSchema: MEETING_ANALYSIS_RESPONSE_SCHEMA,
      },
    });

    const text = response.text;
    if (!text) {
      throw new Error('Gemini returned an empty response body.');
    }

    return parseAndValidateAiJson(text);
  }

  private async runCatchUpBlock(params: {
    meetingTitle: string;
    startedAt: string;
    formattedTranscript: string;
    previousCatchUp?: CatchUpSummary;
    unresolvedQuestions?: Array<{ askedBy: string; questionText: string }>;
  }): Promise<CatchUpSummary> {
    const promptLines = [
      'You are MeetScribe AI generating a concise "Catch Me Up" briefing for a participant who joined late or lost focus.',
      'Follow these rules strictly:',
      '1. Use ONLY facts explicitly present in the transcript below (and prior catch-up state if given). Never fabricate decisions, tasks, deadlines, or names.',
      '2. Preserve speaker/participant names as written.',
      '3. Distinguish finalized/agreed decisions ("confirmed") from proposals/suggestions still under discussion ("tentative").',
      '4. Do NOT repeat the transcript verbatim; synthesize concisely so it can be scanned in 15 seconds.',
      '5. In currentDiscussion, summarize what participants are discussing in the most recent lines right now and what they are trying to resolve.',
      '',
      `Meeting Title: ${params.meetingTitle}`,
      `Started At: ${params.startedAt}`,
    ];

    if (params.previousCatchUp) {
      promptLines.push(
        '',
        'Prior Catch-Up Summary So Far (update and merge with the new transcript lines below):',
        JSON.stringify(params.previousCatchUp),
      );
    }

    if (params.unresolvedQuestions && params.unresolvedQuestions.length > 0) {
      promptLines.push(
        '',
        'Detected Unresolved Questions:',
        ...params.unresolvedQuestions.map((q) => `- ${q.askedBy}: ${q.questionText}`),
      );
    }

    promptLines.push('', 'Transcript Lines:', params.formattedTranscript);

    const response = await this.generateWithModelFallback({
      contents: promptLines.join('\n'),
      config: {
        temperature: 0.1,
        responseMimeType: 'application/json',
        responseSchema: CATCH_UP_RESPONSE_SCHEMA,
      },
    });

    if (!response.text) {
      throw new Error('Gemini returned an empty Catch Me Up summary.');
    }

    return CatchUpSummarySchema.parse(JSON.parse(response.text));
  }

  public async generateCatchUpSummary(input: CatchUpInput): Promise<CatchUpSummary> {
    const chunks = chunkSegmentsByCharBudget(input.segments, CHUNK_CHAR_BUDGET);
    if (chunks.length === 0) {
      throw new Error('Cannot generate Catch Me Up summary without transcript segments.');
    }

    let rolling: CatchUpSummary | undefined = input.previousCatchUp;
    for (let i = 0; i < chunks.length; i += 1) {
      const chunk = chunks[i]!;
      const isLast = i === chunks.length - 1;
      rolling = await this.runCatchUpBlock({
        meetingTitle: input.meetingTitle,
        startedAt: input.startedAt,
        formattedTranscript: formatSegmentsForPrompt(chunk),
        previousCatchUp: rolling,
        unresolvedQuestions: isLast ? input.unresolvedQuestions : undefined,
      });
    }

    return rolling!;
  }

  public async generateMeetingIntelligence(
    input: MeetingAnalysisInput,
  ): Promise<AiMeetingAnalysis> {
    const fullText = formatSegmentsForPrompt(input.segments);
    if (fullText.length <= MAX_DIRECT_TRANSCRIPT_CHARS) {
      return this.analyzeSingleBlock(input.meetingTitle, input.startedAt, fullText);
    }

    // Map-reduce for long transcripts (>90k chars)
    const chunks = chunkSegmentsByCharBudget(input.segments, CHUNK_CHAR_BUDGET);
    const partials: AiMeetingAnalysis[] = [];
    for (const chunk of chunks) {
      const partial = await this.analyzeSingleBlock(
        input.meetingTitle,
        input.startedAt,
        formatSegmentsForPrompt(chunk),
      );
      partials.push(partial);
    }

    const combinedTopics = Array.from(new Set(partials.flatMap((p) => p.keyTopics)));
    const combinedDecisions = partials.flatMap((p) => p.decisions);
    const combinedActionItems = partials.flatMap((p) => p.actionItems);
    const combinedPromises = partials.flatMap((p) => p.promises);

    const synthesisResponse = await this.generateWithModelFallback({
      contents: [
        'Synthesize a concise 3-5 sentence executive overview from these partial meeting summaries.',
        'Do not invent any facts beyond what is written below.',
        ...partials.map((p, idx) => `Part ${idx + 1}: ${p.overview}`),
      ].join('\n\n'),
      config: {
        temperature: 0.1,
      },
    });

    return {
      overview: synthesisResponse.text?.trim() || partials.map((p) => p.overview).join(' '),
      keyTopics: combinedTopics,
      decisions: combinedDecisions,
      actionItems: combinedActionItems,
      promises: combinedPromises,
    };
  }

  public async generateHandoverBrief(input: HandoverBriefInput): Promise<string> {
    const prompt = [
      'You are MeetScribe AI preparing a concise 2-4 sentence pre-meeting handover brief.',
      'Summarize ONLY the unresolved commitments, action items, and unanswered questions below.',
      'Never invent items or details not present below.',
      '',
      `Series: ${input.seriesName ?? 'General Workspace'}`,
      `Previous Meeting: ${input.previousMeetingTitle ?? 'None'}`,
      `Previous Summary: ${input.previousSummaryOverview ?? 'None'}`,
      '',
      'Open Promises:',
      ...(input.openPromises.length > 0
        ? input.openPromises.map(
            (p) => `- ${p.promisor}: ${p.commitmentText}${p.dueDate ? ` (due ${p.dueDate})` : ''}`,
          )
        : ['- None']),
      '',
      'Open Action Items:',
      ...(input.openActionItems.length > 0
        ? input.openActionItems.map(
            (a) =>
              `- ${a.description}${a.assigneeName ? ` [${a.assigneeName}]` : ''}${a.dueDate ? ` (due ${a.dueDate})` : ''}`,
          )
        : ['- None']),
      '',
      'Unresolved Questions:',
      ...(input.unresolvedQuestions.length > 0
        ? input.unresolvedQuestions.map((q) => `- ${q.askedBy}: ${q.questionText}`)
        : ['- None']),
    ].join('\n');

    const response = await this.generateWithModelFallback({
      contents: prompt,
      config: {
        temperature: 0.1,
      },
    });

    return response.text?.trim() || '';
  }

  public async embedTexts(
    texts: string[],
    dimensions = this.defaultEmbeddingDimensions,
  ): Promise<number[][]> {
    if (texts.length === 0) return [];

    const batchSize = 20;
    const vectors: number[][] = [];

    for (let i = 0; i < texts.length; i += batchSize) {
      const batch = texts.slice(i, i + batchSize);
      const response = await withBackoff(() =>
        this.client.models.embedContent({
          model: this.embeddingModelName,
          contents: batch,
          config: {
            outputDimensionality: dimensions,
          },
        }),
      );

      const embeddings = response.embeddings ?? [];
      if (embeddings.length !== batch.length) {
        throw new Error('Embedding response count did not match input batch size.');
      }

      for (const item of embeddings) {
        if (!item.values || item.values.length !== dimensions) {
          throw new Error('Embedding vector had unexpected dimensionality.');
        }
        vectors.push(item.values);
      }
    }

    return vectors;
  }

  public async answerMemoryQuestion(input: {
    question: string;
    chunks: RetrievedMemoryChunk[];
  }): Promise<MemoryRagAnswer> {
    const ragSchema: Schema = {
      type: Type.OBJECT,
      required: ['answer', 'citedChunkIndices'],
      properties: {
        answer: { type: Type.STRING },
        citedChunkIndices: {
          type: Type.ARRAY,
          items: { type: Type.INTEGER },
        },
      },
    };

    const zodRagSchema = z.object({
      answer: z.string().min(1),
      citedChunkIndices: z.array(z.number().int().nonnegative()).default([]),
    });

    const contextLines = input.chunks
      .map(
        (chunk, idx) =>
          `[Chunk ${idx} | Meeting="${chunk.meetingTitle}" | Date=${chunk.startedAt} | Time=${Math.floor(chunk.startMs / 1000)}s]\n${chunk.content}`,
      )
      .join('\n\n---\n\n');

    const prompt = [
      'You are MeetScribe Memory, answering a user question strictly from their past meeting transcripts.',
      'Rules:',
      '1. Answer ONLY using facts explicitly stated in the provided transcript chunks.',
      '2. If the chunks do not contain enough information, state clearly that the recorded meetings do not mention it.',
      '3. Cite the 0-based Chunk indices that directly support your answer in citedChunkIndices.',
      '',
      `Question: ${input.question}`,
      '',
      'Retrieved Meeting Transcripts:',
      contextLines,
    ].join('\n');

    const response = await this.generateWithModelFallback({
      contents: prompt,
      config: {
        temperature: 0.1,
        responseMimeType: 'application/json',
        responseSchema: ragSchema,
      },
    });

    if (!response.text) {
      throw new Error('Gemini returned an empty memory answer.');
    }

    const parsed = zodRagSchema.parse(JSON.parse(response.text));
    const validIndices = Array.from(
      new Set(parsed.citedChunkIndices.filter((idx) => idx >= 0 && idx < input.chunks.length)),
    );

    return {
      answer: parsed.answer.trim(),
      citedChunkIndices: validIndices,
    };
  }
}
