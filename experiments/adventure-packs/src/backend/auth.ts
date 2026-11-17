import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { ApiError } from "./errors.js";
import { userRow } from "./schemas.js";
import type { User } from "./schemas.js";
import type { Store } from "./database.js";

function derive(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}
const passwordRow = userRow.extend({ password_hash: z.string() });
const sessionDuration = 7 * 24 * 60 * 60 * 1000;
const dummyHash = `${"00".repeat(16)}:${"00".repeat(64)}`;
export const digest = (value: string): string => createHash("sha256").update(value).digest("hex");

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const key = await derive(password, salt);
  return `${salt}:${key.toString("hex")}`;
}
async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const [salt, expected] = encoded.split(":");
  if (!salt || !expected) return false;
  const key = await derive(password, salt);
  const stored = Buffer.from(expected, "hex");
  return stored.length === key.length && timingSafeEqual(stored, key);
}
export async function verifyUserPassword(store: Store, userId: string, password: string): Promise<boolean> {
  const user = store.row(passwordRow, "SELECT * FROM users WHERE id=?", [userId]);
  return verifyPassword(password, user?.password_hash ?? dummyHash);
}
export async function createUser(store: Store, input: Readonly<{
  email: string; password: string; role: User["role"];
}>): Promise<User> {
  const encoded = await hashPassword(input.password);
  return store.transaction(() => {
    if (store.row(userRow, "SELECT * FROM users WHERE email=?", [input.email])) {
      throw new ApiError(409, "account_unavailable");
    }
    const user = { id: randomUUID(), email: input.email, role: input.role };
    store.run("INSERT INTO users VALUES (?,?,?,?,?)", [user.id, user.email, encoded, user.role, Date.now()]);
    return user;
  });
}
export async function login(store: Store, input: Readonly<{ email: string; password: string }>): Promise<User> {
  const user = store.row(passwordRow, "SELECT * FROM users WHERE email=?", [input.email]);
  const matches = await verifyPassword(input.password, user?.password_hash ?? dummyHash);
  if (!user || !matches) throw new ApiError(401, "invalid_credentials");
  return { id: user.id, email: user.email, role: user.role };
}
export async function changePassword(store: Store, user: User, input: Readonly<{
  currentPassword: string; newPassword: string;
}>): Promise<void> {
  const current = store.row(passwordRow, "SELECT * FROM users WHERE id=?", [user.id]);
  const matches = await verifyPassword(input.currentPassword, current?.password_hash ?? dummyHash);
  if (!current || !matches) throw new ApiError(403, "current_password_invalid");
  const encoded = await hashPassword(input.newPassword);
  store.transaction(() => {
    const latest = store.row(passwordRow, "SELECT * FROM users WHERE id=?", [user.id]);
    if (!latest || latest.password_hash !== current.password_hash) throw new ApiError(409, "password_changed");
    store.run("UPDATE users SET password_hash=? WHERE id=?", [encoded, user.id]);
    store.run("DELETE FROM sessions WHERE user_id=?", [user.id]);
  });
}
export function issueSession(store: Store, user: User): string {
  const token = randomBytes(32).toString("hex");
  store.transaction(() => {
    store.run("DELETE FROM sessions WHERE expires_at<=?", [Date.now()]);
    store.run("INSERT INTO sessions VALUES (?,?,?)", [digest(token), user.id, Date.now() + sessionDuration]);
  });
  return token;
}
export function authenticate(store: Store, token: string | undefined): User {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) throw new ApiError(401, "authentication_required");
  const user = store.row(userRow, `SELECT users.* FROM sessions JOIN users ON users.id=sessions.user_id
    WHERE token_hash=? AND expires_at>?`, [digest(token), Date.now()]);
  if (!user) throw new ApiError(401, "authentication_required");
  return user;
}

export class AuthLimiter {
  private readonly buckets = new Map<string, { count: number; until: number }>();
  check(peer: string): void {
    const now = Date.now();
    for (const [key, value] of this.buckets) if (value.until <= now) this.buckets.delete(key);
    const bucket = this.buckets.get(peer);
    if (bucket && bucket.count >= 20) throw new ApiError(429, "authentication_rate_limited");
    if (!bucket && this.buckets.size >= 10000) throw new ApiError(429, "authentication_rate_limited");
    if (bucket) bucket.count += 1;
    else this.buckets.set(peer, { count: 1, until: now + 15 * 60 * 1000 });
  }
}
