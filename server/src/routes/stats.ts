import { Router } from 'express';
import { z } from 'zod';
import { dashboard } from '../services/statsService';
import { fmtDate } from '../utils/datetime';

const router = Router();

router.get('/dashboard', (req, res) => {
  const year = z.coerce
    .number()
    .int()
    .min(2000)
    .max(2100)
    .default(Number(fmtDate().slice(0, 4)))
    .parse(req.query.year ?? undefined);
  res.json(dashboard(year));
});

export default router;
