# MeetScribe AI — API & WebSocket Contracts

All REST endpoints are prefixed with `/api/v1`. Request and response payloads are validated at runtime using shared Zod schemas from `packages/shared`.

## 1. Authentication & Error Envelope

- **Authenticated Routes**: Require `Authorization: Bearer <supabase_access_token>` (validated against Supabase Auth JWKS / JWT secret).
- **Public Share Route**: `GET /api/v1/public/meetings/:token` requires no auth header and accepts a 43-character URL-safe share token.
- **Standard Error Envelope**:
  ```json
  {
    "error": {
      "code": "VALIDATION_ERROR",
      "message": "Invalid language code provided.",
      "details": [{ "path": ["languageCode"], "message": "Expected string" }],
      "requestId": "req_8f9a2c1d"
    }
  }
  ```

---

## 2. REST API Endpoints

### 2.1 System Health

| Method | Path             | Auth   | Description                                                       |
| :----- | :--------------- | :----- | :---------------------------------------------------------------- |
| `GET`  | `/api/v1/health` | Public | Returns `{ status: "ok", timestamp, providers: { stt, ai, db } }` |

### 2.2 Meetings & Lifecycle

| Method   | Path                                            | Auth | Description                                                                                                               |
| :------- | :---------------------------------------------- | :--- | :------------------------------------------------------------------------------------------------------------------------ |
| `GET`    | `/api/v1/meetings`                              | User | List user's meetings (paginated, optional `?seriesId=` & `?q=`)                                                           |
| `POST`   | `/api/v1/meetings`                              | User | Create meeting session (`recording`) before WS stream starts                                                              |
| `GET`    | `/api/v1/meetings/:id`                          | User | Full meeting detail: metadata, participants, segments, summary, decisions + evidence, action items, highlights, questions |
| `PATCH`  | `/api/v1/meetings/:id`                          | User | Update meeting title or series assignment                                                                                 |
| `DELETE` | `/api/v1/meetings/:id`                          | User | Delete meeting and cascading artifacts                                                                                    |
| `POST`   | `/api/v1/meetings/:id/stop`                     | User | Finalize recording, trigger Gemini structured summary/decisions/promises + pgvector indexing                              |
| `POST`   | `/api/v1/meetings/:id/summary/regenerate`       | User | Re-run AI analysis if initial call failed or prompt settings changed                                                      |
| `PATCH`  | `/api/v1/meetings/:id/participants/:speakerKey` | User | Rename diarized speaker (e.g. `speaker_0` -> `"Priya Nair"`)                                                              |

**`POST /api/v1/meetings` Request:**

```json
{
  "title": "Q4 Architecture Sync",
  "seriesId": "6f3e42a1-9f22-4c8d-9b11-1234567890ab",
  "languageCode": "multi",
  "captureMode": "mic_and_tab"
}
```

**`POST /api/v1/meetings/:id/stop` Response (`200 OK`):**

```json
{
  "meetingId": "c1a2b3d4-...",
  "status": "completed",
  "durationSeconds": 1842,
  "summary": {
    "overview": "...",
    "keyTopics": ["Streaming latency", "Database RLS"]
  },
  "decisionsCount": 3,
  "actionItemsCount": 5,
  "promisesCount": 2
}
```

### 2.3 Shareable Read-Only Notes

| Method   | Path                             | Auth   | Description                                                                                           |
| :------- | :------------------------------- | :----- | :---------------------------------------------------------------------------------------------------- |
| `POST`   | `/api/v1/meetings/:id/share`     | User   | Generate/rotate 256-bit share token; returns raw `shareUrl` once                                      |
| `DELETE` | `/api/v1/meetings/:id/share`     | User   | Revoke share link (`share_enabled = false`, clears hash)                                              |
| `GET`    | `/api/v1/public/meetings/:token` | Public | Read-only DTO: title, timestamps, summary, decisions + evidence, action items, highlights, transcript |

### 2.4 Highlights, Action Items & Decisions

| Method   | Path                                           | Auth | Description                                                                |
| :------- | :--------------------------------------------- | :--- | :------------------------------------------------------------------------- |
| `POST`   | `/api/v1/meetings/:id/highlights`              | User | Create timestamped highlight bookmark                                      |
| `DELETE` | `/api/v1/meetings/:id/highlights/:highlightId` | User | Remove highlight                                                           |
| `PATCH`  | `/api/v1/action-items/:id`                     | User | Update status (`open`/`in_progress`/`done`/`cancelled`), assignee, dueDate |
| `POST`   | `/api/v1/action-items/:id/export`              | User | Export action item to configured Jira or Azure DevOps integration          |

### 2.5 Promise Tracker & Smart Meeting Handover

