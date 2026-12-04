-- ==============================================================================
-- MeetScribe AI — Phase 8: External Meeting Link & Companion Platform Metadata
-- ==============================================================================

ALTER TABLE public.meetings
  ADD COLUMN IF NOT EXISTS meeting_url TEXT,
  ADD COLUMN IF NOT EXISTS meeting_provider TEXT NOT NULL DEFAULT 'custom';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'meetings_meeting_provider_check'
  ) THEN
    ALTER TABLE public.meetings
      ADD CONSTRAINT meetings_meeting_provider_check
      CHECK (meeting_provider IN ('google_meet', 'zoom', 'microsoft_teams', 'webex', 'custom'));
  END IF;
END
$$;
