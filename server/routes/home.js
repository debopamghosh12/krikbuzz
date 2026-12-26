// GET /api/home
import { Router } from 'express';

export function createHomeRoutes(getHome) {
  const router = Router();
  router.get('/', async (req, res) => {
    res.json(await getHome());
  });
  return router;
}
