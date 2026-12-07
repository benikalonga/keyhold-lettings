import type { Table } from 'dexie';
import type { DepositSettlement, RepairPriority } from '@keyhold/shared';
import { BASE_STORES, BaseDb, type Pending } from './base';

export interface Unit { id: string; bedrooms: number; askingRent: number }
export interface ChargeRow { id: string; kind: 'RENT' | 'LATE_FEE' | 'REPAIR'; period: string; due: string; amount: number; paid: number }
export interface Tenancy extends Pending {
  id: string; unit: string; tenantCode: string; startDate: string; endDate: string; rent: number; rentChangedOn: string; deposit: number; dueDay: number; credit: number;
  status: 'ACTIVE' | 'ENDED'; charges: ChargeRow[]; settlement?: DepositSettlement & { items: Array<{ kind: string; amount: number }> };
}
export interface Repair extends Pending { id: string; unit: string; category: string; priority: RepairPriority; summary: string; targetDate: string; status: 'OPEN' | 'DONE'; contractor: string | null; cost: number | null; tenantCaused: boolean }

class KeyholdDb extends BaseDb {
  declare units: Table<Unit, string>;
  declare tenancies: Table<Tenancy, string>;
  declare repairs: Table<Repair, string>;

  constructor() {
    super('keyhold');
    this.version(1).stores({ ...BASE_STORES, units: 'id', tenancies: 'id, unit, status', repairs: 'id, unit, status' });
  }
}

export const db = new KeyholdDb();

export const ENTITY_TABLES: Record<string, string> = { unit: 'units', tenancy: 'tenancies', repair: 'repairs' };

export const arrearsOf = (t: Tenancy, today: string) => t.charges.filter((c) => c.due < today).reduce((s, c) => s + c.amount - c.paid, 0);
