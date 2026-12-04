-- ==============================================================================
-- MeetScribe AI — Initial Database Schema (PostgreSQL + pgvector + RLS)
-- Aligned with DATABASE_SCHEMA.md
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "vector";

-- ------------------------------------------------------------------------------
-- Utility: automatic updated_at timestamp trigger
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ------------------------------------------------------------------------------
-- 1. meeting_series & meetings
-- ------------------------------------------------------------------------------
CREATE TABLE public.meeting_series (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_meeting_series_updated_at
  BEFORE UPDATE ON public.meeting_series
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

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

CREATE TRIGGER trg_meetings_updated_at
  BEFORE UPDATE ON public.meetings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX idx_meetings_user_started ON public.meetings(user_id, started_at DESC);
CREATE INDEX idx_meetings_series ON public.meetings(series_id) WHERE series_id IS NOT NULL;
CREATE INDEX idx_meetings_share_hash ON public.meetings(share_token_hash) WHERE share_enabled = TRUE;

-- ------------------------------------------------------------------------------
-- 2. meeting_participants & transcript_segments
-- ------------------------------------------------------------------------------
CREATE TABLE public.meeting_participants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id UUID NOT NULL REFERENCES public.meetings(id) ON DELETE CASCADE,
  speaker_key TEXT NOT NULL,
  display_name TEXT NOT NULL,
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

-- ------------------------------------------------------------------------------
-- 3. meeting_summaries, decisions, decision_evidence & action_items
-- ------------------------------------------------------------------------------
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

CREATE TRIGGER trg_meeting_summaries_updated_at
  BEFORE UPDATE ON public.meeting_summaries
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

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

CREATE TRIGGER trg_action_items_updated_at
  BEFORE UPDATE ON public.action_items
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX idx_action_items_meeting ON public.action_items(meeting_id);

-- ------------------------------------------------------------------------------
-- 4. Advanced features: promises, highlights, meeting_questions, meeting_embeddings
-- ------------------------------------------------------------------------------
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

CREATE TRIGGER trg_promises_updated_at
  BEFORE UPDATE ON public.promises
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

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

-- ------------------------------------------------------------------------------
-- 5. Webhooks: webhook_integrations & webhook_deliveries
-- ------------------------------------------------------------------------------
CREATE TABLE public.webhook_integrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('jira', 'azure_devops')),
  name TEXT NOT NULL,
  endpoint_url TEXT NOT NULL,
  project_key TEXT NOT NULL,
  encrypted_credentials TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_webhook_integrations_updated_at
  BEFORE UPDATE ON public.webhook_integrations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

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

-- ------------------------------------------------------------------------------
-- 6. Row-Level Security (RLS) Policies
-- ------------------------------------------------------------------------------
ALTER TABLE public.meeting_series ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meetings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meeting_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transcript_segments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meeting_summaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.decision_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.action_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promises ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.highlights ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meeting_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meeting_embeddings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_integrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_deliveries ENABLE ROW LEVEL SECURITY;

-- Direct user_id tables
CREATE POLICY "meeting_series_owner_all" ON public.meeting_series
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "meetings_owner_all" ON public.meetings
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "promises_owner_all" ON public.promises
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "meeting_embeddings_owner_all" ON public.meeting_embeddings
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "webhook_integrations_owner_all" ON public.webhook_integrations
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Meeting-child tables
CREATE POLICY "meeting_participants_owner_all" ON public.meeting_participants
  FOR ALL
  USING (EXISTS (SELECT 1 FROM public.meetings m WHERE m.id = meeting_id AND m.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.meetings m WHERE m.id = meeting_id AND m.user_id = auth.uid()));

CREATE POLICY "transcript_segments_owner_all" ON public.transcript_segments
  FOR ALL
  USING (EXISTS (SELECT 1 FROM public.meetings m WHERE m.id = meeting_id AND m.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.meetings m WHERE m.id = meeting_id AND m.user_id = auth.uid()));

CREATE POLICY "meeting_summaries_owner_all" ON public.meeting_summaries
  FOR ALL
  USING (EXISTS (SELECT 1 FROM public.meetings m WHERE m.id = meeting_id AND m.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.meetings m WHERE m.id = meeting_id AND m.user_id = auth.uid()));

CREATE POLICY "decisions_owner_all" ON public.decisions
  FOR ALL
  USING (EXISTS (SELECT 1 FROM public.meetings m WHERE m.id = meeting_id AND m.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.meetings m WHERE m.id = meeting_id AND m.user_id = auth.uid()));

CREATE POLICY "action_items_owner_all" ON public.action_items
  FOR ALL
  USING (EXISTS (SELECT 1 FROM public.meetings m WHERE m.id = meeting_id AND m.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.meetings m WHERE m.id = meeting_id AND m.user_id = auth.uid()));

CREATE POLICY "highlights_owner_all" ON public.highlights
  FOR ALL
  USING (EXISTS (SELECT 1 FROM public.meetings m WHERE m.id = meeting_id AND m.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.meetings m WHERE m.id = meeting_id AND m.user_id = auth.uid()));

CREATE POLICY "meeting_questions_owner_all" ON public.meeting_questions
  FOR ALL
  USING (EXISTS (SELECT 1 FROM public.meetings m WHERE m.id = meeting_id AND m.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.meetings m WHERE m.id = meeting_id AND m.user_id = auth.uid()));

-- Nested child tables
CREATE POLICY "decision_evidence_owner_all" ON public.decision_evidence
  FOR ALL
  USING (
    EXISTS (
      SELECT 1
      FROM public.decisions d
      JOIN public.meetings m ON m.id = d.meeting_id
      WHERE d.id = decision_id AND m.user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.decisions d
      JOIN public.meetings m ON m.id = d.meeting_id
      WHERE d.id = decision_id AND m.user_id = auth.uid()
    )
  );

CREATE POLICY "webhook_deliveries_owner_all" ON public.webhook_deliveries
  FOR ALL
  USING (
    EXISTS (
      SELECT 1
      FROM public.webhook_integrations wi
      WHERE wi.id = integration_id AND wi.user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.webhook_integrations wi
      WHERE wi.id = integration_id AND wi.user_id = auth.uid()
    )
  );

-- ------------------------------------------------------------------------------
-- 7. Semantic Search RPC (pgvector)
-- ------------------------------------------------------------------------------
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

-- ------------------------------------------------------------------------------
-- 8. Role Grants (RLS enforces per-user isolation for authenticated)
-- ------------------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.match_meeting_chunks(vector(768), UUID, INTEGER, REAL) TO authenticated, service_role;
