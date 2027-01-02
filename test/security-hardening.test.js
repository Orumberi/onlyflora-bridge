import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import express from "express";
import { openSecurityStore, configuredLimit } from "../src/security-store.js";
import { validateOrder, createMobileApiRouter } from "../src/mobile-api.js";
import { resolveScopes } from "../src/oauth.js";
import { createEgorRouter } from "../egor/router.js";

const payload = {
  requestId: "test-security-123456", name: "Иван", phone: "+7 999 123-45-67", settlement: "Химки",
  address: "ул. Центральная, д. 10", items: [{ productId: "34", skuId: "12", quantity: 2 }],
};
const order = validateOrder(payload).value;
const secret = "local-test-secret";
const photo = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6nXcAAAAASUVORK5CYII=";

test("strict integers only, valid product ID, no repeated SKU", () => {
  for (const quantity of [-1,0,1.9,"1.9","1abc",true,"1e2",1000]) {
    assert.ok(validateOrder({...payload, items:[{...payload.items[0],quantity}]}).error, String(quantity));
  }
  assert.ok(validateOrder({...payload,items:[{...payload.items[0],skuId:"12x"}]}).error);
  assert.ok(validateOrder({...payload,items:[{...payload.items[0],productId:undefined}]}).error);
  assert.ok(validateOrder({...payload,items:[payload.items[0],payload.items[0]]}).error);
  assert.ok(validateOrder({...payload,comment:"<script>test</script>"}).error);
  assert.ok(validateOrder({...payload,requestId:"a".repeat(81)}).error);
  assert.equal(order.items[0].quantity,2);
});
test("SQLite reservation persists and shares lock across processes/connections; no contact data stored", () => {
  const dir = mkdtempSync(join(tmpdir(),"onlyflora-security-"));
  const path = join(dir,"ledger.sqlite");
  let a,b;
  try {
    a=openSecurityStore({path,secret}); b=openSecurityStore({path,secret});
    const claim=a.reserve(order);
    assert.equal(claim.state,"new");
    assert.equal(b.reserve(order).state,"pending");
    assert.equal(b.reserve({...order, requestId:"another-unique-request"}).state,"pending");
    assert.equal(b.reserve({...order, name:"Петр"}).state,"conflict");
    a.complete(claim.id,{ok:true,orderId:"501"});
    a.close(); a=null;
    assert.deepEqual(b.reserve(order),{state:"done",result:{ok:true,orderId:"501"}});
    assert.equal(b.reserve({...order,requestId:"another-unique-request"}).state,"duplicate");
    assert.equal(readFileSync(path).includes(Buffer.from(order.phone)),false);
    assert.equal(readFileSync(path).includes(Buffer.from(order.address)),false);
    b.close(); b=null;
    const c=openSecurityStore({path,secret});
    assert.equal(c.reserve(order).state,"done"); c.close();
  } finally {a?.close(); b?.close(); rmSync(dir,{recursive:true,force:true});}
});
test("ambiguous request cannot be retried after timeout; a new request ID also blocked within reconciliation window", () => {
  let now=Date.now(); const db=openSecurityStore({path:":memory:",secret,now:()=>now});
  const result=db.reserve(order); db.uncertain(result.id);
  now += 10*60*1000;
  assert.equal(db.reserve(order).state,"uncertain");
  assert.equal(db.reserve({...order,requestId:"new-random-request-id"}).state,"uncertain");
  db.close();
});
test("limits across phone spellings and daily budget", () => {
  const db=openSecurityStore({path:":memory:",secret});
  for(let i=0;i<5;i++) assert.equal(db.reserve({...order,requestId:"different-id-"+i,comment:String(i)}).state,"new");
  assert.equal(db.reserve({...order,requestId:"different-id-6",comment:"6",phoneDigits:"89991234567"}).state,"limited");
  assert.equal(db.consume("photo",2,86400000),true);
  assert.equal(db.consume("photo",2,86400000),true);
  assert.equal(db.consume("photo",2,86400000),false);
  assert.equal(configuredLimit("0",60,1000),0);
  assert.throws(()=>configuredLimit("-1",60,1000));
  db.close();
});
test("preflight failures still count toward the phone quota",()=>{
  const db=openSecurityStore({path:":memory:",secret});
  for(let i=0;i<5;i++){const r=db.reserve(order);assert.equal(r.state,"new");db.release(r.id);}
  assert.equal(db.reserve(order).state,"limited");db.close();
});
test("OAuth defaults to reading only; unknown scopes never grant writing",()=>{
  assert.deepEqual(resolveScopes([]),["catalog.read","site.read"]);
  assert.deepEqual(resolveScopes(["catalog.read"]),["catalog.read"]);
  assert.deepEqual(resolveScopes(["catalog.write"]),["catalog.write"]);
  assert.throws(()=>resolveScopes(["unknown"]));
  assert.throws(()=>resolveScopes(["catalog.read","unknown"]));
});
async function withRouter(t,router,run) {
  const app=express(); app.use(router);
  const server=await new Promise(resolve=>{const s=app.listen(0,"127.0.0.1",()=>resolve(s))});
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const post=(path,data)=>fetch(`http://127.0.0.1:${server.address().port}${path}`,{
    method:"POST",headers:{origin:"https://app.onlyflora.ru","content-type":"application/json"},body:JSON.stringify(data)
  });
  await run(post);
}
const product={id:34,status:1,currency:"RUB",skus:[{id:12,available:1,price:200,count:6}]};
process.env.EGOR_WEBASYST_TOKEN="test-only";
test("parallel order requests make one upstream write, changed payload never returns another order",async t=>{
  let writes=0; const router=createMobileApiRouter({fetchImpl:async(url,options)=>{
    if(String(url).includes("getInfo"))return Response.json(product);
    writes++; const body=new URLSearchParams(options.body);
    assert.equal(body.get("items[0][price]"),null); assert.equal(body.get("paid"),null);
    await new Promise(resolve=>setTimeout(resolve,30));
    return Response.json({id:501,total:400});
  }});
  await withRouter(t,router,async post=>{
    const same={...payload,paid:true,total:1,items:[{...payload.items[0],price:0.01}]};
    const responses=await Promise.all([post("/orders",same),post("/orders",same)]);
    assert.deepEqual(responses.map(r=>r.status).sort(),[201,409]);
    const third=await post("/orders",same); assert.equal(third.status,200); assert.equal((await third.json()).total,400);
    assert.equal((await post("/orders",{...same,name:"Петр"})).status,409);
    assert.equal(writes,1);
  });
});
test("wrong product/SKU, excess stock, unlisted product do not write an order",async t=>{
  let writes=0; const router=createMobileApiRouter({fetchImpl:async url=>{
    if(String(url).includes("getInfo"))return Response.json(product);
    writes++;return Response.json({id:501});
  }});
  await withRouter(t,router,async post=>{
    for(const item of [{productId:35,skuId:12,quantity:1},{productId:34,skuId:13,quantity:1},{productId:34,skuId:12,quantity:7}]){
      assert.equal((await post("/orders",{...payload,items:[item]})).status,409);
    }
    assert.equal(writes,0);
  });
});
test("network failure after order write blocks retry, including a different ID",async t=>{
  let writes=0; const router=createMobileApiRouter({fetchImpl:async url=>{
    if(String(url).includes("getInfo"))return Response.json(product);
    writes++;throw Error("simulated network error");
  }});
  await withRouter(t,router,async post=>{
    assert.equal((await post("/orders",payload)).status,502);
    assert.equal((await post("/orders",payload)).status,409);
    assert.equal((await post("/orders",{...payload,requestId:"different-request-id"})).status,409);
    assert.equal(writes,1);
  });
});
test("Egor invalid files don't consume quota; global photo limit stops additional paid calls",async t=>{
  let calls=0;
  const router=createEgorRouter({env:{EGOR_ENABLED:"true",EGOR_TIMEWEB_AI_KEY:"test-only",EGOR_PHOTO_DAILY_LIMIT:"1"},
    catalog:{}, recognize:async()=>{calls++;return {lines:[],warnings:[]};}});
  await withRouter(t,router,async post=>{
    assert.equal((await post("/api/extract",{image:"invalid"})).status,400);
    assert.equal((await post("/api/extract",{image:photo})).status,200);
    assert.equal((await post("/api/extract",{image:photo})).status,429);
    assert.equal(calls,1);
  });
});
