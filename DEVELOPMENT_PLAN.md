# MeetScribe AI — Development Plan

## 1. Phased Delivery Strategy

Development is broken into **8 small, verifiable phases** (Phase 0 through Phase 7). Each phase delivers an end-to-end testable slice, passes `tsc --noEmit` (strict mode) and unit/integration tests, and preserves all prior functionality.

---

### Phase 0: Workspace & Toolchain Bootstrap

- **Objectives**: Initialize the npm workspaces monorepo (`apps/web`, `apps/server`, `packages/shared`) with strict TypeScript, linting, test runner (Vitest), and fail-fast environment validation.
- **Deliverables**:
  - Root `package.json`, `tsconfig.base.json`, ESLint/Prettier config.
  - `packages/shared` with core types, Zod schemas, and error envelopes.
  - `apps/server` Express skeleton with `/api/v1/health`, Helmet, CORS, structured logging, and Zod `env.ts`.
  - `apps/web` Vite + React + TypeScript + Tailwind CSS skeleton.
- **Dependencies**: None.
- **Verification**: `npm run typecheck`, `npm run lint`, `npm test`, and `/api/v1/health` returns `200 OK`.

---

### Phase 1: Database Schema, Auth & Core Meeting CRUD

- **Objectives**: Provision Supabase PostgreSQL schema with `pgvector`, Row-Level Security (RLS), Supabase Auth JWT middleware, and basic Meeting CRUD.
- **Deliverables**:
  - SQL migrations in `supabase/migrations/` covering all tables and RLS policies.
  - Server JWT verification middleware (`apps/server/src/middleware/auth.ts`).
  - Meeting CRUD endpoints (`POST /meetings`, `GET /meetings`, `GET /meetings/:id`, `DELETE /meetings/:id`).
  - Frontend `/login` page and Dashboard shell with real Supabase Auth session.
- **Dependencies**: Phase 0, Supabase project credentials.
- **Verification**: Integration tests for auth rejection (`401`) and RLS isolation; browser login + meeting creation flow verified.

---

### Phase 2: Dual-Source Audio Capture & Sub-2s Live Streaming Transcription (MVP Core)

- **Objectives**: Capture mic + shared meeting tab audio in Chrome/Edge and stream diarized, timestamped transcripts under 2 seconds latency.
- **Deliverables**:
  - Browser audio engine (`getUserMedia`, `getDisplayMedia` with `videoTrack.stop()`, `AudioContext`, `AudioWorkletNode` 16 kHz `linear16` PCM, dual VU meters).
  - Backend `/ws/transcribe` WebSocket gateway with JWT upgrade auth and backpressure guards.
  - `SpeechToTextProvider` interface + `DeepgramStreamingProvider` (Nova-3, `multichannel`, `diarize`, `interim_results`).
  - `AssemblyAIStreamingProvider` adapter implementation for provider portability.
  - Live Meeting Studio UI (`/meetings/live`) displaying interim + final lines with speaker labels (`You` / `Speaker N`), timestamps, and speaker rename.
  - Persistence of finalized `transcript_segments` and `meeting_participants`.
- **Dependencies**: Phase 1, Deepgram API key.
- **Verification**: Unit tests for PCM framing and STT adapters; live Chrome/Edge browser verification capturing microphone + a muted/playing YouTube or Google Meet tab with <2s transcript latency.

---

### Phase 3: Post-Meeting AI Summary, Evidence-Linked Decisions & Shareable Notes (MVP Complete)

