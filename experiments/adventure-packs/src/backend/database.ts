import { DatabaseSync } from "node:sqlite";
import type { SQLInputValue } from "node:sqlite";
import { z } from "zod";

export const applicationId = 0x41504b53;
export const currentRevision = 4;
export class StorageError extends Error {}

export class Store {
  readonly db: DatabaseSync;
  constructor(filename: string) {
    this.db = new DatabaseSync(filename);
    try {
      const id = this.row(z.object({ application_id: z.number() }), "PRAGMA application_id")?.application_id;
      const tables = this.db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all();
      // Refuse foreign databases before applying pragmas, schema or any writes.
      if (id !== applicationId && (id !== 0 || tables.length > 0)) {
        throw new StorageError("Not an Adventure Packs database");
      }
      const revision = this.row(z.object({ user_version: z.number() }), "PRAGMA user_version")?.user_version;
      if (revision !== 0 && revision !== 1 && revision !== 2 && revision !== 3 && revision !== 4) {
        throw new StorageError("Unsupported database revision");
      }
      this.db.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;");
      // Additive side table, deliberately not a column on `users`: the previous
      // binary inserts users positionally, so a rollback must keep opening this
      // database. The table is created if absent and ignored by that binary, so
      // user_version stays 4.
      this.transaction(() => {
        this.db.exec(`
          CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
            role TEXT NOT NULL CHECK(role IN ('learner','publisher')), created_at INTEGER NOT NULL
          ) STRICT;
          CREATE TABLE IF NOT EXISTS user_cohorts (
            user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
            cohort TEXT NOT NULL, assigned_at INTEGER NOT NULL
          ) STRICT;
          CREATE INDEX IF NOT EXISTS user_cohorts_cohort ON user_cohorts(cohort,user_id);
          CREATE TABLE IF NOT EXISTS sessions (
            token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires_at INTEGER NOT NULL
          ) STRICT;
          CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
          CREATE TABLE IF NOT EXISTS password_recovery_tokens (
            token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
            expires_at INTEGER NOT NULL, used_at INTEGER, created_at INTEGER NOT NULL
          ) STRICT;
          CREATE INDEX IF NOT EXISTS password_recovery_user
            ON password_recovery_tokens(user_id,expires_at);
          CREATE TABLE IF NOT EXISTS packs (
            id TEXT NOT NULL, version TEXT NOT NULL, publisher_id TEXT NOT NULL REFERENCES users(id),
            content TEXT NOT NULL CHECK(json_valid(content)), published_at INTEGER NOT NULL,
            PRIMARY KEY(id,version)
          ) STRICT;
          CREATE TRIGGER IF NOT EXISTS packs_immutable BEFORE UPDATE ON packs
          BEGIN SELECT RAISE(ABORT,'Published packs are immutable'); END;
          CREATE TABLE IF NOT EXISTS entitlements (
            id TEXT PRIMARY KEY, learner_id TEXT NOT NULL REFERENCES users(id),
            pack_id TEXT NOT NULL, pack_version TEXT NOT NULL, source TEXT NOT NULL,
            granted_at INTEGER NOT NULL, revoked_at INTEGER,
            FOREIGN KEY(pack_id,pack_version) REFERENCES packs(id,version),
            UNIQUE(learner_id,pack_id,pack_version)
          ) STRICT;
          CREATE INDEX IF NOT EXISTS entitlements_access
            ON entitlements(learner_id,pack_id,pack_version,revoked_at);
          CREATE TABLE IF NOT EXISTS products (
            id TEXT PRIMARY KEY, publisher_id TEXT NOT NULL REFERENCES users(id),
            pack_id TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL,
            active INTEGER NOT NULL CHECK(active IN (0,1)), created_at INTEGER NOT NULL
          ) STRICT;
          CREATE INDEX IF NOT EXISTS products_publisher ON products(publisher_id,pack_id);
          CREATE TABLE IF NOT EXISTS offers (
            id TEXT PRIMARY KEY, product_id TEXT NOT NULL REFERENCES products(id),
            pack_id TEXT NOT NULL, pack_version TEXT NOT NULL,
            amount_minor INTEGER NOT NULL CHECK(amount_minor>0),
            currency TEXT NOT NULL CHECK(currency GLOB '[A-Z][A-Z][A-Z]'),
            active INTEGER NOT NULL CHECK(active IN (0,1)), created_at INTEGER NOT NULL,
            FOREIGN KEY(pack_id,pack_version) REFERENCES packs(id,version)
          ) STRICT;
          CREATE INDEX IF NOT EXISTS offers_product ON offers(product_id,pack_version,active);
          CREATE TABLE IF NOT EXISTS orders (
            id TEXT PRIMARY KEY, learner_id TEXT NOT NULL REFERENCES users(id),
            offer_id TEXT NOT NULL REFERENCES offers(id), product_id TEXT NOT NULL REFERENCES products(id),
            pack_id TEXT NOT NULL, pack_version TEXT NOT NULL,
            amount_minor INTEGER NOT NULL CHECK(amount_minor>0),
            currency TEXT NOT NULL CHECK(currency GLOB '[A-Z][A-Z][A-Z]'),
            provider TEXT NOT NULL,
            state TEXT NOT NULL CHECK(state IN ('pending','paid','refunded','disputed','expired','revoked')),
            provider_sequence INTEGER NOT NULL DEFAULT 0 CHECK(provider_sequence>=0),
            created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
            FOREIGN KEY(pack_id,pack_version) REFERENCES packs(id,version)
          ) STRICT;
          CREATE INDEX IF NOT EXISTS orders_learner ON orders(learner_id,created_at,id);
          CREATE UNIQUE INDEX IF NOT EXISTS orders_pending_offer
            ON orders(learner_id,offer_id) WHERE state='pending';
          CREATE TABLE IF NOT EXISTS billing_events (
            provider TEXT NOT NULL, event_id TEXT NOT NULL,
            order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
            type TEXT NOT NULL CHECK(type IN (
              'payment_succeeded','payment_refunded','payment_disputed','order_revoked'
            )),
            provider_sequence INTEGER NOT NULL CHECK(provider_sequence>0),
            payload_hash TEXT NOT NULL, processed_at INTEGER NOT NULL,
            PRIMARY KEY(provider,event_id)
          ) STRICT;
          CREATE INDEX IF NOT EXISTS billing_events_order
            ON billing_events(order_id,provider_sequence,processed_at);
          CREATE TABLE IF NOT EXISTS enrollments (
            id TEXT PRIMARY KEY, learner_id TEXT NOT NULL REFERENCES users(id),
            pack_id TEXT NOT NULL, pack_version TEXT NOT NULL, created_at INTEGER NOT NULL,
            FOREIGN KEY(pack_id,pack_version) REFERENCES packs(id,version),
            UNIQUE(learner_id,pack_id,pack_version)
          ) STRICT;
          CREATE TABLE IF NOT EXISTS attempts (
            id TEXT PRIMARY KEY, enrollment_id TEXT NOT NULL REFERENCES enrollments(id),
            attempt_key TEXT NOT NULL, request_hash TEXT NOT NULL, quest_id TEXT NOT NULL,
            result TEXT NOT NULL CHECK(json_valid(result)), recorded_at INTEGER NOT NULL,
            UNIQUE(enrollment_id,attempt_key)
          ) STRICT;
          CREATE INDEX IF NOT EXISTS attempts_enrollment ON attempts(enrollment_id,recorded_at,id);
          PRAGMA application_id=${applicationId}; PRAGMA user_version=${currentRevision};
        `);
      });
    } catch (error) {
      this.db.close();
      throw error;
    }
  }
  row<T>(schema: z.ZodType<T>, sql: string, params: readonly SQLInputValue[] = []): T | undefined {
    const result = this.db.prepare(sql).get(...params);
    return result === undefined ? undefined : schema.parse(result);
  }
  rows<T>(schema: z.ZodType<T>, sql: string, params: readonly SQLInputValue[] = []): T[] {
    return this.db.prepare(sql).all(...params).map(row => schema.parse(row));
  }
  run(sql: string, params: readonly SQLInputValue[] = []): void {
    this.db.prepare(sql).run(...params);
  }
  transaction<T>(work: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  close(): void { this.db.close(); }
}
