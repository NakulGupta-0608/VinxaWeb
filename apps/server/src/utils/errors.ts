import type { ErrorCode } from '@meetscribe/shared';

export interface ErrorDetail {
  path: Array<string | number>;
  message: string;
}

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: ErrorCode;
  public readonly details?: ErrorDetail[];

  constructor(options: {
    statusCode: number;
    code: ErrorCode;
    message: string;
    details?: ErrorDetail[];
  }) {
    super(options.message);
    this.name = 'AppError';
    this.statusCode = options.statusCode;
    this.code = options.code;
    this.details = options.details;
  }
}
