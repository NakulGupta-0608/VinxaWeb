# MeetScribe AI — System Architecture

## 1. High-Level Architecture

MeetScribe AI uses a **monorepo client–relay–provider architecture**. The browser captures microphone and shared meeting tab audio, routes them through the Web Audio API (`AudioContext` + `AudioWorkletNode`) to emit low-latency 16 kHz `linear16` PCM frames, and streams them over an authenticated WebSocket to the Express backend. The backend keeps all third-party API keys strictly server-side, relays audio to the active `SpeechToTextProvider` (Deepgram Nova-3 by default), computes live meeting health metrics, persists finalized segments to Supabase PostgreSQL, and orchestrates Gemini post-meeting intelligence and `pgvector` RAG indexing.

```mermaid
flowchart TB
    subgraph Browser["Browser Client (Chrome / Edge Desktop)"]
        MIC["getUserMedia (Microphone)"]
        TAB["getDisplayMedia (Meeting Tab Audio)"]
        WA["Web Audio API (AudioContext + AudioWorkletNode)\n16 kHz Dual-Channel PCM + RMS Levels"]
        MR["MediaRecorder API (Optional Local WebM/Opus Archive)"]
        UI["React + Vite + Tailwind UI\n(Live Transcript, Health Monitor, Highlights)"]
    end

    subgraph Server["Node.js + Express + TypeScript Backend"]
        AUTH["Supabase JWT Auth Middleware"]
        REST["REST API (/api/v1/*)"]
        WS["WebSocket Relay (/ws/transcribe)"]
        STT["SpeechToTextProvider Interface\n(Deepgram Nova-3 | AssemblyAI v3 | Whisper Batch Fallback)"]
        HEALTH["Live Health Engine\n(Talk Ratio, Balance, Open Questions)"]
        AI["AiProvider Interface\n(Gemini Flash JSON Schema + gemini-embedding-001)"]
        HOOK["Webhook Dispatcher\n(Jira & Azure DevOps + Retry Queue)"]
    end

    subgraph Data["Supabase Platform"]
        DB[("PostgreSQL + RLS")]
        VEC[("pgvector (768d HNSW)")]
        SAUTH["Supabase Auth"]
    end

    subgraph External["External APIs"]
        DG["Deepgram / AssemblyAI WSS"]
        GEM["Google Gemini API"]
        EXT["Jira / Azure DevOps"]
    end

    MIC --> WA
    TAB --> WA
    MIC --> MR
    TAB --> MR
    WA -- "Binary PCM Frames + Control JSON" --> WS
    UI <-- "REST + Auth JWT" --> REST
    WS <-- "Interim / Final Transcript + Health Events" --> UI

    AUTH --> REST
    AUTH --> WS
    WS --> STT
    STT <-- "WSS Audio / Transcript" --> DG
    STT --> HEALTH
    STT --> DB
    REST --> AI
    AI --> GEM
    AI --> DB
    AI --> VEC
    REST --> DB
    REST --> HOOK
    HOOK --> EXT
    SAUTH -. "JWT Verification" .-> AUTH
```

---

## 2. Dual-Source Audio Capture & Streaming Pipeline

### Why Dual-Channel (`AudioWorklet` + `MediaRecorder`) Instead of `MediaRecorder`-Only Streaming

1. **Speaker Attribution Between Local User and Remote Tab**:
   - `getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })` captures the local user's voice on **Channel 0 (`mic`)**.
   - `getDisplayMedia({ video: true, audio: { systemAudio: 'include', suppressLocalAudioPlayback: false }, selfBrowserSurface: 'exclude' })` captures the shared meeting tab on **Channel 1 (`tab`)**.
   - Per the W3C Screen Capture spec in Chrome/Edge, `video: true` is mandatory; as soon as the `MediaStream` resolves, the client calls `videoTrack.stop()` so no screen video frames are processed or transmitted.
   - Using `ChannelMergerNode(2)` inside `AudioContext` (`sampleRate: 16000` or resampled in the `AudioWorkletProcessor`), Channel 0 is guaranteed to be `You (Microphone)`, while Channel 1 carries remote participants and is diarized by the STT provider (`Speaker 1`, `Speaker 2`, etc.).
   - **No Audio Echo**: Neither `mic` nor `tab` is connected to `audioContext.destination` when `suppressLocalAudioPlayback: false` is active, preventing echo or double-playback.

