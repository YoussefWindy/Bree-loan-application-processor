import { Router, Request, Response, NextFunction } from 'express';
import { basicAuth } from '../middleware/basic-auth';
import {
  listApplications,
  getApplication,
  reviewApplication,
  reprocessApplication,
  getAuditLog,
  getGlobalAuditLog,
} from '../services/application.service';
import { checkTimeouts } from '../services/disbursement.service';

const router = Router();

// All admin routes require basic auth
router.use(basicAuth);

router.get('/applications', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const status = req.query.status as string | undefined;
    const result = await listApplications(status ? { status } : undefined);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get('/applications/:id', async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
  try {
    const app = await getApplication(req.params.id);
    const audit = await getAuditLog(req.params.id);
    res.json({ ...app, audit_log: audit });
  } catch (err) {
    next(err);
  }
});

router.post('/applications/:id/review', async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
  try {
    const { decision, note, approved_loan_amount } = req.body;
    const result = await reviewApplication(
      req.params.id,
      decision,
      (req as any).adminUser || 'admin',
      note,
      approved_loan_amount
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/applications/:id/reprocess', async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
  try {
    const result = await reprocessApplication(req.params.id);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get('/audit-log', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const applicationId = req.query.application_id as string | undefined;
    const result = applicationId
      ? await getAuditLog(applicationId)
      : await getGlobalAuditLog();
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get('/check-timeouts', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const timedOut = await checkTimeouts();
    res.json({ timed_out_applications: timedOut, count: timedOut.length });
  } catch (err) {
    next(err);
  }
});

export default router;
