# MeetScribe AI — Project Rules

These rules govern all development in the MeetScribe AI repository. Every pull request, milestone, and automated change must comply with them.

---

## 1. Architecture & Modularity

- **Source of Truth**: Follow `ARCHITECTURE.md`, `DATABASE_SCHEMA.md`, `API_CONTRACTS.md`, `DEVELOPMENT_PLAN.md`, `TECH_STACK_DECISIONS.md`, and `SECURITY.md`.
- **Workspace Boundaries**:
  - `packages/shared` holds shared Zod schemas, TypeScript DTOs, error codes, and WebSocket event contracts. It must not import from `apps/web` or `apps/server`.
  - `apps/web` contains React + TypeScript + Vite + Tailwind CSS UI and browser Web Audio / MediaRecorder modules.
  - `apps/server` contains Express REST routes, WebSocket relay, business services, database repositories, and replaceable STT/AI provider adapters.
  - `supabase/migrations` contains ordered, idempotent PostgreSQL + `pgvector` schema and RLS migrations.
- **Replaceable Providers**: Speech-to-Text (`SpeechToTextProvider`) and AI (`AiProvider`) integrations must sit behind clean interfaces so providers can be swapped via configuration without rewriting UI or domain services.

---

## 2. TypeScript & Code Quality

- **Strict TypeScript**: `strict: true`, `noUncheckedIndexedAccess: true`, `noUnusedLocals: true`, `noUnusedParameters: true` enforced via `tsconfig.base.json`. Avoid `any` and unsafe casts.
- **Formatting & Linting**: All code must pass `npm run lint` (ESLint) and `npm run format:check` (Prettier).
- **Runtime Validation**: Validate all environment variables, HTTP inputs, WebSocket messages, and LLM JSON outputs with Zod schemas.
- **Small, Focused Modules**: Keep functions single-purpose with shallow nesting and explicit error handling.

---

## 3. Security & Secret Hygiene

- **Zero Secrets in Frontend**: Never expose `DEEPGRAM_API_KEY`, `ASSEMBLYAI_API_KEY`, `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, or `INTEGRATION_ENCRYPTION_KEY` in `apps/web` or any `VITE_*` variable.
- **Env Hygiene**: Commit only `.env.example` with placeholder values. Never commit `.env`, `.env.*`, keys, or credentials.
- **Database Access Control**: Enable PostgreSQL Row-Level Security (RLS) on all user tables and verify ownership server-side.
- **Public Share Safety**: Shareable read-only links must use high-entropy tokens stored as SHA-256 hashes and return strictly scoped public DTOs.
- **Structured Logging Redaction**: Never log `Authorization` headers, tokens, API keys, or decrypted webhook credentials.

---

## 4. Product Truthfulness & Reliability

- **No Fake Implementations**: Do not ship hardcoded transcripts, simulated AI summaries, fabricated speaker identities, invented decisions/action items, or placeholder action buttons disguised as live features.
- **Verification Before Completion**: Every phase must pass `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test`, and `npm run build`, plus browser verification where applicable.
