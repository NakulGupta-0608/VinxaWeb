# MeetScribe AI — Technology Stack Decisions

Every technology choice below has been verified against current official provider documentation and evaluated against MeetScribe AI's requirements: sub-2s live streaming transcription, mic + browser tab audio capture on desktop Chrome/Edge with zero installation, speaker diarization, structured AI extraction, RAG memory, and strict TypeScript modularity.

---

## 1. Speech-to-Text (STT) Provider: Deepgram Nova-3 (Primary) + AssemblyAI Streaming v3 (Adapter)

### Provider Comparison (Verified Official Docs)

| Criterion                        | Deepgram (`nova-3` Streaming)                                                                                                | AssemblyAI (`assemblyai-stt-3-7-realtime`)                                                            | Local Whisper (`whisper.cpp` / `faster-whisper`)                                                     |
| :------------------------------- | :--------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------- |
| **Free Tier / Credits**          | **$200 free credit** (no expiration, no credit card required)                                                                | **$50 free credit** upon signup                                                                       | Free compute, requires local server GPU/CPU                                                          |
| **Streaming Pricing**            | Per-second audio billing: **$0.0077/min** monolingual, **$0.0092/min** multilingual + **~$0.0020/min** streaming diarization | Session-time billing: **$0.30–$0.45/hr** + **~$0.12/hr** diarization (billed while WebSocket is open) | Hardware & hosting cost                                                                              |
| **Latency**                      | **Sub-300ms** real-time streaming with `interim_results=true`                                                                | **~300ms** median turn latency with partial transcripts                                               | **Not native low-latency streaming**; requires VAD chunking (2–5s+) and heavy GPU for real-time feel |
| **Speaker Diarization**          | Supported via `diarize=true` on live WebSocket                                                                               | Supported via `speaker_labels=true` (max 10 speakers) on v3 WebSocket                                 | Requires separate pyannote pipeline (high latency, batch-oriented)                                   |
| **Multichannel (`mic` + `tab`)** | Native `multichannel=true` (up to 20 channels; 2x audio duration billing)                                                    | Mono PCM (`pcm_s16le`) per WebSocket session                                                          | N/A                                                                                                  |
| **Multilingual**                 | **55 languages** with code-switching (`model=nova-3&language=multi`)                                                         | Multilingual streaming supported on newer real-time models                                            | Strong batch multilingual                                                                            |

### Decision