2. **Sub-2s Latency via `AudioWorkletNode`**:
   - Streaming `MediaRecorder` WebM/Opus chunks over a WebSocket suffers from container header dependency (only chunk 0 has the EBML header) and variable encoder buffering latency.
   - Instead, an `AudioWorkletProcessor` buffers 128-sample render quanta into **100 ms frames** of interleaved `int16` (`linear16`) PCM and posts them to the WebSocket client. This produces consistent ~300–600 ms end-to-end transcript latency, well under the 2-second target.
   - `MediaRecorder` (`audio/webm;codecs=opus`) can run in parallel purely for optional local recording download or optional offline fallback.

---

## 3. Replaceable Provider Abstractions

### 3.1 `SpeechToTextProvider` (`apps/server/src/providers/stt/`)

Every STT implementation satisfies a strict TypeScript interface so providers can be switched via configuration (`STT_PROVIDER=deepgram|assemblyai`) without touching business logic or UI code:

```typescript
export interface SttStreamConfig {
  meetingId: string;
  sampleRate: number; // 16000
  channels: 1 | 2; // 1 = mic-only, 2 = mic (ch0) + tab (ch1)
  language: string; // e.g. 'en-US', 'multi'
  enableDiarization: boolean;
}

export interface SttTranscriptEvent {
  type: 'interim' | 'final';
  channelIndex: number; // 0 = mic, 1 = tab
  speakerKey: string; // 'you' for ch0, 'speaker_0'..'speaker_n' for ch1
  text: string;
  startMs: number;
  endMs: number;
  confidence: number;
  language?: string;
}

export interface SpeechToTextProvider {
  readonly name: string;
  createLiveSession(
    config: SttStreamConfig,
    onTranscript: (event: SttTranscriptEvent) => void,
    onError: (err: Error) => void,
  ): Promise<SttLiveSession>;
}
```

- **`DeepgramStreamingProvider` (Primary)**: Connects to `wss://api.deepgram.com/v1/listen` with `model=nova-3`, `encoding=linear16`, `sample_rate=16000`, `channels=1|2`, `multichannel=true` (when 2 channels), `diarize=true`, `interim_results=true`, `smart_format=true`, `utterance_end_ms=1000`, and `language=multi` (for multilingual) or explicit BCP-47 code.
- **`AssemblyAIStreamingProvider` (Secondary)**: Connects to `wss://streaming.assemblyai.com/v3/ws` with `speech_model=assemblyai-stt-3-7-realtime`, `sample_rate=16000`, `speaker_labels=true`. Note: AssemblyAI v3 streaming expects mono PCM, so when both mic and tab are active, the backend opens two coordinated AssemblyAI streams (Channel 0 mic, Channel 1 tab) or mixes with channel metadata.
- **`WhisperBatchFallback` (Optional Offline Alternative)**: Explicitly implements `BatchTranscriptionProvider` (not `SpeechToTextProvider`) for post-recording file transcription when cloud keys are unavailable; never disguised as sub-2s native streaming.

### 3.2 `AiProvider` (`apps/server/src/providers/ai/`)

```typescript
export interface AiProvider {
  readonly name: string;
  generateMeetingIntelligence(input: MeetingAnalysisInput): Promise<MeetingIntelligenceOutput>;
  generateHandoverBrief(input: HandoverInput): Promise<HandoverOutput>;
  embedTexts(texts: string[], dimensions?: number): Promise<number[][]>;
  answerMemoryQuestion(input: RagQueryInput): Promise<RagAnswerOutput>;
}
```

- **`GeminiAiProvider` (Primary)**: Uses `@google/genai` with `gemini-3.8-flash` (free-tier eligible) enforcing `responseMimeType: 'application/json'` and `responseSchema`, then double-validates every response with Zod schemas in `packages/shared`. Embeddings use `gemini-embedding-001` configured with `outputDimensionality: 768` (Matryoshka Representation Learning) to balance semantic recall with Supabase Free Tier 500 MB storage limits.
- **Rate-Limit Resilience**: Includes a token-bucket queue and exponential backoff on HTTP `429 RESOURCE_EXHAUSTED` (free tier ~5–10 RPM) plus chunked map-reduce summarization for long meetings (>1.5 hours).

---

## 4. Core & Advanced Subsystem Flows

### 4.1 Live Meeting Health Monitor

- **Speaking Time & Participation Balance**: Updated incrementally in memory on every `transcript.final` event (`endMs - startMs` per `speakerKey`) and broadcast via `health.update` WebSocket events every 5 seconds (and persisted to `meeting_participants` and `meeting_summaries.health_snapshot`). Balance score uses normalized Shannon entropy ($0\text{–}100\%$) across active speakers so single-speaker monologues visibly lower balance.
- **Unanswered Questions**: Lightweight rule-based + punctuation/interrogative detection flags questions during the live stream (`meeting_questions` with status `unanswered`). Subsequent turns from a _different_ speaker within a configurable window or explicit post-meeting AI verification mark questions as `answered` with `answered_segment_id`.

