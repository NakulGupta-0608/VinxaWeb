# MeetScribe AI — Security & Privacy Architecture

## 1. Secret & API Key Management

- **Zero Client-Side Provider Secrets**: `DEEPGRAM_API_KEY`, `ASSEMBLYAI_API_KEY`, `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `INTEGRATION_ENCRYPTION_KEY` exist **only** in `apps/server` environment variables and are never exposed in `VITE_*` variables or bundled into `apps/web`.
- **Startup Validation**: `apps/server/src/config/env.ts` parses `process.env` with Zod at boot and immediately exits with a clear diagnostic error if required secrets are missing, malformed, or if `INTEGRATION_ENCRYPTION_KEY` is not 32 bytes (256 bits).
- **No Secrets in Logs**: Structured HTTP/WS logging redacts `Authorization`, `accessToken`, `share_token`, and decrypted webhook credentials.

---

## 2. Authentication & Authorization

- **REST API**: Every non-public route enforces `requireAuth`, verifying the Supabase JWT (`Authorization: Bearer <token>`) and attaching `req.userId`.
- **WebSocket (`/ws/transcribe`)**: Connections must authenticate during `session.start` (or via subprotocol token) within a 5-second timeout; unauthenticated sockets are closed with `1008 Policy Violation`. The server verifies that the authenticated `userId` owns the requested `meetingId` before opening an upstream STT session.
- **Database Defense-in-Depth (RLS)**: All 13 tables enable PostgreSQL Row-Level Security (`auth.uid() = user_id` or join through `meetings.user_id`). Even when the backend uses the Supabase client, every query explicitly filters by `userId`.

---

## 3. Shareable Read-Only Link Security

- **Token Generation**: `crypto.randomBytes(32).toString('base64url')` (256 bits of entropy — resistant to brute force).
- **Storage**: Only `SHA-256(token)` is stored in `meetings.share_token_hash`. Raw tokens are never stored in the database and cannot be recovered after creation (owners can revoke or regenerate).
- **Scope Minimization**: `GET /api/v1/public/meetings/:token` returns a strict public DTO (`PublicMeetingNotesDto`) containing only meeting title, date/duration, summary, decisions + evidence, action items, highlights, and transcript lines. It omits `user_id`, cross-meeting promises, internal IDs, and integration metadata.
- **Rate Limiting**: Public share routes are rate-limited per IP (e.g., 60 req/min) to deter scraping.

---

## 4. Input Validation, WebSocket & HTTP Hardening

- **Zod Validation**: Every REST body/query/param and WebSocket JSON control frame is validated against `packages/shared` schemas before business logic runs.
- **WebSocket Resource Limits**:
  - Max binary audio frame size: `64 KB` per message.
  - Max concurrent active recording sessions per user (configurable, e.g., `2`) to prevent STT credit abuse.
  - Idle audio timeout: closes upstream STT WebSocket automatically if no audio/heartbeat arrives within 120 seconds, preventing runaway session charges.
- **HTTP Hardening**: `helmet` security headers, strict `CORS_ORIGIN` allowlist (no wildcard `*` in production), `express.json({ limit: '1mb' })`, and express rate limiting on AI/RAG/auth-adjacent endpoints.

---

## 5. Webhook Integration Security (Jira & Azure DevOps)

- **Encryption at Rest**: User-supplied API tokens/PATs for Jira or Azure DevOps are encrypted server-side using **AES-256-GCM** (`INTEGRATION_ENCRYPTION_KEY`) with a unique random 96-bit IV per record (`iv:authTag:ciphertext`) before insertion into `webhook_integrations.encrypted_credentials`.
- **SSRF Protection**: Before saving or dispatching a webhook URL:
  1. Require `https:` scheme in production.
  2. Resolve DNS and reject loopback (`127.0.0.0/8`, `::1`), private (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`), link-local / cloud metadata (`169.254.0.0/16`, `fe80::/10`), and non-standard internal hostnames.
- **Timeout & Backoff**: Outbound webhook HTTP calls enforce a 10-second `AbortSignal.timeout(10_000)` and do not follow open redirects blindly.

---

## 6. AI Output Integrity & User Privacy

- **Anti-Hallucination Guardrails**:
  - Decisions, action items, and promises extracted by Gemini must be validated with Zod and checked against existing `transcript_segments` IDs for that meeting before persisting `decision_evidence` or `source_segment_id`.
  - Prompts explicitly instruct the model not to invent speakers, decisions, or tasks when none exist (returning empty arrays instead).
- **Recording Consent & Data Privacy**:
  - The browser UI displays a prominent live recording indicator showing active audio sources (`Microphone ON` / `Tab Audio ON`) and requires explicit user browser permission via `getUserMedia` and `getDisplayMedia`.
  - **Gemini Free Tier Privacy Notice**: Per Google AI Studio terms, prompts sent on the Gemini Free Tier may be used by Google for product improvement. Production deployments handling confidential meetings must use a **Paid Tier** Gemini API key (with Google Cloud billing linked), where prompts are not used to train models.
