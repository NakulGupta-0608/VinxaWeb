# MeetScribe AI — Database Schema (`Supabase PostgreSQL + pgvector`)

## 1. Design Principles

- **Supabase Auth Integration**: Every user-owned table references `auth.users(id)` and is protected by **Row-Level Security (RLS)** so users can only access their own records even if queried directly.
- **Transactional Grounding**: `decisions`, `action_items`, `promises`, `highlights`, and `meeting_embeddings` maintain foreign-key links to `transcript_segments(id)`, guaranteeing auditability and preventing ungrounded references.
- **Storage Efficiency for Supabase Free Tier (500 MB)**:
  - `meeting_embeddings.embedding` uses `vector(768)` via Gemini Matryoshka Representation Learning (MRL), reducing vector storage by 75% compared to `3072` dimensions while retaining high retrieval quality.
  - Raw audio files are _not_ stored as `bytea` in PostgreSQL; if optional archival is enabled, audio is stored in Supabase Storage or downloaded locally.
- **Secure Public Sharing**: `meetings.share_token_hash` stores only a SHA-256 hex digest of the share token. Public lookup occurs exclusively through a server-side endpoint or `SECURITY DEFINER` RPC using the hashed token—never via an open `USING (true)` RLS policy.

---

## 2. Entity-Relationship Diagram

```mermaid
erDiagram
    MEETING_SERIES ||--o{ MEETINGS : groups
    MEETINGS ||--o{ MEETING_PARTICIPANTS : has
    MEETINGS ||--o{ TRANSCRIPT_SEGMENTS : contains
    MEETING_PARTICIPANTS ||--o{ TRANSCRIPT_SEGMENTS : speaks
    MEETINGS ||--o| MEETING_SUMMARIES : summarized_by
    MEETINGS ||--o{ DECISIONS : yields
    DECISIONS ||--o{ DECISION_EVIDENCE : supported_by
    TRANSCRIPT_SEGMENTS ||--o{ DECISION_EVIDENCE : proves
    MEETINGS ||--o{ ACTION_ITEMS : assigns
    MEETINGS ||--o{ PROMISES : originates
    MEETINGS ||--o{ HIGHLIGHTS : bookmarks
    MEETINGS ||--o{ MEETING_QUESTIONS : tracks
    MEETINGS ||--o{ MEETING_EMBEDDINGS : indexed_into
    WEBHOOK_INTEGRATIONS ||--o{ WEBHOOK_DELIVERIES : logs
    ACTION_ITEMS ||--o{ WEBHOOK_DELIVERIES : exported_via
```

---

## 3. SQL Schema Definition

### 3.1 Extensions & Utility Triggers

```sql
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "vector";

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
```

### 3.2 `meeting_series` & `meetings`

```sql
CREATE TABLE public.meeting_series (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE public.meetings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  series_id UUID REFERENCES public.meeting_series(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'recording'
    CHECK (status IN ('recording', 'processing', 'completed', 'failed')),
  language_code TEXT NOT NULL DEFAULT 'multi',
  stt_provider TEXT NOT NULL DEFAULT 'deepgram',
  ai_provider TEXT,
  capture_mode TEXT NOT NULL DEFAULT 'mic_and_tab'
    CHECK (capture_mode IN ('mic_only', 'mic_and_tab')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ,
  duration_seconds INTEGER CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  share_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  share_token_hash TEXT UNIQUE,
  share_expires_at TIMESTAMPTZ,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_meetings_user_started ON public.meetings(user_id, started_at DESC);
CREATE INDEX idx_meetings_series ON public.meetings(series_id) WHERE series_id IS NOT NULL;
CREATE INDEX idx_meetings_share_hash ON public.meetings(share_token_hash) WHERE share_enabled = TRUE;
```

### 3.3 `meeting_participants` & `transcript_segments`

