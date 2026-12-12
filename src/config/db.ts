import mysql from "mysql2/promise";
import { env } from "./env";
import { logger } from "./logger";

const isDbConfigured = Boolean(env.DB_HOST && env.DB_USER && env.DB_NAME);
let useMock = !isDbConfigured;

const mockQuery = async (sql: string) => {
  const normalized = sql.trim().toUpperCase();
  if (normalized.startsWith("SELECT")) {
    if (
      !normalized.includes("GROUP BY") &&
      (normalized.includes("COUNT(*)") || normalized.includes("COALESCE(SUM("))
    ) {
      const aliasMatch = sql.match(/\bAS\s+([a-zA-Z_][a-zA-Z0-9_]*)/i);
      const alias = aliasMatch ? aliasMatch[1] : "total";
      return [[{ [alias]: 0 }], []];
    }
    return [[], []];
  }
  return [{ insertId: 1, affectedRows: normalized.startsWith("INSERT") ? 1 : 0 }, []];
};

const mockPool = {
  query: mockQuery,
  execute: mockQuery,
  getConnection: async () => ({
    query: mockQuery,
    execute: mockQuery,
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
  }),
  end: async () => {},
} as unknown as mysql.Pool;

const realPool = isDbConfigured
  ? mysql.createPool({
      host: env.DB_HOST,
      port: env.DB_PORT,
      user: env.DB_USER,
      password: env.DB_PASSWORD,
      database: env.DB_NAME,
      connectionLimit: env.DB_POOL_LIMIT,
      waitForConnections: true,
      connectTimeout: 2000,
      timezone: "Z",
    })
  : null;

export const pool: mysql.Pool = {
  query: (...args: Parameters<mysql.Pool["query"]>) =>
    (useMock || !realPool ? mockPool : realPool).query(...args),
  execute: (...args: Parameters<mysql.Pool["execute"]>) =>
    (useMock || !realPool ? mockPool : realPool).execute(...args),
  getConnection: () =>
    (useMock || !realPool ? mockPool : realPool).getConnection(),
  end: () => (realPool ? realPool.end() : Promise.resolve()),
} as unknown as mysql.Pool;

export async function withTransaction<T>(
  fn: (conn: mysql.PoolConnection) => Promise<T>
): Promise<T> {
  const conn = await pool.getConnection();
  await conn.beginTransaction();
  try {
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    try {
      await conn.rollback();
    } catch (rollbackErr) {
      logger.error({ err: rollbackErr }, "Transaction rollback failed");
    }
    throw err;
  } finally {
    conn.release();
  }
}

export async function pingDb(): Promise<void> {
  if (!realPool || useMock) {
    logger.warn("[AI Studio] Database not configured — using mock database pool");
    return;
  }
  try {
    const conn = await realPool.getConnection();
    try {
      await conn.query("SELECT 1");
    } finally {
      conn.release();
    }
  } catch (err) {
    useMock = true;
    logger.warn({ err }, "[AI Studio] Database unreachable — switched to mock database pool");
  }
}