| Method  | Path                                | Auth | Description                                                                           |
| :------ | :---------------------------------- | :--- | :------------------------------------------------------------------------------------ |
| `GET`   | `/api/v1/promises`                  | User | List promises (`?status=open\|overdue\|fulfilled\|cancelled`)                         |
| `PATCH` | `/api/v1/promises/:id`              | User | Mark fulfilled/cancelled or edit due date                                             |
| `GET`   | `/api/v1/meetings/handover-context` | User | Returns unresolved promises, open action items, and deferred questions (`?seriesId=`) |

### 2.6 Smart Meeting Memory (RAG)

| Method | Path                   | Auth | Description                                       |
| :----- | :--------------------- | :--- | :------------------------------------------------ |
| `POST` | `/api/v1/memory/query` | User | Semantic RAG query across user's indexed meetings |

**`POST /api/v1/memory/query` Request & Response:**

```json
// Request
{
  "question": "What did we decide about Deepgram vs AssemblyAI?",
  "topK": 6
}

// Response
{
  "answer": "In the Architecture Review on Dec 2, the team selected Deepgram Nova-3 as primary...",
  "citations": [
    {
      "meetingId": "c1a2b3d4-...",
      "meetingTitle": "Architecture Review",
      "startedAt": "2026-12-02T10:00:00Z",
      "startMs": 412000,
      "quote": "Let's standardize on Deepgram Nova-3 with an AssemblyAI adapter..."
    }
  ]
}
```

### 2.7 Webhook Integrations (Jira & Azure DevOps)

| Method   | Path                            | Auth | Description                                                          |
| :------- | :------------------------------ | :--- | :------------------------------------------------------------------- |
| `GET`    | `/api/v1/integrations`          | User | List integrations (credentials masked; never returned in plaintext)  |
| `POST`   | `/api/v1/integrations`          | User | Create Jira or Azure DevOps integration (validates URL against SSRF) |
| `POST`   | `/api/v1/integrations/:id/test` | User | Send authenticated test handshake to target Jira/ADO project         |
| `DELETE` | `/api/v1/integrations/:id`      | User | Remove integration and credentials                                   |

---

## 3. WebSocket Protocol (`/ws/transcribe`)

### 3.1 Connection & Authentication

- URL: `wss://<host>/ws/transcribe?meetingId=<uuid>`
- Auth: Sent via `Sec-WebSocket-Protocol` bearer subprotocol or initial `session.start` auth frame (avoiding long-lived JWTs in URL query strings where server logs capture URLs).
- Audio Binary Frames: Raw `ArrayBuffer` containing 16-bit little-endian signed PCM (`linear16`) at `16000 Hz`:
  - `channels = 1` (mic-only): `[s0, s1, s2, ...]`
  - `channels = 2` (mic + tab): interleaved `[mic_0, tab_0, mic_1, tab_1, ...]`

### 3.2 Client -> Server Control Messages (JSON Text Frames)

```typescript
type WsClientControl =
  | {
      type: 'session.start';
      accessToken: string;
      meetingId: string;
      sampleRate: 16000;
      channels: 1 | 2;
      languageCode: string; // 'multi' | 'en-US' | ...
    }
  | { type: 'session.pause' }
  | { type: 'session.resume' }
  | { type: 'highlight.create'; timestampMs: number; label?: string; note?: string }
  | { type: 'session.stop' };
```

### 3.3 Server -> Client Event Messages (JSON Text Frames)

```typescript
type WsServerEvent =
  | { type: 'session.ready'; meetingId: string; sttProvider: string }
  | {
      type: 'transcript.interim';
      channelIndex: number;
      speakerKey: string;
      text: string;
      startMs: number;
      endMs: number;
    }
  | {
      type: 'transcript.final';
      segmentId: string;
      sequenceNum: number;
      channelIndex: number;
      speakerKey: string;
      displayName: string;
      sourceChannel: 'mic' | 'tab';
      text: string;
      startMs: number;
      endMs: number;
      confidence: number;
      detectedLanguage?: string;
    }
  | {
      type: 'health.update';
      totalSpeakingMs: number;
      balanceScore: number; // 0..100
      speakers: Array<{
        speakerKey: string;
        displayName: string;
        speakingMs: number;
        sharePercent: number;
      }>;
      unansweredQuestionsCount: number;
    }
  | {
      type: 'question.detected';
      questionId: string;
      segmentId: string;
      askedBy: string;
      text: string;
      status: 'unanswered' | 'answered';
    }
  | { type: 'highlight.saved'; highlightId: string; timestampMs: number; label: string }
  | { type: 'session.stopped'; meetingId: string }
  | { type: 'error'; code: string; message: string; recoverable: boolean };
```