- **Selected Primary**: **Deepgram Nova-3** via `SpeechToTextProvider` interface.
  - **Why**: $200 non-expiring credit (~148 hours of dual-channel multilingual diarized audio or ~300 hours mono), per-second billing (paused/silent time isn't penalized by open-session billing when closed or muted), native `multichannel=true` (separating Channel 0 `mic` from Channel 1 `tab` cleanly), `diarize=true`, and 55-language `multi` code-switching.
- **Selected Secondary Adapter**: **AssemblyAI Streaming v3 (`wss://streaming.assemblyai.com/v3/ws`)**.
  - **Why**: Keeps the STT layer provably replaceable and provides seamless fallback if Deepgram credits exhaust.
- **Why Local Whisper was NOT selected as primary**: Whisper is an encoder-decoder batch architecture. Simulating streaming via sliding windows introduces jitter, duplicated words, high server CPU/GPU requirements, and poor live diarization—making it unsuitable as a native <2s streaming engine. It is retained strictly as an optional `BatchTranscriptionProvider` fallback.

---

## 2. AI / LLM & Embeddings: Google Gemini API (`@google/genai`)

### Evaluation (Verified Official Docs)

- **LLM Candidate**: **`gemini-3.8-flash`** (free-tier eligible via Google AI Studio, paid tier ~$0.10–$0.30 / 1M input tokens).
- **Embeddings**: **`gemini-embedding-001`** (100+ languages, 2,048 max input tokens, Matryoshka Representation Learning supporting `3072`, `1536`, or **`768`** dimensions; ~$0.15 / 1M input tokens, free-tier accessible).
- **Structured Output**: Native `responseMimeType: 'application/json'` + `responseSchema` paired with server-side **Zod** validation guarantees strict schema conformance for summaries, evidence-linked decisions, action items, and promises.

### Decision & Alternatives Rejected

- **Selected**: **Gemini API (`@google/genai`)** behind an `AiProvider` interface.
- **Why not OpenAI / Anthropic as initial default**: Neither offers a comparable persistent no-card free tier for rapid MVP prototyping + unified embeddings in one SDK.
- **Rate-Limit & Privacy Caveats**: Free tier imposes tight limits (~5–10 RPM, 20–500 RPD) and Google may use Free Tier prompts for product improvement. Our architecture includes a rate-limit backoff queue and recommends switching to a Paid Tier key (`GOOGLE_CLOUD_BILLING`) for production confidential meetings.

---

## 3. Database & Vector Store: Supabase PostgreSQL + `pgvector`

### Evaluation (Verified Official Docs)

- **Free Tier**: **500 MB** database storage, **50,000 MAUs** (Supabase Auth), **5 GB** egress, `pgvector` included out of the box.
- **Caveats**: Projects pause after **7 days of inactivity** on the Free Tier (incurring cold-start wake delay), and no automated backups are included on Free Tier (Pro Plan $25/mo removes auto-pause and provides 8 GB + daily backups).

### Decision & Alternatives Rejected

- **Selected**: **Supabase PostgreSQL + `pgvector` (768d HNSW index) + Supabase Auth**.
  - **Why**: Keeping relational data (`meetings`, `transcript_segments`, `decisions`) and vector embeddings (`meeting_embeddings`) in one ACID database lets `decision_evidence` and RAG chunks reference exact `transcript_segments(id)` foreign keys, eliminates dual-sync bugs, and enforces multi-tenant isolation via PostgreSQL Row-Level Security (RLS).
- **Why not Pinecone/Qdrant + separate DB or MongoDB**: Adding a separate vector store introduces eventual-consistency drift when meetings are deleted or edited, doubles operational complexity, and lacks relational joins with `transcript_segments`.

---

## 4. Browser Audio Capture: `getUserMedia` + `getDisplayMedia` + `AudioWorkletNode` + `MediaRecorder`

### Decision & Alternatives Rejected

- **Selected**: Web Audio API (`AudioContext` + `AudioWorkletNode` outputting 16 kHz `linear16` PCM every 100 ms) for live STT streaming + optional `MediaRecorder` (`audio/webm;codecs=opus`) for local recording archival.
- **Why not `MediaRecorder`-only WebSocket streaming**: In Chrome/Edge, `MediaRecorder` emits an EBML/WebM container header only on the first chunk and buffers frames internally, increasing latency variance and breaking mid-stream reconnects if chunk 0 is missed. `AudioWorkletNode` provides deterministic 128-sample quantum processing and clean Channel 0 (`mic`) / Channel 1 (`tab`) interleaving.
- **Chrome/Edge `getDisplayMedia` rule**: `video: true` is required by browser spec even for audio-only capture; MeetScribe stops the video track immediately upon capture resolution and uses `systemAudio: 'include'`, `selfBrowserSurface: 'exclude'`, and `suppressLocalAudioPlayback: false`.

---

## 5. Frontend & Backend Frameworks

- **Frontend: React + TypeScript (strict) + Vite + Tailwind CSS**
  - **Why**: Rapid HMR, zero SSR complexity for a browser-hardware-centric live audio studio (Web Audio / MediaRecorder run client-side), clean modular component architecture.
  - **Why not Next.js**: Server-Side Rendering adds complexity without benefiting an authenticated real-time WebSocket/AudioWorklet studio, and Express already owns the persistent WebSocket relay.
- **Backend: Node.js (v24) + Express + TypeScript + `ws`**
  - **Why**: Native `ws` handles raw binary PCM `ArrayBuffer` frames with minimal protocol overhead compared to Socket.IO's custom framing/polling fallback, and shares TypeScript/Zod schemas directly via `packages/shared`.
  - **Why not Socket.IO**: Socket.IO adds framing overhead for high-frequency 100 ms binary PCM streams and isn't needed since modern Chrome/Edge natively support standard WebSockets.