### 4.2 Evidence-Linked Decisions & Promise Tracker

- When generating post-meeting intelligence, the Gemini prompt receives transcript segments prefixed with their exact `[segmentId | startMs-endMs | speaker]` markers.
- The structured JSON schema requires `decisions[].evidence[]` to reference valid `segmentId`s and exact verbatim `quote` substrings. Backend validation verifies that every `segmentId` actually belongs to the meeting in PostgreSQL (rejecting/stripping hallucinated IDs before saving to `decision_evidence`).
- Commitments extracted into `promises` link `origin_meeting_id` + `source_segment_id` and surface in the global **Promise Tracker** and next meeting's **Smart Meeting Handover**.

### 4.3 Smart Meeting Memory (RAG)

1. When a meeting stops, finalized transcript segments are grouped into overlapping speaker-preserving chunks (~350–500 tokens, 15% overlap).
2. `gemini-embedding-001` generates 768-dimensional vectors stored in `meeting_embeddings`.
3. User queries embed the question, execute a user-scoped cosine similarity search (`<=>`) in PostgreSQL (filtered by `user_id` + optional date/meeting filters), and pass top-$k$ chunks to Gemini to produce a cited answer referencing exact `meetingId`, `title`, and `startMs` timestamps.

### 4.4 Shareable Read-Only Links

- Enabling sharing generates a 32-byte (`256-bit`) cryptographically random URL-safe token returned once to the owner.
- Only the **SHA-256 hash** (`share_token_hash`) is persisted in `meetings`.
- Public requests hit `GET /api/v1/public/meetings/:token`, which hashes the incoming token, verifies `share_enabled = true`, and returns a strict read-only DTO (title, timestamps, summary, decisions with evidence, action items, highlights, sanitized transcript)—never internal user IDs, emails, promises across other meetings, or webhook settings.

---

## 5. Frontend Pages & Component Map

| Route            | Page                    | Key Components & Features                                                                                                                                                                 |
| :--------------- | :---------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/login`         | Authentication          | Supabase Auth email/password & OAuth sign-in                                                                                                                                              |
| `/`              | Dashboard               | Recent meetings, quick-start recording CTA, open promises badge, series handover preview                                                                                                  |
| `/meetings/live` | Live Meeting Studio     | Mic + Tab audio selector, pre-meeting Handover drawer, dual VU meters, <2s streaming transcript, speaker rename, one-click Smart Highlight button, Live Health Monitor sidebar            |
| `/meetings/:id`  | Meeting Detail & Notes  | Synchronized transcript, Summary, Evidence-Linked Decisions (click evidence to jump/highlight transcript line), Action Items (status + Jira/ADO export), Highlights tab, Share Link modal |
| `/share/:token`  | Public Read-Only Notes  | Clean read-only view for external stakeholders (no auth required, scoped public DTO)                                                                                                      |
| `/promises`      | Promise Tracker         | Cross-meeting commitments table, filter by `open` / `overdue` / `fulfilled`, jump to origin meeting/segment                                                                               |
| `/memory`        | Smart Meeting Memory    | Conversational RAG search across past meetings with clickable timestamp citations                                                                                                         |
| `/settings`      | Settings & Integrations | Default language (`multi` / BCP-47), STT provider status, Jira & Azure DevOps webhook setup & test delivery                                                                               |

---

## 6. Module Dependency Map

```text
packages/shared (Zod schemas, TypeScript types, error codes, WS protocol)
   ▲                       ▲
   │                       │
apps/web                apps/server
├── api/ (REST client)  ├── config/ (Zod env validation)
├── audio/              ├── middleware/ (Supabase JWT auth, validation, error handler)
│   ├── capture.ts      ├── routes/ (meetings, shares, promises, memory, integrations)
│   ├── worklet.ts      ├── ws/ (transcribe gateway, session manager)
│   └── recorder.ts     ├── services/ (meeting, health, handover, rag, webhook)
├── components/         ├── providers/
├── hooks/              │   ├── stt/ (Deepgram, AssemblyAI, Whisper batch)
└── pages/              │   └── ai/ (Gemini Flash, Gemini Embeddings)
                        └── db/ (Supabase PostgreSQL + pgvector repositories)
```

No circular dependencies exist: `packages/shared` has zero runtime dependency on `apps/web` or `apps/server`; `routes` and `ws` depend on `services`, which depend on `providers` and `db`.