- **Objectives**: Generate structured summary, decisions, and action items when recording stops, and enable secure public read-only sharing.
- **Deliverables**:
  - `AiProvider` interface + `GeminiAiProvider` (`@google/genai`, `gemini-3.8-flash`, JSON Schema + Zod validation, map-reduce chunking for long transcripts, `429` retry/backoff).
  - Post-stop pipeline (`POST /meetings/:id/stop`) persisting `meeting_summaries`, `decisions`, `decision_evidence` (validated against real `transcript_segments`), and `action_items`.
  - Meeting Detail page (`/meetings/:id`) with interactive evidence jumping (clicking a decision's evidence highlights and scrolls to the exact transcript segment).
  - Cryptographic share token generation (`POST /meetings/:id/share`) and public read-only page (`/share/:token`).
- **Dependencies**: Phase 2, Gemini API key.
- **Verification**: Unit tests validating Zod rejection of malformed LLM responses and evidence-ID hallucination filtering; browser verification of stop -> summary -> evidence jump -> incognito share link.

---

### Phase 4: Live Meeting Health Monitor, Smart Highlights & Multilingual Mode

- **Objectives**: Enrich the live and post-meeting experience with participation analytics, bookmarking, and multilingual support.
- **Deliverables**:
  - Real-time `HealthMonitorService` computing speaking time per participant, Shannon-entropy participation balance score, and live unanswered question detection.
  - Live Health Monitor sidebar widget in `/meetings/live`.
  - Smart Highlights (`POST /meetings/:id/highlights` and WebSocket `highlight.create`) with timestamped jump links.
  - Language selector on session start (`multi` for 55-language Nova-3 code-switching or explicit BCP-47 languages).
- **Dependencies**: Phase 3.
- **Verification**: Unit tests for speaking time & balance math; browser check creating highlights during recording and viewing live health updates.

---

### Phase 5: Promise Tracker & Smart Meeting Handover

- **Objectives**: Track commitments across meetings and surface unresolved context before the next meeting in a series.
- **Deliverables**:
  - Commitment extraction into `promises` table during post-meeting analysis, linked to `origin_meeting_id` and `source_segment_id`.
  - Global Promise Tracker page (`/promises`) with status updates (`open`, `fulfilled`, `overdue`, `cancelled`) and origin transcript deep-links.
  - `meeting_series` support and `GET /meetings/handover-context?seriesId=...` synthesizing open promises, unresolved action items, and unanswered questions into a pre-meeting Handover drawer.
- **Dependencies**: Phase 4.
- **Verification**: Integration test across two sequential meetings in a series confirming carryover of unresolved items.

---

### Phase 6: Smart Meeting Memory (pgvector RAG)

- **Objectives**: Enable semantic Q&A across historical meetings with grounded transcript citations.
- **Deliverables**:
  - Transcript chunker + `gemini-embedding-001` (`768` dimensions) indexing job triggered after meeting finalization.
  - PostgreSQL HNSW vector similarity search RPC (`match_meeting_chunks`) scoped strictly to `auth.uid()` / `user_id`.
  - `POST /api/v1/memory/query` endpoint returning grounded answers + exact `[meetingId, title, startMs, quote]` citations.
  - Smart Meeting Memory chat page (`/memory`).
- **Dependencies**: Phase 3 & Phase 1 (`pgvector` migration).
- **Verification**: Integration tests confirming cross-user isolation (User A cannot retrieve User B's chunks) and citation integrity; browser verification on `/memory`.

---

### Phase 7: Webhook Integrations (Jira & Azure DevOps) & Production Hardening

- **Objectives**: Export action items to external trackers securely and perform full end-to-end verification.
- **Deliverables**:
  - Integration configuration endpoints (`/api/v1/integrations`) with AES-256-GCM credential encryption and SSRF IP/host validation.
  - Jira REST v3 & Azure DevOps Work Item REST clients with retry queue and `webhook_deliveries` audit log.
  - Settings & Integrations UI (`/settings`) and one-click export buttons on action items.
  - Full security audit, TypeScript strict check, test suite run, and Chrome/Edge E2E verification.
- **Dependencies**: Phase 3–6.
- **Verification**: Mocked HTTP adapter tests for Jira/ADO payloads and retry behavior; SSRF rejection tests; full E2E browser walkthrough.

---

## 2. Technical Risks & Mitigation

| Risk                                                                                                                          | Severity | Impact                                                  | Mitigation                                                                                                                                                                   |
| :---------------------------------------------------------------------------------------------------------------------------- | :------- | :------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`getDisplayMedia` missing tab audio** (user forgets "Share tab audio" checkbox or picks a window/screen without audio)      | High     | Remote speakers not recorded                            | Check `displayStream.getAudioTracks().length > 0` immediately; show clear guided prompt in UI allowing retry or mic-only continuation; set `systemAudio: 'include'`.         |
| **Acoustic echo / double-playback** when routing tab audio through `AudioContext`                                             | High     | Garbled transcript & feedback loop                      | Pass `suppressLocalAudioPlayback: false` so browser plays tab audio natively once; never connect `mic` or `tab` nodes to `audioContext.destination`.                         |
| **`MediaRecorder` WebM chunk corruption** when streaming to STT                                                               | High     | Delayed or failed live transcription                    | Use `AudioWorkletNode` to stream raw 16 kHz `linear16` PCM frames every 100 ms to STT; keep `MediaRecorder` solely for optional local file capture.                          |
| **STT Dual-Channel billing & provider differences** (`multichannel` bills 2× minutes on Deepgram; AssemblyAI v3 is mono-only) | Medium   | Unexpected credit burn or broken adapter                | Dynamically set `channels=1` when tab audio isn't active; for AssemblyAI adapter, open paired mono streams or clearly document channel behavior.                             |
| **Gemini Free Tier Rate Limits** (`5–10 RPM`, `20–500 RPD`) & training data policy                                            | High     | `429` errors during summary/RAG spikes; privacy concern | Implement token-bucket queue + exponential backoff; batch chunk embeddings in single `embedContent` requests; document Free Tier vs Paid Tier data privacy in `SECURITY.md`. |
| **Supabase Free Tier 500 MB limit & 7-day auto-pause**                                                                        | Medium   | Vector storage exhaustion or cold-start failure         | Use 768-dimension MRL embeddings (`~3 KB`/row vs 12 KB for 3072d); avoid storing raw audio blobs in PostgreSQL; document keep-alive/upgrade path.                            |
| **LLM Hallucinated Decision Evidence or Action Items**                                                                        | High     | Violates truthfulness/quality rules                     | Enforce JSON Schema + Zod validation; verify every `segmentId` exists in the meeting's persisted `transcript_segments`; discard ungrounded evidence references.              |
| **Webhook SSRF or leaked Jira/ADO tokens**                                                                                    | High     | Server network compromise or credential theft           | Encrypt credentials at rest (AES-256-GCM); validate URLs against private/link-local/loopback CIDR blocks; never return secrets in API responses.                             |