```sql
CREATE TABLE public.meeting_participants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id UUID NOT NULL REFERENCES public.meetings(id) ON DELETE CASCADE,
  speaker_key TEXT NOT NULL,                  -- e.g., 'you', 'speaker_0', 'speaker_1'
  display_name TEXT NOT NULL,                 -- e.g., 'You', 'Speaker 1', or user-renamed
  source_channel TEXT NOT NULL CHECK (source_channel IN ('mic', 'tab')),
  speaking_ms INTEGER NOT NULL DEFAULT 0 CHECK (speaking_ms >= 0),
  word_count INTEGER NOT NULL DEFAULT 0 CHECK (word_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (meeting_id, speaker_key)
);

CREATE TABLE public.transcript_segments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id UUID NOT NULL REFERENCES public.meetings(id) ON DELETE CASCADE,
  participant_id UUID REFERENCES public.meeting_participants(id) ON DELETE SET NULL,
  speaker_key TEXT NOT NULL,
  source_channel TEXT NOT NULL CHECK (source_channel IN ('mic', 'tab')),
  sequence_num INTEGER NOT NULL,
  text TEXT NOT NULL,
  start_ms INTEGER NOT NULL CHECK (start_ms >= 0),
  end_ms INTEGER NOT NULL CHECK (end_ms >= start_ms),
  confidence REAL CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
  detected_language TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (meeting_id, sequence_num)
);

CREATE INDEX idx_segments_meeting_seq ON public.transcript_segments(meeting_id, sequence_num);
CREATE INDEX idx_segments_meeting_time ON public.transcript_segments(meeting_id, start_ms);
```

### 3.4 `meeting_summaries`, `decisions`, `decision_evidence` & `action_items`

```sql
CREATE TABLE public.meeting_summaries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id UUID NOT NULL UNIQUE REFERENCES public.meetings(id) ON DELETE CASCADE,
  overview TEXT NOT NULL,
  key_topics JSONB NOT NULL DEFAULT '[]'::jsonb,
  health_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  handover_summary TEXT,
  model_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE public.decisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id UUID NOT NULL REFERENCES public.meetings(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  rationale TEXT,
  status TEXT NOT NULL DEFAULT 'confirmed'
    CHECK (status IN ('confirmed', 'tentative', 'revisited')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE public.decision_evidence (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  decision_id UUID NOT NULL REFERENCES public.decisions(id) ON DELETE CASCADE,
  transcript_segment_id UUID NOT NULL REFERENCES public.transcript_segments(id) ON DELETE CASCADE,
  quote_text TEXT NOT NULL,
  start_ms INTEGER NOT NULL,
  end_ms INTEGER NOT NULL
);

CREATE INDEX idx_decision_evidence_decision ON public.decision_evidence(decision_id);

CREATE TABLE public.action_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id UUID NOT NULL REFERENCES public.meetings(id) ON DELETE CASCADE,
  source_segment_id UUID REFERENCES public.transcript_segments(id) ON DELETE SET NULL,
  assignee_name TEXT,
  description TEXT NOT NULL,
  due_date DATE,
  priority TEXT NOT NULL DEFAULT 'medium'
    CHECK (priority IN ('low', 'medium', 'high')),
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'in_progress', 'done', 'cancelled')),
  external_provider TEXT CHECK (external_provider IN ('jira', 'azure_devops')),
  external_issue_key TEXT,
  external_issue_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_action_items_meeting ON public.action_items(meeting_id);
```

### 3.5 Advanced Feature Tables (`promises`, `highlights`, `meeting_questions`, `meeting_embeddings`)

```sql
CREATE TABLE public.promises (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  origin_meeting_id UUID NOT NULL REFERENCES public.meetings(id) ON DELETE CASCADE,
  fulfilled_meeting_id UUID REFERENCES public.meetings(id) ON DELETE SET NULL,
  source_segment_id UUID REFERENCES public.transcript_segments(id) ON DELETE SET NULL,
  promisor TEXT NOT NULL,
  promisee TEXT,
  commitment_text TEXT NOT NULL,
  due_date DATE,
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'fulfilled', 'overdue', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_promises_user_status ON public.promises(user_id, status);

CREATE TABLE public.highlights (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id UUID NOT NULL REFERENCES public.meetings(id) ON DELETE CASCADE,
  transcript_segment_id UUID REFERENCES public.transcript_segments(id) ON DELETE SET NULL,
  label TEXT NOT NULL DEFAULT 'Important',
  note TEXT,
  timestamp_ms INTEGER NOT NULL CHECK (timestamp_ms >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_highlights_meeting_time ON public.highlights(meeting_id, timestamp_ms);

CREATE TABLE public.meeting_questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id UUID NOT NULL REFERENCES public.meetings(id) ON DELETE CASCADE,
  transcript_segment_id UUID REFERENCES public.transcript_segments(id) ON DELETE CASCADE,
  answered_segment_id UUID REFERENCES public.transcript_segments(id) ON DELETE SET NULL,
  asked_by TEXT NOT NULL,
  question_text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'unanswered'
    CHECK (status IN ('unanswered', 'answered', 'deferred')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE public.meeting_embeddings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  meeting_id UUID NOT NULL REFERENCES public.meetings(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL,
  start_ms INTEGER NOT NULL,
  end_ms INTEGER NOT NULL,
  speaker_summary TEXT,
  content TEXT NOT NULL,
  embedding vector(768) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (meeting_id, chunk_index)
);

CREATE INDEX idx_embeddings_user_meeting ON public.meeting_embeddings(user_id, meeting_id);
CREATE INDEX idx_embeddings_hnsw ON public.meeting_embeddings
  USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);
```

