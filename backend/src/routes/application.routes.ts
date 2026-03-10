import { Router, Request, Response, NextFunction } from 'express';
import { submitApplication, getApplication } from '../services/application.service';

const router = Router();

router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await submitApplication(req.body);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
  try {
    const result = await getApplication(req.params.id);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
