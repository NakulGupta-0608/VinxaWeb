import type {
  CreateHighlightRequest,
  CreateMeetingRequest,
  CreateMeetingSeriesRequest,
  HighlightDto,
  ListMeetingSeriesResponse,
  ListMeetingsQuery,
  ListMeetingsResponse,
  MeetingDetailDto,
  MeetingDto,
  MeetingParticipantDto,
  MeetingQuestionDto,
  MeetingSeriesDto,
  UpdateMeetingRequest,
  UpdateQuestionStatusRequest,
} from '@meetscribe/shared';
import { env } from '../config/env.js';
import type { HighlightsRepository } from '../db/highlightsRepository.js';
import type { MeetingsRepository } from '../db/meetingsRepository.js';
import type { TranscriptRepository } from '../db/transcriptRepository.js';
import { AppError } from '../utils/errors.js';

export class MeetingsService {
  constructor(
    private readonly repository: MeetingsRepository,
    private readonly transcriptRepository?: TranscriptRepository,
    private readonly highlightsRepository?: HighlightsRepository,
  ) {}

  public async listSeries(userId: string, accessToken: string): Promise<ListMeetingSeriesResponse> {
    const series = await this.repository.listSeries(userId, accessToken);
    return { series };
  }

  public async createSeries(
    userId: string,
    accessToken: string,
    input: CreateMeetingSeriesRequest,
  ): Promise<MeetingSeriesDto> {
    return this.repository.createSeries(userId, accessToken, input);
  }

  public async listMeetings(
    userId: string,
    accessToken: string,
    query: ListMeetingsQuery,
  ): Promise<ListMeetingsResponse> {
    return this.repository.listMeetings(userId, accessToken, query);
  }

  public async createMeeting(
    userId: string,
    accessToken: string,
    input: CreateMeetingRequest,
  ): Promise<MeetingDto> {
    if (input.seriesId) {
      const series = await this.repository.findSeriesById(userId, accessToken, input.seriesId);
      if (!series) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Referenced meeting series was not found.',
        });
      }
    }

    return this.repository.createMeeting(userId, accessToken, input, env.STT_PROVIDER);
  }

  public async getMeetingDetail(
    userId: string,
    accessToken: string,
    meetingId: string,
  ): Promise<MeetingDetailDto> {
    const detail = await this.repository.getMeetingDetail(userId, accessToken, meetingId);
    if (!detail) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Meeting not found.',
      });
    }
    return detail;
  }

  public async updateMeeting(
    userId: string,
    accessToken: string,
    meetingId: string,
    input: UpdateMeetingRequest,
  ): Promise<MeetingDto> {
    if (input.seriesId) {
      const series = await this.repository.findSeriesById(userId, accessToken, input.seriesId);
      if (!series) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Referenced meeting series was not found.',
        });
      }
    }

    const updated = await this.repository.updateMeeting(userId, accessToken, meetingId, input);
    if (!updated) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Meeting not found.',
      });
    }
    return updated;
  }

  public async deleteMeeting(
    userId: string,
    accessToken: string,
    meetingId: string,
  ): Promise<void> {
    const deleted = await this.repository.deleteMeeting(userId, accessToken, meetingId);
    if (!deleted) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Meeting not found.',
      });
    }
  }

  public async renameParticipant(
    userId: string,
    accessToken: string,
    meetingId: string,
    speakerKey: string,
    displayName: string,
  ): Promise<MeetingParticipantDto> {
    if (!this.transcriptRepository) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Transcript repository is unavailable.',
      });
    }

    const updated = await this.transcriptRepository.renameParticipant(
      userId,
      accessToken,
      meetingId,
      speakerKey,
      displayName,
    );
    if (!updated) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Meeting or participant not found.',
      });
    }
    return updated;
  }

  public async createHighlight(
    userId: string,
    accessToken: string,
    meetingId: string,
    input: CreateHighlightRequest,
  ): Promise<HighlightDto> {
    if (!this.highlightsRepository) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Highlights repository is unavailable.',
      });
    }

    const created = await this.highlightsRepository.createHighlight(
      userId,
      accessToken,
      meetingId,
      input,
    );
    if (!created) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Meeting not found.',
      });
    }
    return created;
  }

  public async deleteHighlight(
    userId: string,
    accessToken: string,
    meetingId: string,
    highlightId: string,
  ): Promise<void> {
    if (!this.highlightsRepository) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Highlights repository is unavailable.',
      });
    }

    const deleted = await this.highlightsRepository.deleteHighlight(
      userId,
      accessToken,
      meetingId,
      highlightId,
    );
    if (!deleted) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Meeting or highlight not found.',
      });
    }
  }

  public async updateQuestionStatus(
    userId: string,
    accessToken: string,
    meetingId: string,
    questionId: string,
    patch: UpdateQuestionStatusRequest,
  ): Promise<MeetingQuestionDto> {
    if (!this.highlightsRepository) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Highlights repository is unavailable.',
      });
    }

    const updated = await this.highlightsRepository.updateQuestionStatus(
      userId,
      accessToken,
      meetingId,
      questionId,
      patch,
    );
    if (!updated) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Meeting or question not found.',
      });
    }
    return updated;
  }
}
