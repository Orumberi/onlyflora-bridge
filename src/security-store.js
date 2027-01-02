import { openPostgresSecurityStore } from "./security-postgres.js";
import { DatabaseSync } from "node:sqlite";
import { createHmac } from "node:crypto";
import { mkdirSync, chmodSync } from "node:fs";
import { dirname, resolve } from "node:path";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
export function openSecurityStore({ path = process.env.SECURITY_DB_PATH || "data/security.sqlite", secret = process.env.SECURITY_HMAC_SECRET, now = Date.now } = {}) {
  if (!secret) throw new Error("Security store requires a server secret");
  if (path !== ":memory:") {
    path = resolve(path);
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  }
  const db = new DatabaseSync(path);
  if (path !== ":memory:") chmodSync(path, 0o600);
  db.exec(`
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS mobile_requests (
      id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, phone TEXT NOT NULL,
      created INTEGER NOT NULL, state TEXT NOT NULL, result TEXT
    );
    CREATE INDEX IF NOT EXISTS mobile_phone_time ON mobile_requests(phone, created);
    CREATE INDEX IF NOT EXISTS mobile_fingerprint_time ON mobile_requests(fingerprint, created);
    CREATE TABLE IF NOT EXISTS mobile_attempts (phone TEXT NOT NULL, created INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS mobile_attempts_phone_time ON mobile_attempts(phone,created);
    CREATE INDEX IF NOT EXISTS mobile_attempts_time ON mobile_attempts(created);
    CREATE TABLE IF NOT EXISTS security_budget (
      kind TEXT NOT NULL, bucket INTEGER NOT NULL, used INTEGER NOT NULL,
      PRIMARY KEY(kind,bucket)
    );
  `);
  const hash = (type, value) => createHmac("sha256", secret).update(type).update("\0").update(value).digest("hex");
  function transaction(fn) {
    db.exec("BEGIN IMMEDIATE");
    try { const result = fn(); db.exec("COMMIT"); return result; }
    catch (error) { db.exec("ROLLBACK"); throw error; }
  }
  const find = db.prepare("SELECT * FROM mobile_requests WHERE id = ?");
  const recent = db.prepare("SELECT * FROM mobile_requests WHERE fingerprint = ? AND (created > ? OR (state != 'done' AND created > ?)) ORDER BY created DESC LIMIT 1");
  const countPhone = db.prepare("SELECT count(*) AS n FROM mobile_attempts WHERE phone = ? AND created > ?");
  const countAll = db.prepare("SELECT count(*) AS n FROM mobile_attempts WHERE created > ?");
  const add = db.prepare("INSERT INTO mobile_requests(id,fingerprint,phone,created,state) VALUES(?,?,?,?,'pending')");
  const finish = db.prepare("UPDATE mobile_requests SET state=?,result=? WHERE id=? AND state='pending'");
  const evict = db.prepare("DELETE FROM mobile_requests WHERE state='done' AND created < ?");
  function response(row) {
    if (row.state === "done") return { state: "done", result: JSON.parse(row.result) };
    return { state: row.state === "pending" ? "pending" : "uncertain" };
  }
  return {
    reserve(order) {
      const t = now();
      const id = hash("request-id", order.requestId);
      const phone = hash("phone", order.phoneDigits.replace(/^[78](?=[0-9]{10}$)/, "7").replace(/^(?=[349][0-9]{9}$)/,"7"));
      const fingerprint = hash("order", JSON.stringify([
        order.name, phone, order.settlement, order.address, order.email, order.comment,
        [...order.items].sort((a,b)=>a.sku_id-b.sku_id),
      ]));
      return transaction(() => {
        evict.run(t - DAY);
        db.prepare("DELETE FROM mobile_attempts WHERE created <= ?").run(t-HOUR);
        const previous = find.get(id);
        if (previous) return previous.fingerprint === fingerprint ? response(previous) : { state: "conflict" };
        // Also stop a second request ID for the same order immediately after a double tap.
        // Uncertain requests require reconciliation rather than silently creating a new order.
        const duplicate = recent.get(fingerprint, t - 2*60*1000, t-DAY);
        if (duplicate) return { state: duplicate.state === "done" ? "duplicate" : duplicate.state };
        if (countPhone.get(phone, t-HOUR).n >= 5 || countAll.get(t-HOUR).n >= 120) return { state: "limited" };
        db.prepare("INSERT INTO mobile_attempts(phone,created) VALUES(?,?)").run(phone,t);
        add.run(id, fingerprint, phone, t);
        return { state: "new", id };
      });
    },
    release(id) { db.prepare("DELETE FROM mobile_requests WHERE id=? AND state='pending'").run(id); },
    complete(id, result) { finish.run("done", JSON.stringify(result), id); },
    uncertain(id) { finish.run("uncertain", null, id); },
    consume(kind, limit, windowMs) {
      const t = now();
      const bucket = Math.floor(t / windowMs);
      return transaction(() => {
        db.prepare("DELETE FROM security_budget WHERE kind=? AND bucket<?").run(kind, bucket-1);
        const current = db.prepare("SELECT used FROM security_budget WHERE kind=? AND bucket=?").get(kind, bucket);
        if ((current?.used || 0) >= limit) return false;
        db.prepare("INSERT INTO security_budget(kind,bucket,used) VALUES(?,?,1) ON CONFLICT(kind,bucket) DO UPDATE SET used=used+1").run(kind,bucket);
        return true;
      });
    },
    close() { db.close(); },
  };
}

export function configuredLimit(value, fallback, maximum) {
  if (value === undefined || value === "") return fallback;
  if (!/^\d+$/.test(String(value)) || Number(value) > maximum) throw new Error("Invalid security limit");
  return Number(value);
}

// A container filesystem is not a durable store. A missing production configuration
// disables only stateful features, not the public catalog or MCP server.
export function unavailableSecurityStore(){
  const blocked=()=>{throw Object.assign(new Error("Защищённое хранилище не подключено."),{status:503});};
  return {configured:false,ping:async()=>false,reserve:blocked,release:blocked,complete:blocked,uncertain:blocked,consume:blocked};
}

export function openRuntimeSecurityStore({env=process.env, secret, test=false}={}) {
  if(test)return openSecurityStore({path:":memory:",secret});
  if(env.SECURITY_DATABASE_URL) {
    try{return openPostgresSecurityStore({connectionString:env.SECURITY_DATABASE_URL,ca:env.SECURITY_DB_CA_PEM,secret});}
    catch {return unavailableSecurityStore();}
  }
  if(env.SECURITY_DB_PATH && env.SECURITY_DB_PATH!==":memory:" && env.SECURITY_DB_PATH.startsWith("/")) {
    try{return openSecurityStore({path:env.SECURITY_DB_PATH,secret});}catch{return unavailableSecurityStore();}
  }
  return unavailableSecurityStore();
}
