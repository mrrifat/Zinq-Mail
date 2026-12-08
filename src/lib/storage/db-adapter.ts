import { DatabaseSync } from "node:sqlite";

export interface RunResult {
  changes: number;
  lastInsertRowid: number | bigint;
}

export interface DbAdapter {
  readonly driver: "sqlite" | "postgres";
  queryAll<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T[];
  queryOne<T = Record<string, unknown>>(
    sql: string,
    ...params: unknown[]
  ): T | undefined;
  execute(sql: string, ...params: unknown[]): RunResult;
  queryAllAsync<T = Record<string, unknown>>(
    sql: string,
    ...params: unknown[]
  ): Promise<T[]>;
  queryOneAsync<T = Record<string, unknown>>(
    sql: string,
    ...params: unknown[]
  ): Promise<T | undefined>;
  executeAsync(sql: string, ...params: unknown[]): Promise<RunResult>;
  execRaw(sql: string): void;
  transaction<T>(fn: () => T): T;
}

export class SqliteAdapter implements DbAdapter {
  readonly driver = "sqlite" as const;

  constructor(private readonly db: DatabaseSync) {}

  queryAll<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T[] {
    return this.db.prepare(sql).all(...params) as T[];
  }

  queryOne<T = Record<string, unknown>>(
    sql: string,
    ...params: unknown[]
  ): T | undefined {
    return this.db.prepare(sql).get(...params) as T | undefined;
  }

  execute(sql: string, ...params: unknown[]): RunResult {
    return this.db.prepare(sql).run(...params);
  }

  async queryAllAsync<T = Record<string, unknown>>(
    sql: string,
    ...params: unknown[]
  ): Promise<T[]> {
    return this.queryAll<T>(sql, ...params);
  }

  async queryOneAsync<T = Record<string, unknown>>(
    sql: string,
    ...params: unknown[]
  ): Promise<T | undefined> {
    return this.queryOne<T>(sql, ...params);
  }

  async executeAsync(sql: string, ...params: unknown[]): Promise<RunResult> {
    return this.execute(sql, ...params);
  }

  execRaw(sql: string): void {
    this.db.exec(sql);
  }

  transaction<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      this.db.exec("COMMIT");
      return result;
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }
}
