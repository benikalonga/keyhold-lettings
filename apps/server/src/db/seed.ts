import { emit } from '../sync/engine';
import { pool, withTx } from './pool';

/** Eight units in portfolio PF_01, identified by unit codes only (no addresses). */
const UNITS = Array.from({ length: 8 }, (_, i) => ({ code: `U_${101 + i}`, bedrooms: (i % 3) + 1, rent: 60_000 + (i % 3) * 25_000 }));

async function main(): Promise<void> {
  await withTx(async (conn) => {
    for (const u of UNITS) {
      await conn.query("INSERT IGNORE INTO units (code, portfolio, bedrooms, asking_rent) VALUES (?, 'PF_01', ?, ?)", [u.code, u.bedrooms, u.rent]);
      await emit(conn, [{ entity: 'unit', id: u.code, scope: 'PF_01', data: { id: u.code, bedrooms: u.bedrooms, askingRent: u.rent } }]);
    }
  });
  console.log('Seed complete.');
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
