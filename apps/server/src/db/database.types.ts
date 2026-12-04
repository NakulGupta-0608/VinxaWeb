export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type MeetingSeriesRow = {
  id: string;
  user_id: string;
  name: string;
  description: string | null;
  created_at: string;
  updated_at: string;
};

export type MeetingRow = {
  id: string;
  user_id: string;
  series_id: string | null;
  title: string;
  status: 'recording' | 'processing' | 'completed' | 'failed';
  language_code: string;
  stt_provider: 'deepgram' | 'assemblyai';
  ai_provider: string | null;
  capture_mode: 'mic_only' | 'mic_and_tab';
  meeting_url: string | null;
  meeting_provider: 'google_meet' | 'zoom' | 'microsoft_teams' | 'webex' | 'custom';
  started_at: string;
  ended_at: string | null;
  duration_seconds: number | null;
  share_enabled: boolean;
  share_token_hash: string | null;
  share_expires_at: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
};

export type ParticipantRow = {
  id: string;
  meeting_id: string;
  speaker_key: string;
  display_name: string;
  source_channel: 'mic' | 'tab';
  speaking_ms: number;
  word_count: number;
  created_at: string;
};

export type SegmentRow = {
  id: string;
  meeting_id: string;
  participant_id: string | null;
  speaker_key: string;
  source_channel: 'mic' | 'tab';
  sequence_num: number;
  text: string;
  start_ms: number;
  end_ms: number;
  confidence: number | null;
  detected_language: string | null;
  created_at: string;
};

export type SummaryRow = {
  id: string;
  meeting_id: string;
  overview: string;
  key_topics: string[];
  health_snapshot: Record<string, unknown>;
  handover_summary: string | null;
  model_name: string;
  created_at: string;
  updated_at: string;
};

export type DecisionEvidenceRow = {
  id: string;
  decision_id: string;
  transcript_segment_id: string;
  quote_text: string;
  start_ms: number;
  end_ms: number;
};

export type DecisionRow = {
  id: string;
  meeting_id: string;
  title: string;
  description: string;
  rationale: string | null;
  status: 'confirmed' | 'tentative' | 'revisited';
  created_at: string;
};

export type ActionItemRow = {
  id: string;
  meeting_id: string;
  source_segment_id: string | null;
  assignee_name: string | null;
  description: string;
  due_date: string | null;
  priority: 'low' | 'medium' | 'high';
  status: 'open' | 'in_progress' | 'done' | 'cancelled';
  external_provider: 'jira' | 'azure_devops' | null;
  external_issue_key: string | null;
  external_issue_url: string | null;
  created_at: string;
  updated_at: string;
};

export type HighlightRow = {
  id: string;
  meeting_id: string;
  transcript_segment_id: string | null;
  label: string;
  note: string | null;
  timestamp_ms: number;
  created_at: string;
};

export type QuestionRow = {
  id: string;
  meeting_id: string;
  transcript_segment_id: string | null;
  answered_segment_id: string | null;
  asked_by: string;
  question_text: string;
  status: 'unanswered' | 'answered' | 'deferred';
  created_at: string;
};

export type PromiseRow = {
  id: string;
  user_id: string;
  origin_meeting_id: string;
  fulfilled_meeting_id: string | null;
  source_segment_id: string | null;
  promisor: string;
  promisee: string | null;
  commitment_text: string;
  due_date: string | null;
  status: 'open' | 'fulfilled' | 'overdue' | 'cancelled';
  created_at: string;
  updated_at: string;
};

export type MeetingEmbeddingRow = {
  id: string;
  user_id: string;
  meeting_id: string;
  chunk_index: number;
  start_ms: number;
  end_ms: number;
  speaker_summary: string | null;
  content: string;
  embedding: string;
  created_at: string;
};

export type MatchMeetingChunkRow = {
  id: string;
  meeting_id: string;
  meeting_title: string;
  meeting_started_at: string;
  start_ms: number;
  end_ms: number;
  content: string;
  similarity: number;
};

