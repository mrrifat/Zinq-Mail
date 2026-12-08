import {
  MessageChannel,
  Worker,
  receiveMessageOnPort,
  type MessagePort,
} from "node:worker_threads";
import type { DatabaseSync } from "node:sqlite";
import { Pool, types, type Pool as PgPool } from "pg";
import type { DbAdapter, RunResult } from "./db-adapter";

/**
 * Translates SQLite-flavored SQL used in Zinq Mail into PostgreSQL-compatible SQL.
 * Handles ?, datetime('now'), datetime(col, '+N hours'), INSERT OR IGNORE,
 * PRAGMA table_info, and BEGIN IMMEDIATE without touching string literals.
 */
export function translateSqlForPostgres(sql: string): string {
  const trimmed = sql.trim();

  // PRAGMA table_info(table) -> information_schema query
  const pragmaTableMatch = trimmed.match(
    /^PRAGMA\s+table_info\(\s*([a-zA-Z0-9_]+)\s*\)\s*;?$/i
  );
  if (pragmaTableMatch) {
    const tableName = pragmaTableMatch[1].toLowerCase();
    return `SELECT column_name AS name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = '${tableName}'`;
  }

  // Other SQLite PRAGMAs (journal_mode, busy_timeout, foreign_keys) are no-ops in Postgres
  if (/^PRAGMA\s+/i.test(trimmed)) {
    return "SELECT 1";
  }

  if (/^BEGIN\s+IMMEDIATE\s*;?$/i.test(trimmed)) {
    return "BEGIN";
  }

  // Transform SQL outside single-quoted string literals
  let out = "";
  let paramIndex = 0;
  let i = 0;

  while (i < sql.length) {
    const ch = sql[i];

    // Preserve single-quoted string literals verbatim
    if (ch === "'") {
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === "'" && sql[j + 1] === "'") {
          j += 2;
          continue;
        }
        if (sql[j] === "'") {
          j++;
          break;
        }
        j++;
      }
      out += sql.slice(i, j);
      i = j;
      continue;
    }

    // Replace ? placeholders with $1, $2, ...
    if (ch === "?") {
      paramIndex++;
      out += `$${paramIndex}`;
      i++;
      continue;
    }

    out += ch;
    i++;
  }

  // datetime('now') -> UTC timestamp string matching SQLite's YYYY-MM-DD HH:MM:SS
  out = out.replace(
    /datetime\(\s*'now'\s*\)/gi,
    "to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')"
  );

  // datetime(col, '+24 hours') -> ((col)::timestamp + INTERVAL '24 hours')
  out = out.replace(
    /datetime\(\s*([a-zA-Z0-9_.]+)\s*,\s*'([+-]?\d+\s+(?:second|seconds|minute|minutes|hour|hours|day|days))'\s*\)/gi,
    "to_char(($1::timestamp + INTERVAL '$2'), 'YYYY-MM-DD HH24:MI:SS')"
  );

  // DDL: SQLite INTEGER is 64-bit; Postgres INTEGER is 32-bit. Use BIGINT/BIGSERIAL.
  if (/^\s*(CREATE\s+TABLE|ALTER\s+TABLE)/i.test(out) || /CREATE\s+TABLE/i.test(out)) {
    out = out.replace(/\bINTEGER\s+PRIMARY\s+KEY\s+AUTOINCREMENT\b/gi, "BIGSERIAL PRIMARY KEY");
    out = out.replace(/\bINTEGER\b/g, "BIGINT");
  }

  // INSERT OR IGNORE INTO ... -> INSERT INTO ... ON CONFLICT DO NOTHING
  if (/INSERT\s+OR\s+IGNORE\s+INTO\s+/i.test(out)) {
    out = out.replace(/INSERT\s+OR\s+IGNORE\s+INTO\s+/gi, "INSERT INTO ");
    if (!/ON\s+CONFLICT/i.test(out)) {
      out = out.replace(/;?\s*$/, " ON CONFLICT DO NOTHING");
    }
  }

  return out;
}

// Postgres cancels a statement after this long; the caller gives up a little
// later in case the connection itself is stuck.
const STATEMENT_TIMEOUT_MS = Number(process.env.ZINQ_PG_STATEMENT_TIMEOUT_MS || 30000);
const WAIT_TIMEOUT_MS = STATEMENT_TIMEOUT_MS + 15000;

