import { type Snapshot, type Store } from '../domain/model';
export interface PersistenceSession {
  snapshot(): Promise<Snapshot>;
  table(store: Store): {
    bulkDelete(ids: string[]): Promise<unknown>;
    bulkPut(rows: Record<string, unknown>[]): Promise<unknown>;
    clear(): Promise<unknown>;
  };
}
export interface MoneyRepository {
  open(): Promise<unknown>;
  snapshot(): Promise<Snapshot>;
  atomic<T>(action: (session: PersistenceSession) => Promise<T>): Promise<T>;
}
