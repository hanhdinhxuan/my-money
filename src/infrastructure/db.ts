import type { PersistenceSession } from './persistence';
import Dexie, { type Table } from 'dexie';
import { emptySnapshot, stores, type Snapshot, type Store } from '../domain/model';
export const schema = {
  wallets: 'id,archivedAt',
  categories: 'id,type',
  transactions:
    'id,&operationId,date,walletId,toWalletId,categoryId,refundOf,obligationId,reserveId,type',
  periods: 'id,&start',
  categoryCaps: 'id,&[periodId+categoryId]',
  obligations: 'id,periodId,&[templateId+periodId]',
  reserves: 'id,periodId',
  templates: 'id',
  wishlist: 'id',
  settings: 'key',
  receipts: 'id',
};
export class MoneyDB extends Dexie {
  constructor(name = 'tien-cua-toi') {
    super(name);
    this.version(1).stores({ ...schema, receipts: null });
    this.version(2).stores(schema);
    this.on('blocked', () => {
      if (typeof window !== 'undefined') window.dispatchEvent(new Event('money-blocked'));
    });
    this.on('versionchange', () => {
      this.close();
      if (typeof window !== 'undefined') window.dispatchEvent(new Event('money-versionchange'));
    });
  }
  tableFor<K extends Store>(store: K) {
    return this.table(store) as Table<Snapshot[K][number], string>;
  }
  atomic<T>(action: (session: PersistenceSession) => Promise<T>) {
    return this.transaction('rw', this.tables, () =>
      action({ snapshot: () => this.snapshot(), table: (k) => this.table(k) }),
    );
  }
  async snapshot(): Promise<Snapshot> {
    return this.transaction('r', this.tables, async () => {
      const s = emptySnapshot();
      await Promise.all(
        stores.map(async (k) => {
          (s[k] as unknown[]) = await this.tableFor(k).toArray();
        }),
      );
      s.periods.sort((a, b) => a.start.localeCompare(b.start));
      return s;
    });
  }
}
export const db = new MoneyDB();
