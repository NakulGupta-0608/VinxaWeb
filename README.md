# MeetScribe AI

MeetScribe AI is a browser-based, real-time meeting intelligence application built for desktop Chrome and Edge with zero client software installation. It captures live audio from both the user's microphone and a shared browser meeting tab, streams sub-2-second diarized transcription with timestamps, and transforms conversations into structured summaries, evidence-linked decisions, action items, cross-meeting promises, and searchable organizational memory.

> **Current Project Stage:** Architecture, Database, API Contracts, and Phased Implementation Plan (Planning Complete — Implementation Pending Approval).

---

## Core Capabilities (MVP)

- **Dual-Source Browser Audio Capture**: Simultaneously captures the local microphone (`getUserMedia`) and shared meeting tab audio (`getDisplayMedia`) with Web Audio API routing—keeping local and remote audio channels separable for accurate speaker attribution.
- **Sub-2s Live Streaming Transcription**: Streams 16 kHz PCM audio over WebSockets through a replaceable STT provider abstraction (Deepgram Nova-3 primary, AssemblyAI Streaming v3 adapter, optional local Whisper batch fallback) with interim hypotheses and finalized segments.
- **Speaker Diarization & Timestamps**: Displays `You (Microphone)` vs. diarized remote speakers (`Speaker 1`, `Speaker 2`, etc., renamable) and millisecond-accurate timestamps on every transcript line.
- **Post-Meeting AI Intelligence**: Automatically generates a structured meeting summary, key topics, decisions, and action items upon stopping recording using Gemini structured JSON outputs validated with Zod.
- **Shareable Read-Only Meeting Notes**: Generates revocable, cryptographically random read-only links for external sharing without exposing private user workspace data.
- **Zero-Install Browser Experience**: Runs natively on desktop Google Chrome and Microsoft Edge.

## Advanced Product Capabilities

1. **Promise Tracker**: Extracts commitments made during meetings and tracks their lifecycle (`open`, `fulfilled`, `overdue`, `cancelled`) across future meetings.
2. **Evidence-Linked Decisions**: Links every extracted decision directly to its supporting `transcript_segments` IDs and verbatim timestamps so users can verify why a decision was recorded.
3. **Live Meeting Health Monitor**: Computes real-time speaking time distribution, participation balance score, and open/unanswered questions during the live session.
4. **Smart Meeting Memory (RAG)**: Indexes finalized transcripts into Supabase `pgvector` using `gemini-embedding-001` so users can ask natural-language questions across past meetings with grounded transcript citations.
5. **Smart Meeting Handover**: Surfaces unresolved action items, open promises, and lingering questions from prior meetings in a series before a new meeting begins.
6. **Smart Highlights**: Allows one-click timestamped bookmarking during or after a meeting with direct jump-to-transcript navigation.
7. **Multilingual Transcription**: Supports monolingual and 55-language code-switching (`language=multi` via Deepgram Nova-3) selectable per meeting.
8. **Webhook Integrations**: Exports action items and meeting events to **Jira** and **Azure DevOps** with encrypted credentials, SSRF protection, and retry tracking.

---

## Proposed Monorepo Structure

```text
MeetScribe/
├── apps/
│   ├── web/                  # React + TypeScript + Vite + Tailwind CSS frontend
│   └── server/               # Node.js + Express + TypeScript + WebSocket backend
├── packages/
│   └── shared/               # Shared Zod schemas, DTOs, WS event types, constants
├── supabase/
│   └── migrations/           # SQL migrations (tables, pgvector, indexes, RLS)
├── .env.example              # Environment variable template
├── package.json              # npm workspaces root configuration
├── tsconfig.base.json        # Strict shared TypeScript configuration
├── README.md
├── ARCHITECTURE.md
├── DEVELOPMENT_PLAN.md
├── DATABASE_SCHEMA.md
├── API_CONTRACTS.md
├── TECH_STACK_DECISIONS.md
└── SECURITY.md
```

---

## Technology Summary

| Layer                     | Selection                                                                | Purpose                                                      |
| :------------------------ | :----------------------------------------------------------------------- | :----------------------------------------------------------- |
| **Frontend**              | React, TypeScript (strict), Vite, Tailwind CSS                           | Fast modular SPA with Web Audio / MediaRecorder capture      |
| **Backend**               | Node.js (v24+), Express, TypeScript, `ws`                                | REST API, WebSocket audio relay, provider orchestration      |
| **Speech-to-Text**        | Deepgram Nova-3 (Primary), AssemblyAI Streaming v3 (Adapter)             | Sub-2s streaming, `diarize`, `multichannel`, 55-lang support |
| **AI / LLM & Embeddings** | Gemini API (`@google/genai`: `gemini-3.8-flash`, `gemini-embedding-001`) | Structured JSON extraction + 768d MRL RAG embeddings         |
| **Database & Vector**     | Supabase PostgreSQL + `pgvector` + Supabase Auth                         | Relational integrity, RLS, HNSW semantic search              |
| **Validation**            | Zod                                                                      | Runtime validation for env, HTTP, WS, and LLM JSON outputs   |

---

## Prerequisites (When Implementation Begins)

- **Node.js**: `v24.x` (verified local environment: `v24.18.0`, `npm 11.16.0`)
- **Browser**: Desktop Google Chrome or Microsoft Edge (required for `getDisplayMedia` tab audio capture)
- **Accounts / Keys** (configured server-side in `.env`, see [.env.example](./.env.example)):
  - Supabase project (URL, Anon Key, Service Role Key, JWT Secret / JWKS)
  - Deepgram API Key (or AssemblyAI API Key)
  - Google AI Studio / Gemini API Key

---

## Documentation Index

- [ARCHITECTURE.md](./ARCHITECTURE.md) — System architecture, audio pipeline, provider abstractions, frontend pages, and dependency map
- [DATABASE_SCHEMA.md](./DATABASE_SCHEMA.md) — PostgreSQL + `pgvector` tables, ER diagram, indexes, and Row-Level Security policies
- [API_CONTRACTS.md](./API_CONTRACTS.md) — REST endpoints, WebSocket streaming protocol, and Zod payload contracts
- [TECH_STACK_DECISIONS.md](./TECH_STACK_DECISIONS.md) — Provider evaluations, official pricing/capability verification, and trade-offs
- [DEVELOPMENT_PLAN.md](./DEVELOPMENT_PLAN.md) — Phased implementation roadmap, acceptance criteria, and risk mitigation
- [SECURITY.md](./SECURITY.md) — Key management, auth, share-link cryptography, webhook SSRF protection, and privacy rules
- [.env.example](./.env.example) — Required environment variables and safe defaults