export type WebhookIntegrationRow = {
  id: string;
  user_id: string;
  provider: 'jira' | 'azure_devops';
  name: string;
  endpoint_url: string;
  project_key: string;
  encrypted_credentials: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type WebhookDeliveryRow = {
  id: string;
  integration_id: string;
  meeting_id: string;
  action_item_id: string | null;
  event_type: string;
  payload: Json;
  response_status: number | null;
  response_body: string | null;
  attempt_count: number;
  status: 'pending' | 'succeeded' | 'failed';
  next_retry_at: string | null;
  created_at: string;
};

export type Database = {
  public: {
    Tables: {
      meeting_series: {
        Row: MeetingSeriesRow;
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          description?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          name?: string;
          description?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      meetings: {
        Row: MeetingRow;
        Insert: {
          id?: string;
          user_id: string;
          series_id?: string | null;
          title: string;
          status?: 'recording' | 'processing' | 'completed' | 'failed';
          language_code?: string;
          stt_provider?: 'deepgram' | 'assemblyai';
          ai_provider?: string | null;
          capture_mode?: 'mic_only' | 'mic_and_tab';
          meeting_url?: string | null;
          meeting_provider?: 'google_meet' | 'zoom' | 'microsoft_teams' | 'webex' | 'custom';
          started_at?: string;
          ended_at?: string | null;
          duration_seconds?: number | null;
          share_enabled?: boolean;
          share_token_hash?: string | null;
          share_expires_at?: string | null;
          error_message?: string | null;
        };
        Update: {
          series_id?: string | null;
          title?: string;
          status?: 'recording' | 'processing' | 'completed' | 'failed';
          ai_provider?: string | null;
          meeting_url?: string | null;
          meeting_provider?: 'google_meet' | 'zoom' | 'microsoft_teams' | 'webex' | 'custom';
          ended_at?: string | null;
          duration_seconds?: number | null;
          share_enabled?: boolean;
          share_token_hash?: string | null;
          share_expires_at?: string | null;
          error_message?: string | null;
        };
        Relationships: [];
      };
      meeting_participants: {
        Row: ParticipantRow;
        Insert: {
          id?: string;
          meeting_id: string;
          speaker_key: string;
          display_name: string;
          source_channel: 'mic' | 'tab';
          speaking_ms?: number;
          word_count?: number;
        };
        Update: {
          display_name?: string;
          speaking_ms?: number;
          word_count?: number;
        };
        Relationships: [];
      };
      transcript_segments: {
        Row: SegmentRow;
        Insert: {
          id?: string;
          meeting_id: string;
          participant_id?: string | null;
          speaker_key: string;
          source_channel: 'mic' | 'tab';
          sequence_num: number;
          text: string;
          start_ms: number;
          end_ms: number;
          confidence?: number | null;
          detected_language?: string | null;
        };
        Update: {
          text?: string;
        };
        Relationships: [];
      };
      meeting_summaries: {
        Row: SummaryRow;
        Insert: {
          id?: string;
          meeting_id: string;
          overview: string;
          key_topics?: string[];
          health_snapshot?: Record<string, unknown>;
          handover_summary?: string | null;
          model_name: string;
        };
        Update: {
          overview?: string;
          key_topics?: string[];
          health_snapshot?: Record<string, unknown>;
          handover_summary?: string | null;
          model_name?: string;
        };
        Relationships: [];
      };
      decisions: {
        Row: DecisionRow;
        Insert: {
          id?: string;
          meeting_id: string;
          title: string;
          description: string;
          rationale?: string | null;
          status?: 'confirmed' | 'tentative' | 'revisited';
        };
        Update: {
          title?: string;
          description?: string;
          rationale?: string | null;
          status?: 'confirmed' | 'tentative' | 'revisited';
        };
        Relationships: [];
      };
      decision_evidence: {
        Row: DecisionEvidenceRow;
        Insert: {
          id?: string;
          decision_id: string;
          transcript_segment_id: string;
          quote_text: string;
          start_ms: number;
          end_ms: number;
        };
        Update: {
          quote_text?: string;
        };
        Relationships: [];
      };
      action_items: {
        Row: ActionItemRow;
        Insert: {
          id?: string;
          meeting_id: string;
          source_segment_id?: string | null;
          assignee_name?: string | null;
          description: string;
          due_date?: string | null;
          priority?: 'low' | 'medium' | 'high';
          status?: 'open' | 'in_progress' | 'done' | 'cancelled';
        };
        Update: {
          assignee_name?: string | null;
          description?: string;
          due_date?: string | null;
          priority?: 'low' | 'medium' | 'high';
          status?: 'open' | 'in_progress' | 'done' | 'cancelled';
          external_provider?: 'jira' | 'azure_devops' | null;
          external_issue_key?: string | null;
          external_issue_url?: string | null;
        };
        Relationships: [];
      };
      highlights: {
        Row: HighlightRow;
        Insert: {
          id?: string;
          meeting_id: string;
          transcript_segment_id?: string | null;
          label?: string;
          note?: string | null;
          timestamp_ms: number;
        };
        Update: {
          label?: string;
          note?: string | null;
        };
        Relationships: [];
      };
      meeting_questions: {
        Row: QuestionRow;
        Insert: {
          id?: string;
          meeting_id: string;
          transcript_segment_id?: string | null;
          answered_segment_id?: string | null;
          asked_by: string;
          question_text: string;
          status?: 'unanswered' | 'answered' | 'deferred';
        };
        Update: {
          answered_segment_id?: string | null;
          status?: 'unanswered' | 'answered' | 'deferred';
        };
        Relationships: [];
      };
      promises: {
        Row: PromiseRow;
        Insert: {
          id?: string;
          user_id: string;
          origin_meeting_id: string;
          fulfilled_meeting_id?: string | null;
          source_segment_id?: string | null;
          promisor: string;
          promisee?: string | null;
          commitment_text: string;
          due_date?: string | null;
          status?: 'open' | 'fulfilled' | 'overdue' | 'cancelled';
        };
        Update: {
          fulfilled_meeting_id?: string | null;
          due_date?: string | null;
          status?: 'open' | 'fulfilled' | 'overdue' | 'cancelled';
        };
        Relationships: [];
      };
      meeting_embeddings: {
        Row: MeetingEmbeddingRow;
        Insert: {
          id?: string;
          user_id: string;
          meeting_id: string;
          chunk_index: number;
          start_ms: number;
          end_ms: number;
          speaker_summary?: string | null;
          content: string;
          embedding: string;
        };
        Update: {
          content?: string;
          embedding?: string;
        };
        Relationships: [];
      };
      webhook_integrations: {
        Row: WebhookIntegrationRow;
        Insert: {
          id?: string;
          user_id: string;
          provider: 'jira' | 'azure_devops';
          name: string;
          endpoint_url: string;
          project_key: string;
          encrypted_credentials: string;
          is_active?: boolean;
        };
        Update: {
          name?: string;
          endpoint_url?: string;
          project_key?: string;
          encrypted_credentials?: string;
          is_active?: boolean;
        };
        Relationships: [];
      };
      webhook_deliveries: {
        Row: WebhookDeliveryRow;
        Insert: {
          id?: string;
          integration_id: string;
          meeting_id: string;
          action_item_id?: string | null;
          event_type: string;
          payload: Json;
          response_status?: number | null;
          response_body?: string | null;
          attempt_count?: number;
          status?: 'pending' | 'succeeded' | 'failed';
          next_retry_at?: string | null;
        };
        Update: {
          response_status?: number | null;
          response_body?: string | null;
          attempt_count?: number;
          status?: 'pending' | 'succeeded' | 'failed';
          next_retry_at?: string | null;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      match_meeting_chunks: {
        Args: {
          query_embedding: string;
          match_user_id: string;
          match_count?: number;
          similarity_threshold?: number;
        };
        Returns: MatchMeetingChunkRow[];
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
