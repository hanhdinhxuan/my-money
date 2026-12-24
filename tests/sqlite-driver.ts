// Native bridge test double backed by real node:sqlite SQL. Not Android evidence.
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
export const CapacitorSQLite = {};
export class Connection {
  database = new DatabaseSync(':memory:');
  async open() {}
  async close() {
    this.database.close();
  }
  async query(sql: string, values: SQLInputValue[] = []) {
    return { values: this.database.prepare(sql).all(...values) };
  }
  async execute(sql: string) {
    this.database.exec(sql);
  }
  async executeSet(set: { statement: string; values: SQLInputValue[] }[]) {
    for (const row of set) this.database.prepare(row.statement).run(...row.values);
    return { changes: { changes: set.length } };
  }
  async beginTransaction() {
    this.database.exec('BEGIN IMMEDIATE');
  }
  async commitTransaction() {
    this.database.exec('COMMIT');
  }
  async rollbackTransaction() {
    this.database.exec('ROLLBACK');
  }
}
export class SQLiteConnection {
  connection = new Connection();
  async addUpgradeStatement(
    _name: string,
    upgrades: { toVersion: number; statements: string[] }[],
  ) {
    this.connection.database.exec('BEGIN');
    try {
      for (const step of upgrades) {
        for (const sql of step.statements) this.connection.database.exec(sql);
        this.connection.database.exec('PRAGMA user_version=' + step.toVersion);
      }
      this.connection.database.exec('COMMIT');
    } catch (e) {
      this.connection.database.exec('ROLLBACK');
      throw e;
    }
  }
  async checkConnectionsConsistency() {
    return { result: false };
  }
  async isConnection() {
    return { result: false };
  }
  async createConnection() {
    return this.connection;
  }
  async closeConnection() {
    this.connection = new Connection();
  }
}
