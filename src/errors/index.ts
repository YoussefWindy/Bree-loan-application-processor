export class AppError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode: number, code: string) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
  }
}

export class InvalidStateTransitionError extends AppError {
  currentState: string;
  targetState: string;

  constructor(currentState: string, targetState: string) {
    super(
      `Invalid state transition from '${currentState}' to '${targetState}'`,
      409,
      'INVALID_STATE_TRANSITION'
    );
    this.currentState = currentState;
    this.targetState = targetState;
  }
}

export class DuplicateApplicationError extends AppError {
  existingApplicationId: string;

  constructor(existingApplicationId: string) {
    super(
      'A duplicate application already exists',
      409,
      'DUPLICATE_APPLICATION'
    );
    this.existingApplicationId = existingApplicationId;
  }
}

export class WebhookReplayError extends AppError {
  transactionId: string;

  constructor(transactionId: string) {
    super(
      `Webhook event with transaction_id '${transactionId}' has already been processed`,
      200,
      'WEBHOOK_REPLAY'
    );
    this.transactionId = transactionId;
  }
}

export class ValidationError extends AppError {
  fields: Record<string, string>;

  constructor(fields: Record<string, string>) {
    const message = Object.entries(fields)
      .map(([field, error]) => `${field}: ${error}`)
      .join('; ');
    super(`Validation failed: ${message}`, 400, 'VALIDATION_ERROR');
    this.fields = fields;
  }
}

export class NotFoundError extends AppError {
  constructor(resource: string, id: string) {
    super(`${resource} '${id}' not found`, 404, 'NOT_FOUND');
  }
}