const PG_WORKER_SCRIPT = `
const { parentPort, workerData } = require("worker_threads");
const { Pool, types } = require("pg");
// Return BIGINT/COUNT(*) as JS numbers (matches SQLite behaviour; values stay below 2^53).
types.setTypeParser(20, (v) => (v === null ? null : Number(v)));

const pool = new Pool({
  connectionString: workerData.connectionString,
  max: Number(process.env.ZINQ_PG_POOL_MAX || 10),
  // A stuck query must fail, not freeze the whole process (callers block on it).
  statement_timeout: workerData.statementTimeoutMs,
  connectionTimeoutMillis: 10000,
});
// An idle client losing its connection must not crash the worker.
pool.on("error", (err) => console.error("[Zinq PG] idle client error:", err && err.message));

const signal = new Int32Array(workerData.signalBuffer);
const port = workerData.port;
let txClient = null;

function finish(id, payload) {
  payload.id = id;
  port.postMessage(payload);
  Atomics.store(signal, 0, 1);
  Atomics.notify(signal, 0, 1);
}

parentPort.on("message", async (msg) => {
  const id = msg && msg.id;
  try {
    const { op, sql, params } = msg;
    if (op === "close") {
      if (txClient) {
        try { txClient.release(); } catch {}
        txClient = null;
      }
      await pool.end();
      finish(id, { ok: true, data: null });
      return;
    }

    const upper = sql.trim().toUpperCase();
    if (upper === "BEGIN" || upper === "BEGIN TRANSACTION") {
      if (!txClient) {
        txClient = await pool.connect();
      }
      await txClient.query("BEGIN");
      finish(id, { ok: true, data: { rows: [], rowCount: 0 } });
      return;
    }
    if (upper === "COMMIT" || upper === "ROLLBACK") {
      if (txClient) {
        try {
          await txClient.query(upper);
        } finally {
          txClient.release();
          txClient = null;
        }
      }
      finish(id, { ok: true, data: { rows: [], rowCount: 0 } });
      return;
    }

    const runner = txClient || pool;
    const res = await runner.query(sql, params || []);
    finish(id, {
      ok: true,
      data: {
        rows: res.rows || [],
        rowCount: typeof res.rowCount === "number" ? res.rowCount : 0,
      },
    });
  } catch (err) {
    finish(id, {
      ok: false,
      error: err && err.message ? err.message : String(err),
      code: err && err.code ? err.code : undefined,
    });
  }
});
`;

interface WorkerResponse {
  id?: number;
  ok: boolean;
  data?: {
    rows: Record<string, unknown>[];
    rowCount: number;
  };
  error?: string;
  code?: string;
}

class PostgresStatement {
  constructor(
    private readonly db: PostgresSyncDb,
    private readonly sql: string
  ) {}

  get(...params: unknown[]): Record<string, unknown> | undefined {
    const res = this.db._query(this.sql, params);
    return res.rows[0];
  }

  all(...params: unknown[]): Record<string, unknown>[] {
    const res = this.db._query(this.sql, params);
    return res.rows;
  }

  run(...params: unknown[]): RunResult {
    const res = this.db._query(this.sql, params);
    return {
      changes: res.rowCount,
      lastInsertRowid: 0,
    };
  }
}

export class PostgresSyncDb {
  private readonly worker: Worker;
  private readonly signalBuffer: SharedArrayBuffer;
  private readonly signal: Int32Array;
  private readonly port1: MessagePort;
  private readonly connectionString: string;
  private asyncPool: PgPool | null = null;
  private nextId = 1;
  private workerDead = false;

  constructor(connectionString: string) {
    this.connectionString = connectionString;
    this.signalBuffer = new SharedArrayBuffer(4);
    this.signal = new Int32Array(this.signalBuffer);
    const { port1, port2 } = new MessageChannel();
    this.port1 = port1;

    this.worker = new Worker(PG_WORKER_SCRIPT, {
      eval: true,
      workerData: {
        connectionString,
        signalBuffer: this.signalBuffer,
        port: port2,
        statementTimeoutMs: STATEMENT_TIMEOUT_MS,
      },
      transferList: [port2],
    });
    this.worker.unref();
    // Without the worker every query would wait forever. Exit so Docker's
    // restart policy brings the process back instead of leaving it hung.
    this.worker.on("error", (err) => {
      console.error("[Zinq PG] worker crashed:", err);
    });
    this.worker.on("exit", (code) => {
      if (this.workerDead) return;
      this.workerDead = true;
      console.error(`[Zinq PG] worker exited (code ${code}); restarting process`);
      process.exit(1);
    });
  }

