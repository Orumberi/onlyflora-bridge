const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const base=process.env.DEKSAD_OAUTH_ISSUER;
const redirect="https://chatgpt.com/connector_platform_oauth_redirect";
async function request(path,body,headers={},form=false){
 const r=await fetch(base+path,{method:body===undefined?"GET":"POST",headers:{...(body===undefined?{}:{"content-type":form?"application/x-www-form-urlencoded":"application/json"}),...headers},body:body===undefined?undefined:form?new URLSearchParams(body):JSON.stringify(body),redirect:"manual"});
 return {status:r.status,headers:r.headers,text:await r.text()};
}
const json=r=>JSON.parse(r.text);
(async()=>{
 let ready=false;
 for(let i=0;i<60;i++){try{ready=json(await request("/ready")).ready;if(ready)break;}catch{}await new Promise(r=>setTimeout(r,500));}
 assert(ready,"database ready");
 let r=await request("/mcp");assert.equal(r.status,401);assert.match(r.headers.get("www-authenticate"),/resource_metadata/);
 r=await request("/.well-known/oauth-protected-resource/mcp");assert.equal(json(r).resource,base+"/mcp");
 r=await request("/.well-known/oauth-authorization-server");assert(json(r).grant_types_supported.includes("refresh_token"));
 r=await request("/oauth/register",{redirect_uris:["https://evil.example/"]});assert.equal(r.status,400);
 r=await request("/oauth/register",{redirect_uris:[redirect],token_endpoint_auth_method:"none"});assert.equal(r.status,201);const client_id=json(r).client_id;
 const verifier=crypto.randomBytes(32).toString("base64url"),challenge=crypto.createHash("sha256").update(verifier).digest("base64url");
 const params={client_id,redirect_uri:redirect,response_type:"code",code_challenge:challenge,code_challenge_method:"S256",state:"test-state",resource:base+"/mcp",scope:"deksad.manage"};
 r=await request("/oauth/authorize?"+new URLSearchParams(params));assert.equal(r.status,200);assert(r.headers.get("content-security-policy").includes("form-action 'self' https://chatgpt.com;"));const nonce=r.text.match(/name="request" value="([^"]+)"/)[1];
 const form={request:nonce,decision:"allow",password:process.env.ADMIN_PASSWORD};
 r=await request("/oauth/authorize",{...form,password:"wrong"},{"origin":base},true);assert.equal(r.status,401);
 r=await request("/oauth/authorize",form,{"origin":"https://evil.example"},true);assert.equal(r.status,400);
 r=await request("/oauth/authorize",form,{"origin":"null","sec-fetch-site":"cross-site"},true);assert.equal(r.status,303);const u=new URL(r.headers.get("location"));assert.equal(u.searchParams.get("state"),"test-state");const code=u.searchParams.get("code");assert(code);
 r=await request("/oauth/authorize",form,{},true);assert.equal(r.status,303);assert.equal(r.headers.get("location"),u.toString());
 r=await request("/oauth/authorize",{...form,password:"wrong"},{},true);assert.equal(r.status,401);
 r=await request("/oauth/authorize",{...form,decision:"deny"},{},true);assert.equal(r.status,400);
 const exchange={grant_type:"authorization_code",code,client_id,redirect_uri:redirect,code_verifier:verifier,resource:base+"/mcp"};
 r=await request("/oauth/token",{...exchange,code_verifier:crypto.randomBytes(32).toString("base64url")},{},true);assert.equal(r.status,400);
 r=await request("/oauth/token",exchange,{},true);assert.equal(r.status,200);let t=json(r);assert(t.refresh_token);
 r=await request("/oauth/token",exchange,{},true);assert.equal(r.status,400);
 r=await request("/oauth/authorize",form,{},true);assert.equal(r.status,303);assert.equal(r.headers.get("location"),u.toString());
 r=await request("/oauth/token",exchange,{},true);assert.equal(r.status,400);
 async function rpc(method,params={},token=t.access_token){const r=await request("/mcp",{jsonrpc:"2.0",id:1,method,params},{authorization:"Bearer "+token,accept:"application/json, text/event-stream"});assert.equal(r.status,200);return json(r).result;}
 const call=async(name,args={})=>{const x=await rpc("tools/call",{name,arguments:args});assert(!x.isError,JSON.stringify(x));return JSON.parse(x.content[0].text);};
 assert((await rpc("initialize",{protocolVersion:"2025-06-18"})).capabilities.tools);
 assert.equal((await rpc("tools/list")).tools.length,6);
 assert((await call("status")).database);
 const original=await call("get_content");
 const changed=await call("update_content",{revision:original.revision,changes:{heroTitle:"CI test only"}});
 assert.equal((await call("get_content")).data.heroTitle,"CI test only");
 assert((await rpc("tools/call",{name:"update_content",arguments:{revision:original.revision,changes:{heroTitle:"stale"}}})).isError);
 await call("restore_content",{id:changed.backupId,revision:changed.revision});
 assert.deepEqual((await call("get_content")).data,original.data);
 const old=t;
 const refresh={grant_type:"refresh_token",client_id,refresh_token:old.refresh_token};
 r=await request("/oauth/token",refresh,{},true);assert.equal(r.status,200);t=json(r);
 r=await request("/oauth/token",refresh,{},true);assert.equal(r.status,400);
 r=await request("/mcp",{}, {authorization:"Bearer "+old.access_token});assert.equal(r.status,401);
 assert((await call("status")).database);
 r=await request("/oauth/revoke",{token:t.refresh_token,client_id},{},true);assert.equal(r.status,200);
 r=await request("/mcp",{}, {authorization:"Bearer "+t.access_token});assert.equal(r.status,401);
 console.log("OAuth + MCP integration passed");
})().catch(e=>{console.error(e);process.exit(1)});
