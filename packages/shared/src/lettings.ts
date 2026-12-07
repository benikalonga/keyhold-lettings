import { z } from 'zod';
import { applyBps } from './money';
import { codeSchema, idSchema, isoDateSchema } from './sync';

export const DEPOSIT_CAP_MONTHS = 2;
export const LATE_GRACE_DAYS = 5;
export const LATE_FEE_BPS = 500;
export const LATE_FEE_MAX = 5_000;
export const INCREASE_CAP_BPS = 500;

export const depositCap = (rent: number) => rent * DEPOSIT_CAP_MONTHS;

/** Due date of a month's rent, clamping the due day to the month length (31 -> Feb 28). */
export function dueDate(month: string, dueDay: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(Math.min(dueDay, last)).padStart(2, '0')}`;
}

export const monthsBetween = (from: string, to: string) => {
  const [fy, fm] = from.split('-').map(Number) as [number, number];
  const [ty, tm] = to.split('-').map(Number) as [number, number];
  return (ty - fy) * 12 + (tm - fm);
};

export interface Charge { id: string; due: string; outstanding: number }

/** Allocate a payment to the oldest outstanding charges first. Returns amounts per charge and any credit left. */
export function allocateOldestFirst(charges: Charge[], amount: number): { applied: Array<{ id: string; amount: number }>; credit: number } {
  let left = amount;
  const applied: Array<{ id: string; amount: number }> = [];
  for (const c of [...charges].sort((a, b) => a.due.localeCompare(b.due))) {
    if (left <= 0) break;
    const take = Math.min(left, c.outstanding);
    if (take > 0) applied.push({ id: c.id, amount: take });
    left -= take;
  }
  return { applied, credit: left };
}

/** One-off late fee once rent is more than the grace days late: a % of the overdue rent, capped. */
export function lateFee(overdue: number, daysLate: number): number {
  if (overdue <= 0 || daysLate <= LATE_GRACE_DAYS) return 0;
  return Math.min(LATE_FEE_MAX, applyBps(overdue, LATE_FEE_BPS));
}

/** Rent can rise once every 12 months, by at most the cap. */
export function checkIncrease(oldRent: number, newRent: number, lastChange: string, effective: string): string | null {
  if (newRent <= oldRent) return 'New rent must be higher than the current rent';
  if (monthsBetween(lastChange.slice(0, 7), effective.slice(0, 7)) < 12) return 'Rent can only rise once every 12 months';
  if (newRent > oldRent + applyBps(oldRent, INCREASE_CAP_BPS)) return `Increase is capped at ${INCREASE_CAP_BPS / 100} %`;
  return null;
}

export const DEDUCTION_KINDS = ['CLEANING', 'DAMAGE', 'RENT_ARREARS', 'KEYS', 'UTILITIES'] as const;
export interface DepositSettlement { deductions: number; refund: number; shortfall: number }

export function settleDeposit(deposit: number, deductions: number[]): DepositSettlement {
  const total = deductions.reduce((s, d) => s + d, 0);
  return { deductions: total, refund: Math.max(0, deposit - total), shortfall: Math.max(0, total - deposit) };
}

export const REPAIR_PRIORITIES = { EMERGENCY: 1, URGENT: 3, ROUTINE: 14 } as const;
export type RepairPriority = keyof typeof REPAIR_PRIORITIES;

export const startTenancySchema = z.object({ id: idSchema, unit: codeSchema, tenantCode: codeSchema, startDate: isoDateSchema, months: z.number().int().min(1).max(60), rent: z.number().int().positive(), deposit: z.number().int().min(0), dueDay: z.number().int().min(1).max(31) }).refine((t) => t.deposit <= depositCap(t.rent), { message: `Deposit is capped at ${DEPOSIT_CAP_MONTHS} months of rent`, path: ['deposit'] });
export const rentRunSchema = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) });
export const receiveSchema = z.object({ id: idSchema, tenancyId: idSchema, amount: z.number().int().positive(), receivedOn: isoDateSchema });
export const increaseSchema = z.object({ tenancyId: idSchema, newRent: z.number().int().positive(), effective: isoDateSchema });
export const repairSchema = z.object({ id: idSchema, unit: codeSchema, category: z.enum(['PLUMBING', 'ELECTRICAL', 'HEATING', 'STRUCTURE', 'APPLIANCE', 'OTHER']), priority: z.enum(['EMERGENCY', 'URGENT', 'ROUTINE']), summary: z.string().min(3).max(160) });
export const completeRepairSchema = z.object({ repairId: idSchema, contractor: codeSchema, cost: z.number().int().min(0), tenantCaused: z.boolean() });
export const moveOutSchema = z.object({ tenancyId: idSchema, endDate: isoDateSchema, deductions: z.array(z.object({ kind: z.enum(DEDUCTION_KINDS), amount: z.number().int().positive() })).max(10) });
