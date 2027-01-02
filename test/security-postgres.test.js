import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { openPostgresSecurityStore, postgresOptions } from "../src/security-postgres.js";
import { openRuntimeSecurityStore } from "../src/security-store.js";

const secret="local-test-key";
const order={requestId:"example-request-123456",phoneDigits:"79991234567",name:"Иван",settlement:"Елец",
 address:"ул. Примерная 1",email:"",comment:"",items:[{sku_id:12,product_id:34,quantity:2}]};
function poolFor(db) {
  // PGlite is an actual PostgreSQL engine with one connection. Serialize leases
  // to emulate a pool; real PostgreSQL serializes these operations via advisory locks.
  let tail=Promise.resolve();
  return {
    async connect(){
      const previous=tail;let unlock;tail=new Promise(resolve=>unlock=resolve);
      await previous;
      return {query:(sql,params)=>sql.includes("CREATE SCHEMA")?db.exec(sql):db.query(sql,params),release:unlock};
    },
    query:(sql,p)=>db.query(sql,p),end:()=>db.close(),
  };
}
test("PostgreSQL SQL: same request, payload mismatch, timeout, quotas, persistence",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"onlyflora-pg-"));
  let db,store;
  try {
    db=new PGlite(dir);await db.waitReady;
    let pool=poolFor(db);
    store=openPostgresSecurityStore({pool,secret});
    const second=openPostgresSecurityStore({pool,secret});
    const pair=await Promise.all([store.reserve(order),second.reserve(order)]);
    assert.deepEqual(pair.map(x=>x.state).sort(),["new","pending"]);
    assert.equal((await store.reserve({...order,name:"Петр"})).state,"conflict");
    const id=pair.find(x=>x.state==="new").id;
    await store.complete(id,{ok:true,orderId:"501"});
    assert.equal((await second.reserve(order)).state,"done");
    assert.equal((await store.reserve({...order,requestId:"another-unique-id"})).state,"duplicate");
    const failed={...order,requestId:"failed-order-unique",comment:"new"};
    const r=await store.reserve(failed);await store.uncertain(r.id);
    assert.equal((await second.reserve({...failed,requestId:"failed-duplicate"})).state,"uncertain");
    assert.equal((await store.consume("photo",2,86400000)),true);
    assert.equal((await second.consume("photo",2,86400000)),true);
    assert.equal((await store.consume("photo",2,86400000)),false);
    const raw=await db.query("SELECT * FROM onlyflora_security.mobile_requests");
    assert.equal(JSON.stringify(raw.rows).includes(order.address),false);
    assert.equal(JSON.stringify(raw.rows).includes(order.phoneDigits),false);
    await db.close();db=null;
    db=new PGlite(dir);await db.waitReady;
    store=openPostgresSecurityStore({pool:poolFor(db),secret});
    assert.equal((await store.reserve(order)).state,"done");
    assert.equal((await store.reserve(failed)).state,"uncertain");
    assert.equal(await store.consume("photo",2,86400000),false);
    for(let i=0;i<3;i++){const r=await store.reserve({...order,requestId:"retry-"+i,comment:"retry"+i});assert.equal(r.state,"new");await store.release(r.id);}
    assert.equal((await store.reserve({...order,requestId:"limit-request",comment:"limit",phoneDigits:"89991234567"})).state,"limited");
  } finally {if(db)await db.close();rmSync(dir,{recursive:true,force:true});}
});
test("PostgreSQL certificate verification cannot be removed by URL",()=>{
  const conf=postgresOptions("postgresql://test:password@example.invalid:5432/onlyflora?sslmode=require");
  assert.equal(conf.ssl.rejectUnauthorized,true);
  assert.throws(()=>postgresOptions("postgresql://test:password@example.invalid/db?sslmode=disable"));
  assert.throws(()=>postgresOptions("postgresql://test:password@example.invalid/db?sslrootcert=/tmp/test"));
});
test("production with no explicitly configured durable database fails closed",()=>{
  const s=openRuntimeSecurityStore({env:{NODE_ENV:"production"},secret});
  assert.equal(s.configured,false);
  assert.throws(()=>s.reserve(order),{status:503});
  assert.throws(()=>s.consume("photo",2,86400000),{status:503});
  const bad=openRuntimeSecurityStore({env:{NODE_ENV:"production",SECURITY_DATABASE_URL:"invalid"},secret});
  assert.equal(bad.configured,false);
});

test("failed database connection rejects without falling back to SQLite",async()=>{
  const pool={connect:async()=>{throw Error("offline");}};
  const s=openPostgresSecurityStore({pool,secret});
  await assert.rejects(s.reserve(order),{status:503});
  await assert.rejects(s.consume("photo",2,86400000),{status:503});
});
