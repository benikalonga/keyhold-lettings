import { describe, expect, it } from 'vitest';
import { allocateOldestFirst, checkIncrease, dueDate, lateFee, settleDeposit, startTenancySchema } from './lettings';

describe('residential lettings', () => {
  it('clamps due dates to the month', () => {
    expect(dueDate('2026-02', 31)).toBe('2026-02-28');
    expect(dueDate('2026-03', 1)).toBe('2026-03-01');
  });

  it('allocates payments to the oldest rent first', () => {
    const r = allocateOldestFirst([{ id: 'b', due: '2026-02-01', outstanding: 800 }, { id: 'a', due: '2026-01-01', outstanding: 500 }], 1_000);
    expect(r.applied).toEqual([{ id: 'a', amount: 500 }, { id: 'b', amount: 500 }]);
    expect(r.credit).toBe(0);
    expect(allocateOldestFirst([], 300).credit).toBe(300);
  });

  it('charges a capped late fee after the grace period', () => {
    expect(lateFee(80_000, 5)).toBe(0);
    expect(lateFee(80_000, 6)).toBe(4_000);
    expect(lateFee(500_000, 30)).toBe(5_000);
  });

  it('limits rent increases', () => {
    expect(checkIncrease(100_000, 104_000, '2025-01-01', '2026-01-01')).toBeNull();
    expect(checkIncrease(100_000, 104_000, '2025-06-01', '2026-01-01')).toMatch(/12 months/);
    expect(checkIncrease(100_000, 106_000, '2025-01-01', '2026-01-01')).toMatch(/capped/);
  });

  it('settles deposits with refunds or shortfalls', () => {
    expect(settleDeposit(200_000, [30_000, 20_000])).toEqual({ deductions: 50_000, refund: 150_000, shortfall: 0 });
    expect(settleDeposit(100_000, [150_000])).toEqual({ deductions: 150_000, refund: 0, shortfall: 50_000 });
  });

  it('caps deposits at two months', () => {
    const base = { id: crypto.randomUUID(), unit: 'U_1', tenantCode: 'T_1', startDate: '2026-01-01', months: 12, rent: 100_000, dueDay: 1 };
    expect(startTenancySchema.safeParse({ ...base, deposit: 200_000 }).success).toBe(true);
    expect(startTenancySchema.safeParse({ ...base, deposit: 200_001 }).success).toBe(false);
  });
});
