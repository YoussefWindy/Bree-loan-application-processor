import { Request, Response, NextFunction } from 'express';
import { AppError, WebhookReplayError } from '../errors';

export function errorHandler(err: Error, _req: Request, res: Response, _next: NextFunction): void {
  // Webhook replay is a special case — return 200 (idempotent)
  if (err instanceof WebhookReplayError) {
    res.status(200).json({
      status: 'already_processed',
      message: err.message,
      transaction_id: err.transactionId,
    });
    return;
  }

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err as any).fields && { fields: (err as any).fields },
        ...(err as any).currentState && {
          current_state: (err as any).currentState,
          target_state: (err as any).targetState,
        },
        ...(err as any).existingApplicationId && {
          existing_application_id: (err as any).existingApplicationId,
        },
      },
    });
    return;
  }

  console.error('Unhandled error:', err);
  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred',
    },
  });
}