  /**
   * Sends one request to the worker and blocks until its reply (matched by
   * id, so a late reply to a timed-out request can't be mistaken for this
   * one) or until the deadline passes.
   */
  private request(op: "query", sql: string, params: unknown[]): WorkerResponse {
    if (this.workerDead) {
      throw new Error("PostgreSQL worker is not running");
    }
    const id = this.nextId++;
    const deadline = Date.now() + WAIT_TIMEOUT_MS;
    Atomics.store(this.signal, 0, 0);
    this.worker.postMessage({ op, sql, params, id });

    for (;;) {
      Atomics.wait(this.signal, 0, 0, 50);
      Atomics.store(this.signal, 0, 0);
      let received = receiveMessageOnPort(this.port1);
      while (received) {
        const msg = received.message as WorkerResponse;
        if (msg.id === id) return msg;
        received = receiveMessageOnPort(this.port1); // stale reply; drop it
      }
      if (Date.now() > deadline) {
        const err = new Error(
          `PostgreSQL query timed out after ${WAIT_TIMEOUT_MS / 1000}s`
        ) as Error & { code?: string };
        err.code = "ZINQ_PG_TIMEOUT";
        throw err;
      }
    }
  }

  _query(
    sql: string,
    params: unknown[] = []
  ): { rows: Record<string, unknown>[]; rowCount: number } {
    const translated = translateSqlForPostgres(sql);
    const msg = this.request("query", translated, params);
    if (!msg.ok) {
      const err = new Error(msg.error || "PostgreSQL query failed") as Error & {
        code?: string;
      };
      err.code = msg.code;
      throw err;
    }
    return msg.data || { rows: [], rowCount: 0 };
  }

  async _queryAsync(
    sql: string,
    params: unknown[] = []
  ): Promise<{ rows: Record<string, unknown>[]; rowCount: number }> {
    if (!this.asyncPool) {
      types.setTypeParser(20, (v) => (v === null ? null : Number(v)));
      this.asyncPool = new Pool({
        connectionString: this.connectionString,
        max: Number(process.env.ZINQ_PG_POOL_MAX || 10),
        statement_timeout: STATEMENT_TIMEOUT_MS,
        connectionTimeoutMillis: 10000,
        idleTimeoutMillis: 30000,
      });
      this.asyncPool.on("error", (err) => {
        console.error("[Zinq PG] async pool idle client error:", err?.message);
      });
    }
    const translated = translateSqlForPostgres(sql);
    const res = await this.asyncPool.query(translated, params);
    return {
      rows: (res.rows || []) as Record<string, unknown>[],
      rowCount: typeof res.rowCount === "number" ? res.rowCount : 0,
    };
  }

  prepare(sql: string): PostgresStatement {
    return new PostgresStatement(this, sql);
  }

  exec(sql: string): void {
    const translated = translateSqlForPostgres(sql);
    const msg = this.request("query", translated, []);
    if (!msg.ok) {
      throw new Error(msg.error || "PostgreSQL exec failed");
    }
  }

  close(): void {
    this.workerDead = true; // closing on purpose: don't treat exit as a crash
    Atomics.store(this.signal, 0, 0);
    this.worker.postMessage({ op: "close", id: 0 });
    Atomics.wait(this.signal, 0, 0, 2000);
    this.port1.close();
    void this.worker.terminate();
    if (this.asyncPool) {
      void this.asyncPool.end();
      this.asyncPool = null;
    }
  }
}

export class PostgresAdapter implements DbAdapter {
  readonly driver = "postgres" as const;

  constructor(private readonly db: PostgresSyncDb) {}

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
    const res = await this.db._queryAsync(sql, params);
    return res.rows as T[];
  }

  async queryOneAsync<T = Record<string, unknown>>(
    sql: string,
    ...params: unknown[]
  ): Promise<T | undefined> {
    const res = await this.db._queryAsync(sql, params);
    return res.rows[0] as T | undefined;
  }

  async executeAsync(sql: string, ...params: unknown[]): Promise<RunResult> {
    const res = await this.db._queryAsync(sql, params);
    return { changes: res.rowCount, lastInsertRowid: 0 };
  }

  execRaw(sql: string): void {
    this.db.exec(sql);
  }

  transaction<T>(fn: () => T): T {
    this.db.exec("BEGIN");
    try {
      const result = fn();
      this.db.exec("COMMIT");
      return result;
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  asDatabaseSync(): DatabaseSync {
    return this.db as unknown as DatabaseSync;
  }
}
