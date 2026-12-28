import pg from "pg";
import { createHmac } from "node:crypto";

const HOUR = 3600000, DAY = 24 * HOUR;
const schema = "onlyflora_security";
const table = name => schema + "." + name;
const DDL = `
CREATE SCHEMA IF NOT EXISTS ${schema};
CREATE TABLE IF NOT EXISTS ${table("mobile_requests")} (
 id text PRIMARY KEY, fingerprint text NOT NULL, phone text NOT NULL,
 created bigint NOT NULL, state text NOT NULL, result text
);
CREATE INDEX IF NOT EXISTS mobile_fingerprint_time ON ${table("mobile_requests")}(fingerprint,created);
CREATE TABLE IF NOT EXISTS ${table("mobile_attempts")} (phone text NOT NULL, created bigint NOT NULL);
CREATE INDEX IF NOT EXISTS mobile_attempts_phone_time ON ${table("mobile_attempts")}(phone,created);
CREATE INDEX IF NOT EXISTS mobile_attempts_time ON ${table("mobile_attempts")}(created);
CREATE TABLE IF NOT EXISTS ${table("security_budget")} (
 kind text NOT NULL, bucket bigint NOT NULL, used integer NOT NULL,
 PRIMARY KEY(kind,bucket)
);`;

export function postgresOptions(connectionString, ca) {
  // Parse explicitly so URI query parameters cannot disable certificate validation.
  const u = new URL(connectionString);
  if (!["postgres:", "postgresql:"].includes(u.protocol) || !u.hostname || !u.username || !u.pathname.slice(1) ||
      [...u.searchParams].some(([k,v]) => k !== "sslmode" || !["require","verify-full","verify-ca"].includes(v))) {
    throw new Error("Invalid SECURITY_DATABASE_URL; use PostgreSQL with TLS");
  }
  return {
    host:u.hostname, port:Number(u.port || 5432), database:decodeURIComponent(u.pathname.slice(1)),
    user:decodeURIComponent(u.username), password:decodeURIComponent(u.password),
    ssl:{rejectUnauthorized:true,...(ca ? {ca:ca.replaceAll("\\n","\n")} : {})},
    max:5, connectionTimeoutMillis:5000, statement_timeout:8000, idleTimeoutMillis:30000,
    application_name:"onlyflora-security",
  };
}

export function openPostgresSecurityStore({ connectionString, ca, secret, pool, now } = {}) {
  if (!secret) throw Error("Security store requires a server secret");
  const connection = pool || new pg.Pool(postgresOptions(connectionString,ca));
  if (!pool) connection.on("error", () => console.error("Security database connection error"));
  const hash=(kind,value)=>createHmac("sha256",secret).update(kind).update("\0").update(value).digest("hex");
  let initialization;
  const fail=()=>Object.assign(new Error("Защищённое хранилище временно недоступно."),{status:503});
  async function transaction(fn,lock=1) {
    let c;
    try {
      c=await connection.connect();
      await c.query("BEGIN");
      // One shared lock per function across replicas, never held over a Webasyst/AI call.
      await c.query("SELECT pg_advisory_xact_lock(17932165,$1)",[lock]);
      const result=await fn(c);
      await c.query("COMMIT");
      return result;
    } catch {
      if(c) try{await c.query("ROLLBACK");}catch{}
      throw fail();
    } finally { c?.release(); }
  }
  function init() {
    if (!initialization) initialization=transaction(c=>c.query(DDL),0).catch(e=>{initialization=undefined;throw e;});
    return initialization;
  }
  async function clock(c) {
    return now ? now() : Number((await c.query("SELECT floor(extract(epoch from clock_timestamp())*1000)::bigint AS t")).rows[0].t);
  }
  function response(row) {
    return row.state==="done" ? {state:"done",result:JSON.parse(row.result)} :
      {state:row.state==="pending"?"pending":"uncertain"};
  }
  async function finish(id,state,result) {
    await init();
    return transaction(async c=>{
      await c.query(`UPDATE ${table("mobile_requests")} SET state=$1,result=$2 WHERE id=$3 AND state='pending'`,
        [state,result,id]);
    });
  }
  return {
    configured:true,
    async ping(){await init();try{await connection.query("SELECT 1");return true;}catch{return false;}},
    async reserve(order) {
      await init();
      const id=hash("request-id",order.requestId);
      const phone=hash("phone",order.phoneDigits.replace(/^[78](?=[0-9]{10}$)/,"7").replace(/^(?=[349][0-9]{9}$)/,"7"));
      const fingerprint=hash("order",JSON.stringify([order.name,phone,order.settlement,order.address,order.email,order.comment,
        [...order.items].sort((a,b)=>a.sku_id-b.sku_id)]));
      return transaction(async c=>{
        const t=await clock(c);
        await c.query(`DELETE FROM ${table("mobile_requests")} WHERE state='done' AND created<$1`,[t-DAY]);
        await c.query(`DELETE FROM ${table("mobile_attempts")} WHERE created<=$1`,[t-HOUR]);
        const previous=(await c.query(`SELECT * FROM ${table("mobile_requests")} WHERE id=$1`,[id])).rows[0];
        if(previous)return previous.fingerprint===fingerprint?response(previous):{state:"conflict"};
        const duplicate=(await c.query(`SELECT * FROM ${table("mobile_requests")} WHERE fingerprint=$1 AND
          (created>$2 OR (state!='done' AND created>$3)) ORDER BY created DESC LIMIT 1`,[fingerprint,t-120000,t-DAY])).rows[0];
        if(duplicate)return {state:duplicate.state==="done"?"duplicate":duplicate.state};
        const counts=(await c.query(`SELECT count(*) AS total,count(*) FILTER (WHERE phone=$1) AS phone FROM ${table("mobile_attempts")} WHERE created>$2`,[phone,t-HOUR])).rows[0];
        if(Number(counts.phone)>=5||Number(counts.total)>=120)return {state:"limited"};
        await c.query(`INSERT INTO ${table("mobile_attempts")}(phone,created) VALUES($1,$2)`,[phone,t]);
        await c.query(`INSERT INTO ${table("mobile_requests")}(id,fingerprint,phone,created,state) VALUES($1,$2,$3,$4,'pending')`,[id,fingerprint,phone,t]);
        return {state:"new",id};
      });
    },
    async release(id){await init();return transaction(c=>c.query(`DELETE FROM ${table("mobile_requests")} WHERE id=$1 AND state='pending'`,[id]));},
    complete(id,result){return finish(id,"done",JSON.stringify(result));},
    uncertain(id){return finish(id,"uncertain",null);},
    async consume(kind,limit,windowMs) {
      await init();
      return transaction(async c=>{
        const bucket=Math.floor(await clock(c)/windowMs);
        await c.query(`DELETE FROM ${table("security_budget")} WHERE kind=$1 AND bucket<$2`,[kind,bucket-1]);
        const row=(await c.query(`SELECT used FROM ${table("security_budget")} WHERE kind=$1 AND bucket=$2`,[kind,bucket])).rows[0];
        if((row?.used||0)>=limit)return false;
        await c.query(`INSERT INTO ${table("security_budget")}(kind,bucket,used) VALUES($1,$2,1)
          ON CONFLICT(kind,bucket) DO UPDATE SET used=${table("security_budget")}.used+1`,[kind,bucket]);
        return true;
      },2);
    },
    close(){return connection.end();},
  };
}