### 3.6 Webhook Integrations (`webhook_integrations`, `webhook_deliveries`)

```sql
CREATE TABLE public.webhook_integrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('jira', 'azure_devops')),
  name TEXT NOT NULL,
  endpoint_url TEXT NOT NULL,
  project_key TEXT NOT NULL,
  encrypted_credentials TEXT NOT NULL,        -- AES-256-GCM ciphertext (server-side only)
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE public.webhook_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  integration_id UUID NOT NULL REFERENCES public.webhook_integrations(id) ON DELETE CASCADE,
  meeting_id UUID NOT NULL REFERENCES public.meetings(id) ON DELETE CASCADE,
  action_item_id UUID REFERENCES public.action_items(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL,
  response_status INTEGER,
  response_body TEXT,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'succeeded', 'failed')),
  next_retry_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

---

## 4. Row-Level Security (RLS) & Access Control

Every table enables RLS:

```sql
ALTER TABLE public.meetings ENABLE ROW LEVEL SECURITY;
-- (Enabled identically on all 13 tables)
```

- **Direct-owner tables** (`meeting_series`, `meetings`, `promises`, `meeting_embeddings`, `webhook_integrations`):
  `USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id)`.
- **Meeting-child tables** (`meeting_participants`, `transcript_segments`, `meeting_summaries`, `decisions`, `action_items`, `highlights`, `meeting_questions`):
  ```sql
  USING (
    EXISTS (
      SELECT 1 FROM public.meetings m
      WHERE m.id = meeting_id AND m.user_id = auth.uid()
    )
  )
  ```
- **Nested child tables** (`decision_evidence`, `webhook_deliveries`): Join through `decisions -> meetings` or `webhook_integrations` checking `user_id = auth.uid()`.
- **Public Share Access**: No anonymous `SELECT` policy is granted on `meetings` or `transcript_segments`. Instead, the Express backend verifies `SHA-256(token) == meetings.share_token_hash AND share_enabled = true AND (share_expires_at IS NULL OR share_expires_at > NOW())` using the server-side Supabase client and projects only public-safe fields.

---

## 5. Semantic Search RPC (`match_meeting_chunks`)

```sql
CREATE OR REPLACE FUNCTION public.match_meeting_chunks(
  query_embedding vector(768),
  match_user_id UUID,
  match_count INTEGER DEFAULT 8,
  similarity_threshold REAL DEFAULT 0.45
)
RETURNS TABLE (
  id UUID,
  meeting_id UUID,
  meeting_title TEXT,
  meeting_started_at TIMESTAMPTZ,
  start_ms INTEGER,
  end_ms INTEGER,
  content TEXT,
  similarity REAL
)
LANGUAGE SQL STABLE AS $$
  SELECT
    e.id,
    e.meeting_id,
    m.title AS meeting_title,
    m.started_at AS meeting_started_at,
    e.start_ms,
    e.end_ms,
    e.content,
    (1 - (e.embedding <=> query_embedding))::REAL AS similarity
  FROM public.meeting_embeddings e
  JOIN public.meetings m ON m.id = e.meeting_id
  WHERE e.user_id = match_user_id
    AND (1 - (e.embedding <=> query_embedding)) >= similarity_threshold
  ORDER BY e.embedding <=> query_embedding
  LIMIT match_count;
$$;
```
