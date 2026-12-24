import {
  CapacitorSQLite,
  SQLiteConnection,
  type SQLiteDBConnection,
  type capSQLiteSet,
} from '@capacitor-community/sqlite';
import { emptySnapshot, stores, type Snapshot, type Store } from '../domain/model';
import type { MoneyRepository, PersistenceSession } from './persistence';
const tableSQL = (store: Store) =>
  `CREATE TABLE IF NOT EXISTS "${store}" (id TEXT PRIMARY KEY NOT NULL, data TEXT NOT NULL CHECK(json_valid(data)));`;
export const nativeMigrations = [
  { toVersion: 1, statements: stores.filter((k) => k !== 'receipts').map(tableSQL) },
  {
    toVersion: 2,
    statements: [
      tableSQL('receipts'),
      "CREATE UNIQUE INDEX IF NOT EXISTS transaction_operation ON transactions(json_extract(data, '$.operationId'));",
      "CREATE UNIQUE INDEX IF NOT EXISTS period_start ON periods(json_extract(data, '$.start'));",
      "CREATE UNIQUE INDEX IF NOT EXISTS cap_pair ON categoryCaps(json_extract(data, '$.periodId'),json_extract(data, '$.categoryId'));",
      "CREATE UNIQUE INDEX IF NOT EXISTS recurring_pair ON obligations(json_extract(data, '$.templateId'),json_extract(data, '$.periodId')) WHERE json_extract(data, '$.templateId') IS NOT NULL;",
    ],
  },
];
/** One SQLite transaction is the sole native ledger authority. No IndexedDB mirror. */
export class NativeMoneyDB implements MoneyRepository {
  private connection?: SQLiteDBConnection;
  private opening?: Promise<void>;
  private queue: Promise<unknown> = Promise.resolve();
  private sqlite = new SQLiteConnection(CapacitorSQLite);
  open() {
    if (!this.opening)
      this.opening = this.initialize().catch((error) => {
        this.opening = undefined;
        throw error;
      });
    return this.opening;
  }
  private async initialize() {
    await this.sqlite.addUpgradeStatement('tien_cua_toi', nativeMigrations);
    const consistent = await this.sqlite.checkConnectionsConsistency();
    if (consistent.result && (await this.sqlite.isConnection('tien_cua_toi', false)).result)
      this.connection = await this.sqlite.retrieveConnection('tien_cua_toi', false);
    else
      this.connection = await this.sqlite.createConnection(
        'tien_cua_toi',
        false,
        'no-encryption',
        2,
        false,
      );
    await this.connection.open();
    for (const statement of ['PRAGMA foreign_keys=ON;', 'PRAGMA synchronous=FULL;'])
      await this.connection.execute(statement, false);
  }
  async close() {
    return this.serial(async () => {
      if (this.connection) {
        await this.connection.close();
        await this.sqlite.closeConnection('tien_cua_toi', false);
        this.connection = undefined;
        this.opening = undefined;
      }
    });
  }
  private serial<T>(action: () => Promise<T>) {
    const result = this.queue.then(action, action);
    this.queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }
  private async writeBatches(writes: capSQLiteSet[]) {
    for (let offset = 0; offset < writes.length; offset += 200)
      await this.connection!.executeSet(writes.slice(offset, offset + 200), false);
  }
  private async read(): Promise<Snapshot> {
    const s = emptySnapshot(),
      pageSize = 500;
    // Bound each Android bridge response; the enclosing SQLite transaction keeps
    // every page in one consistent snapshot while keyset paging avoids rescans.
    for (const store of stores) {
      let after: string | undefined;
      for (;;) {
        const page = await this.connection!.query(
          `SELECT id,data FROM "${store}"${after === undefined ? '' : ' WHERE id>?'} ORDER BY id LIMIT ${pageSize};`,
          after === undefined ? [] : [after],
        );
        const rows = page.values ?? [];
        for (const row of rows) {
          if (typeof row.id !== 'string' || typeof row.data !== 'string')
            throw new Error('Invalid database row');
          (s[store] as unknown[]).push(JSON.parse(row.data));
        }
        if (rows.length < pageSize) break;
        const next = rows.at(-1)!.id as string;
        if (after !== undefined && next === after) throw new Error('Invalid database page order');
        after = next;
      }
    }
    s.periods.sort((a, b) => a.start.localeCompare(b.start));
    return s;
  }
  snapshot() {
    return this.serial(async () => {
      await this.open();
      await this.connection!.beginTransaction();
      try {
        const s = await this.read();
        await this.connection!.commitTransaction();
        return s;
      } catch (error) {
        await this.connection!.rollbackTransaction();
        throw error;
      }
    });
  }
  atomic<T>(action: (session: PersistenceSession) => Promise<T>) {
    return this.serial(async () => {
      await this.open();
      const conn = this.connection!;
      await conn.beginTransaction();
      try {
        const writes: capSQLiteSet[] = [];
        let changed = false;
        const session: PersistenceSession = {
          snapshot: async () => {
            if (writes.length) await this.writeBatches(writes.splice(0));
            return this.read();
          },
          table: (store) => ({
            bulkDelete: async (ids) => {
              if (ids.length) changed = true;
              for (const id of ids)
                writes.push({ statement: `DELETE FROM "${store}" WHERE id=?`, values: [id] });
            },
            bulkPut: async (rows) => {
              if (rows.length) changed = true;
              for (const row of rows)
                writes.push({
                  statement: `INSERT INTO "${store}" (id,data) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data`,
                  values: [store === 'settings' ? row.key : row.id, JSON.stringify(row)],
                });
            },
            clear: async () => {
              changed = true;
              writes.push({ statement: `DELETE FROM "${store}"`, values: [] });
            },
          }),
        };
        const result = await action(session);
        if (writes.length) await this.writeBatches(writes);
        await conn.commitTransaction();
        if (changed && typeof window !== 'undefined')
          window.dispatchEvent(new Event('money-native-change'));
        return result;
      } catch (error) {
        try {
          await conn.rollbackTransaction();
        } catch {
          throw new Error(
            'Không thể hoàn tác SQLite; đóng rồi mở lại ứng dụng để kiểm tra dữ liệu.',
          );
        }
        throw error;
      }
    });
  }
}
