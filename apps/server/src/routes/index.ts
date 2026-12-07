import { Router } from 'express';
import { pool } from '../db/pool';
import { ah, ctxOf } from '../http/context';

export const domainRouter = Router();

/** Occupancy, rent roll and arrears per portfolio. */
domainRouter.get(
  '/reports/rent-roll',
  ah(async (_req, res) => {
    const ctx = ctxOf(res);
    if (!ctx.scopes.length) return res.json({ rows: [] });
    const rows = await pool.query(
      `SELECT u.portfolio, COUNT(DISTINCT u.code) AS units, COUNT(DISTINCT t.unit) AS let,
              CAST(COALESCE(SUM(DISTINCT t.rent), 0) AS SIGNED) AS rent_roll,
              CAST((SELECT COALESCE(SUM(c.amount - c.paid), 0) FROM charges c JOIN tenancies x ON x.id = c.tenancy_id WHERE x.portfolio = u.portfolio AND c.due < CURRENT_DATE) AS SIGNED) AS arrears
       FROM units u LEFT JOIN tenancies t ON t.unit = u.code AND t.status = 'ACTIVE'
       WHERE u.portfolio IN (?) GROUP BY u.portfolio`,
      [ctx.scopes],
    );
    res.json({ rows: rows.map((r: Record<string, unknown>) => ({ portfolio: r.portfolio, units: Number(r.units), let: Number(r.let), rentRoll: Number(r.rent_roll), arrears: Number(r.arrears) })) });
  }),
);
