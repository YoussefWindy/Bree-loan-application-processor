import { Router, Request, Response, NextFunction } from 'express';
import { processWebhook } from '../services/disbursement.service';
import { ValidationError } from '../errors';

const router = Router();

router.post('/disbursement', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { application_id, transaction_id, status, timestamp } = req.body;

    if (!application_id || !transaction_id || !status || !timestamp) {
      throw new ValidationError({
        body: 'Missing required fields: application_id, transaction_id, status, timestamp',
      });
    }

    if (!['success', 'failure'].includes(status)) {
      throw new ValidationError({
        status: 'must be "success" or "failure"',
      });
    }

    const result = await processWebhook({ application_id, transaction_id, status, timestamp });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
