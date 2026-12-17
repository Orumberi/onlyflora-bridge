const express = require("express");
const multer = require("multer");
const { Pool } = require("pg");
const crypto = require("node:crypto");
const path = require("node:path");
const app = express();
const port = Number(process.env.PORT || 3000);

app.set("trust proxy", 1);
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true }));

/* Standalone DekSad storefront: CORS is limited to already-public routes. Never grant cross-origin access to admin, OAuth or bridge routes. */
const storefrontOrigins = new Set(["https://deksad.ru","https://www.deksad.ru","https://orumberi-onlyflora-bridge-8695.twc1.net"]);
app.use((req,res,next)=>{
 const read = ["/api/content","/api/design","/api/projects","/api/providers"].includes(req.path);
 const submit = req.path==="/api/providers/submit";
 if(!read&&!submit)return next();
 const origin=req.get("Origin");
 res.vary("Origin");
 if(!storefrontOrigins.has(origin))return next();
 if((read&&(req.method==="GET"||req.method==="HEAD"))||(submit&&req.method==="POST")||req.method==="OPTIONS"){
  res.set("Access-Control-Allow-Origin",origin);
  if(req.method==="OPTIONS"){
   res.set("Access-Control-Allow-Methods",read?"GET, HEAD, OPTIONS":"POST, OPTIONS");
   res.set("Access-Control-Allow-Headers","Content-Type");
   res.set("Access-Control-Max-Age","600");
   return res.sendStatus(204);
  }
 }
 next();
});


const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024 },
  fileFilter(_req, file, cb) {
    const allowed = ["image/jpeg", "image/png", "image/webp", "image/gif"];
    cb(null, allowed.includes(file.mimetype));
  },
});

const databaseUrl = (process.env.DATABASE_URL || "").trim();
const separateDb = Boolean(process.env.PGHOST && process.env.PGUSER && process.env.PGDATABASE && process.env.PGPASSWORD);
function databaseOptions() {
  if (separateDb) return {host: process.env.PGHOST, port: Number(process.env.PGPORT || 5432), user: process.env.PGUSER, database: process.env.PGDATABASE, password: process.env.PGPASSWORD};
  // Legacy connection strings: split at the last @ so raw password punctuation does not alter the host.
  const raw = databaseUrl.replace(/^@(?=postgres(?:ql)?:\/\/)/i, "");
  const m = /^(postgres(?:ql)?:\/\/)([^:]+):([\s\S]*)@([a-zA-Z0-9.-]+):(\d+)\/([a-zA-Z0-9_-]+)$/.exec(raw);
  if (m) {
    const decode = value => { try { return decodeURIComponent(value); } catch { return value; } };
    return {user: decode(m[2]), password: decode(m[3]), host: m[4], port: Number(m[5]), database: m[6]};
  }
  return {connectionString: raw};
}
let pool = null;
let dbReady = false;
let dbError = (databaseUrl || separateDb) ? "Database is starting" : "DATABASE_URL is not configured";

const defaultContent = {
  heroTitle: "Создаём атмосферу, в которой хочется остаться",
  heroLead: "Флористика, декор и организация событий — как единая история, собранная вокруг вас.",
  introTitle: "Не просто оформление. Цельный образ события.",
  introText: "Мы соединяем флористику, пространство, свет, детали и ритм дня так, чтобы всё выглядело естественно — без визуального шума и случайных решений.",
  aboutTitle: "Эстетика начинается с внимания.",
  aboutText: "К месту, сезону, характеру пары или героя события. Мы начинаем с разговора и собираем решение вокруг вашей истории.",
  contactEmail: "hello@deksad.ru",
  contactPhone: "",
  telegram: "",
  city: "Москва"
};

async function initDb() {
  if (!databaseUrl && !separateDb) return;
  try {
    pool = new Pool({
      ...databaseOptions(),
      ssl: process.env.PGSSL === "disable" ? false : { rejectUnauthorized: false },
      max: 5,
      connectionTimeoutMillis: 5000,
    });
    await pool.query(`
      CREATE TABLE IF NOT EXISTS site_content (
        id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
        data jsonb NOT NULL DEFAULT '{}'::jsonb,
        updated_at timestamptz NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS bridge_oauth_clients (id text PRIMARY KEY, redirects jsonb NOT NULL);
      CREATE TABLE IF NOT EXISTS bridge_oauth_requests (id text PRIMARY KEY, data jsonb NOT NULL, expires timestamptz NOT NULL);
      ALTER TABLE bridge_oauth_requests ADD COLUMN IF NOT EXISTS completed_at timestamptz;
      ALTER TABLE bridge_oauth_requests ADD COLUMN IF NOT EXISTS decision text;
      CREATE TABLE IF NOT EXISTS bridge_oauth_codes (id text PRIMARY KEY, data jsonb NOT NULL, expires timestamptz NOT NULL);
      CREATE TABLE IF NOT EXISTS bridge_oauth_tokens (id text PRIMARY KEY, expires timestamptz NOT NULL);
      CREATE TABLE IF NOT EXISTS bridge_oauth_refresh (id text PRIMARY KEY, client_id text NOT NULL, access_id text NOT NULL, expires timestamptz NOT NULL);
      CREATE TABLE IF NOT EXISTS bridge_design (id smallint PRIMARY KEY CHECK(id=1), data jsonb NOT NULL DEFAULT '{}'::jsonb, updated_at timestamptz NOT NULL DEFAULT now());
      INSERT INTO bridge_design(id) VALUES(1) ON CONFLICT DO NOTHING;
      CREATE TABLE IF NOT EXISTS bridge_entity_history (id bigserial PRIMARY KEY, entity text NOT NULL, entity_id text NOT NULL, data jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE IF NOT EXISTS bridge_content_history (
        id bigserial PRIMARY KEY,
        data jsonb NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS media (
        id bigserial PRIMARY KEY,
        filename text NOT NULL,
        mime_type text NOT NULL,
        bytes bytea NOT NULL,
        size_bytes integer NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS projects (
        id bigserial PRIMARY KEY,
        title text NOT NULL,
        category text NOT NULL DEFAULT 'Событие',
        description text NOT NULL DEFAULT '',
        image_id bigint REFERENCES media(id) ON DELETE SET NULL,
        sort_order integer NOT NULL DEFAULT 100,
        published boolean NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS providers (
        id bigserial PRIMARY KEY,
        name text NOT NULL,
        city text NOT NULL DEFAULT '',
        category text NOT NULL DEFAULT 'Организатор',
        description text NOT NULL DEFAULT '',
        phone text NOT NULL DEFAULT '',
        email text NOT NULL DEFAULT '',
        website text NOT NULL DEFAULT '',
        social text NOT NULL DEFAULT '',
        image_id bigint REFERENCES media(id) ON DELETE SET NULL,
        status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','published','rejected')),
        featured boolean NOT NULL DEFAULT false,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );

    `);
    await pool.query(
      "INSERT INTO site_content(id, data) VALUES (1, $1::jsonb) ON CONFLICT (id) DO NOTHING",
      [JSON.stringify(defaultContent)]
    );
    dbReady = true;
    dbError = null;
  } catch (err) {
    dbReady = false;
    dbError = err?.message || String(err);
    console.error("Database init failed:", dbError);
  }
}

function dbGuard(_req, res, next) {
  if (!dbReady) return res.status(503).json({ error: "database_unavailable", message: dbError });
  next();
}

function cookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function safeEqual(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

function adminSecret() {
  return process.env.ADMIN_SECRET || "";
}

function signToken(exp) {
  return crypto.createHmac("sha256", adminSecret()).update(String(exp)).digest("hex");
}

function issueToken() {
  const exp = Date.now() + 12 * 60 * 60 * 1000;
  return `${exp}.${signToken(exp)}`;
}

function validToken(token) {
  if (!token || !adminSecret()) return false;
  const [expRaw, sig] = token.split(".");
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || Date.now() > exp || !sig) return false;
  return safeEqual(sig, signToken(exp));
}

function requireAdmin(req, res, next) {
  if (!validToken(cookies(req).deksad_admin)) return res.status(401).json({ error: "unauthorized" });
  next();
}

function cleanText(v, max = 5000) {
  return String(v ?? "").trim().slice(0, max);
}

app.get("/health", (_req, res) => {
  res.status(200).json({ ok: true, database: dbReady, databaseError: dbReady ? null : "Database unavailable; see server logs", adminConfigured: Boolean(process.env.ADMIN_PASSWORD && process.env.ADMIN_SECRET) });
});

app.get("/ready", (_req, res) => {
  res.status(dbReady ? 200 : 503).json({ ready: dbReady });
});

app.get("/api/content", dbGuard, async (_req, res) => {
  const { rows } = await pool.query("SELECT data, updated_at FROM site_content WHERE id=1");
  res.json(rows[0] || { data: defaultContent });
});

app.get("/api/projects", dbGuard, async (_req, res) => {
  const { rows } = await pool.query(
    "SELECT id,title,category,description,image_id AS \"imageId\",sort_order AS \"sortOrder\" FROM projects WHERE published=true ORDER BY sort_order,id DESC"
  );
  res.json(rows);
});

app.get("/api/providers", dbGuard, async (req, res) => {
  const q = cleanText(req.query.q, 100);
  const city = cleanText(req.query.city, 100);
  const category = cleanText(req.query.category, 100);
  const params = [];
  const where = ["status='published'"];
  if (q) {
    params.push(`%${q}%`);
    where.push(`(name ILIKE $${params.length} OR description ILIKE $${params.length})`);
  }
  if (city) {
    params.push(`%${city}%`);
    where.push(`city ILIKE $${params.length}`);
  }
  if (category) {
    params.push(category);
    where.push(`category=$${params.length}`);
  }
  const { rows } = await pool.query(
    `SELECT id,name,city,category,description,phone,email,website,social,image_id AS "imageId",featured
     FROM providers WHERE ${where.join(" AND ")}
     ORDER BY featured DESC,name ASC LIMIT 100`,
    params
  );
  res.json(rows);
});

app.post("/api/providers/submit", dbGuard, async (req, res) => {
  const name = cleanText(req.body.name, 160);
  const city = cleanText(req.body.city, 120);
  const category = cleanText(req.body.category, 80) || "Декоратор";
  const description = cleanText(req.body.description, 3000);
  const phone = cleanText(req.body.phone, 80);
  const email = cleanText(req.body.email, 160);
  const website = cleanText(req.body.website, 300);
  const social = cleanText(req.body.social, 300);
  if (!name || (!phone && !email && !social)) {
    return res.status(400).json({ error: "name_and_contact_required" });
  }
  const { rows } = await pool.query(
    `INSERT INTO providers(name,city,category,description,phone,email,website,social,status)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,'pending') RETURNING id`,
    [name, city, category, description, phone, email, website, social]
  );
  res.status(201).json({ ok: true, id: rows[0].id });
});

app.get("/media/:id", dbGuard, async (req, res) => {
  const { rows } = await pool.query("SELECT mime_type,bytes FROM media WHERE id=$1", [req.params.id]);
  if (!rows[0]) return res.sendStatus(404);
  res.set("Content-Type", rows[0].mime_type);
  res.set("Cache-Control", "public,max-age=31536000,immutable");
  res.send(rows[0].bytes);
});

app.post("/api/admin/login", (req, res) => {
  const expected = process.env.ADMIN_PASSWORD || "";
  const secret = adminSecret();
  if (!expected || !secret) return res.status(503).json({ error: "admin_not_configured" });
  if (!safeEqual(req.body.password || "", expected)) return res.status(401).json({ error: "wrong_password" });
  res.cookie("deksad_admin", issueToken(), {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    maxAge: 12 * 60 * 60 * 1000,
    path: "/",
  });
  res.json({ ok: true });
});

app.post("/api/admin/logout", (_req, res) => {
  res.clearCookie("deksad_admin", { path: "/" });
  res.json({ ok: true });
});

app.get("/api/admin/session", (req, res) => {
  res.json({ authenticated: validToken(cookies(req).deksad_admin), database: dbReady });
});

app.get("/api/admin/stats", requireAdmin, dbGuard, async (_req, res) => {
  const [p, providers, pending, media] = await Promise.all([
    pool.query("SELECT count(*)::int AS count FROM projects"),
    pool.query("SELECT count(*)::int AS count FROM providers WHERE status='published'"),
    pool.query("SELECT count(*)::int AS count FROM providers WHERE status='pending'"),
    pool.query("SELECT count(*)::int AS count FROM media"),
  ]);
  res.json({ projects: p.rows[0].count, providers: providers.rows[0].count, pending: pending.rows[0].count, media: media.rows[0].count });
});

app.put("/api/admin/content", requireAdmin, dbGuard, async (req, res) => {
  const current = { ...defaultContent, ...(req.body || {}) };
  const safe = {};
  for (const key of Object.keys(defaultContent)) safe[key] = cleanText(current[key], 6000);
  await pool.query("UPDATE site_content SET data=$1::jsonb,updated_at=now() WHERE id=1", [JSON.stringify(safe)]);
  res.json({ ok: true, data: safe });
});

app.post("/api/admin/media", requireAdmin, dbGuard, upload.single("file"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "image_required" });
  const { rows } = await pool.query(
    "INSERT INTO media(filename,mime_type,bytes,size_bytes) VALUES($1,$2,$3,$4) RETURNING id,filename,mime_type,size_bytes,created_at",
    [cleanText(req.file.originalname, 250), req.file.mimetype, req.file.buffer, req.file.size]
  );
  res.status(201).json(rows[0]);
});

app.get("/api/admin/media", requireAdmin, dbGuard, async (_req, res) => {
  const { rows } = await pool.query("SELECT id,filename,mime_type,size_bytes,created_at FROM media ORDER BY id DESC LIMIT 200");
  res.json(rows);
});

app.delete("/api/admin/media/:id", requireAdmin, dbGuard, async (req, res) => {
  await pool.query("DELETE FROM media WHERE id=$1", [req.params.id]);
  res.json({ ok: true });
});

app.get("/api/admin/projects", requireAdmin, dbGuard, async (_req, res) => {
  const { rows } = await pool.query(
    "SELECT id,title,category,description,image_id AS \"imageId\",sort_order AS \"sortOrder\",published,created_at AS \"createdAt\" FROM projects ORDER BY sort_order,id DESC"
  );
  res.json(rows);
});

app.post("/api/admin/projects", requireAdmin, dbGuard, async (req, res) => {
  const { rows } = await pool.query(
    `INSERT INTO projects(title,category,description,image_id,sort_order,published)
     VALUES($1,$2,$3,$4,$5,$6)
     RETURNING id`,
    [
      cleanText(req.body.title, 200),
      cleanText(req.body.category, 100) || "Событие",
      cleanText(req.body.description, 3000),
      req.body.imageId || null,
      Number(req.body.sortOrder || 100),
      req.body.published !== false,
    ]
  );
  res.status(201).json({ ok: true, id: rows[0].id });
});

app.put("/api/admin/projects/:id", requireAdmin, dbGuard, async (req, res) => {
  await pool.query(
    `UPDATE projects SET title=$1,category=$2,description=$3,image_id=$4,sort_order=$5,published=$6,updated_at=now() WHERE id=$7`,
    [
      cleanText(req.body.title, 200),
      cleanText(req.body.category, 100),
      cleanText(req.body.description, 3000),
      req.body.imageId || null,
      Number(req.body.sortOrder || 100),
      Boolean(req.body.published),
      req.params.id,
    ]
  );
  res.json({ ok: true });
});

app.delete("/api/admin/projects/:id", requireAdmin, dbGuard, async (req, res) => {
  await pool.query("DELETE FROM projects WHERE id=$1", [req.params.id]);
  res.json({ ok: true });
});

app.get("/api/admin/providers", requireAdmin, dbGuard, async (req, res) => {
  const status = cleanText(req.query.status, 30);
  const params = [];
  let where = "";
  if (status) {
    params.push(status);
    where = "WHERE status=$1";
  }
  const { rows } = await pool.query(
    `SELECT id,name,city,category,description,phone,email,website,social,image_id AS "imageId",status,featured,created_at AS "createdAt"
     FROM providers ${where} ORDER BY created_at DESC`,
    params
  );
  res.json(rows);
});

app.post("/api/admin/providers", requireAdmin, dbGuard, async (req, res) => {
  const { rows } = await pool.query(
    `INSERT INTO providers(name,city,category,description,phone,email,website,social,image_id,status,featured)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
    [
      cleanText(req.body.name,160), cleanText(req.body.city,120), cleanText(req.body.category,80),
      cleanText(req.body.description,3000), cleanText(req.body.phone,80), cleanText(req.body.email,160),
      cleanText(req.body.website,300), cleanText(req.body.social,300), req.body.imageId || null,
      ["pending","published","rejected"].includes(req.body.status) ? req.body.status : "published",
      Boolean(req.body.featured)
    ]
  );
  res.status(201).json({ ok:true,id:rows[0].id });
});

app.put("/api/admin/providers/:id", requireAdmin, dbGuard, async (req, res) => {
  const status = ["pending","published","rejected"].includes(req.body.status) ? req.body.status : "pending";
  await pool.query(
    `UPDATE providers SET name=$1,city=$2,category=$3,description=$4,phone=$5,email=$6,website=$7,social=$8,image_id=$9,status=$10,featured=$11,updated_at=now() WHERE id=$12`,
    [
      cleanText(req.body.name,160), cleanText(req.body.city,120), cleanText(req.body.category,80),
      cleanText(req.body.description,3000), cleanText(req.body.phone,80), cleanText(req.body.email,160),
      cleanText(req.body.website,300), cleanText(req.body.social,300), req.body.imageId || null,
      status, Boolean(req.body.featured), req.params.id
    ]
  );
  res.json({ ok:true });
});

app.delete("/api/admin/providers/:id", requireAdmin, dbGuard, async (req, res) => {
  await pool.query("DELETE FROM providers WHERE id=$1", [req.params.id]);
  res.json({ ok:true });
});


/* DekSad Bridge v1: stateless MCP, separate bearer token, scoped tools. */
const bridgeTools = [
  {name:"status",description:"Read DekSad service status",inputSchema:{type:"object",properties:{},additionalProperties:false}},
  {name:"get_content",description:"Read current site content and revision",inputSchema:{type:"object",properties:{},additionalProperties:false}},
  {name:"list_projects",description:"Read project list",inputSchema:{type:"object",properties:{},additionalProperties:false}},
  {name:"update_content",description:"Update selected existing content fields; automatically save previous revision. Requires current revision.",inputSchema:{type:"object",properties:{revision:{type:"string"},changes:{type:"object",additionalProperties:{type:"string"}}},required:["revision","changes"],additionalProperties:false}},
  {name:"list_revisions",description:"List recent content backups",inputSchema:{type:"object",properties:{},additionalProperties:false}},
  {name:"restore_content",description:"Restore a content backup after explicit confirmation; creates a new backup",inputSchema:{type:"object",properties:{id:{type:"string"},revision:{type:"string"}},required:["id","revision"],additionalProperties:false}}
];

const issuer=process.env.DEKSAD_OAUTH_ISSUER || "https://orumberi-onlyflora-bridge-a00b.twc1.net";
const resource=issuer+"/mcp";
const oauthScope="deksad.manage";
const digest=v=>crypto.createHash("sha256").update(v).digest("hex");
const randomToken=()=>crypto.randomBytes(32).toString("base64url");
function oauthLog(event, details={}) {
  console.info("[deksad-oauth]", JSON.stringify({event,...details}));
}
const oauthRequestTag=v=>typeof v==="string"&&/^[A-Za-z0-9_-]{43}$/.test(v)?digest(v).slice(0,12):null;
app.use((req,res,next)=>{
  if(req.path.startsWith("/oauth/")||req.path==="/mcp"){
    const started=Date.now();
    res.on("finish",()=>oauthLog("http",{method:req.method,path:req.path,status:res.statusCode,ms:Date.now()-started}));
  }
  next();
});

const allowedRedirect=v=>typeof v==="string" && /^https:\/\/chatgpt\.com\/(?:connector_platform_oauth_redirect|connector\/oauth\/[A-Za-z0-9_-]+)$/.test(v);
function oauthAvailable(req,res,next) {
  res.set("Cache-Control","no-store");
  if(!dbReady || !process.env.ADMIN_PASSWORD || !adminSecret()) return res.status(503).json({error:"temporarily_unavailable"});
  next();
}
const oauthBuckets=new Map();
function oauthLimit(req,res,next) {
  const key=req.ip;
  const now=Date.now();
  if(oauthBuckets.size>5000) for(const [k,v] of oauthBuckets) if(v.until<now) oauthBuckets.delete(k);
  if(oauthBuckets.size>10000 && !oauthBuckets.has(key)) return res.sendStatus(429);
  let b=oauthBuckets.get(key);
  if(!b || b.until<now) { b={until:now+60000,count:0};oauthBuckets.set(key,b); }
  if(++b.count>25) return res.sendStatus(429);
  next();
}
app.get(["/.well-known/oauth-protected-resource","/.well-known/oauth-protected-resource/mcp"],(_req,res)=>res.json({resource,authorization_servers:[issuer],scopes_supported:[oauthScope],bearer_methods_supported:["header"]}));
app.get("/.well-known/oauth-authorization-server",(_req,res)=>res.json({issuer,authorization_endpoint:issuer+"/oauth/authorize",token_endpoint:issuer+"/oauth/token",registration_endpoint:issuer+"/oauth/register",revocation_endpoint:issuer+"/oauth/revoke",response_types_supported:["code"],grant_types_supported:["authorization_code","refresh_token"],code_challenge_methods_supported:["S256"],token_endpoint_auth_methods_supported:["none"],scopes_supported:[oauthScope],authorization_response_iss_parameter_supported:true}));
app.post("/oauth/register",oauthLimit,oauthAvailable,async(req,res)=>{
  const b=req.body;
  if(!b || !Array.isArray(b.redirect_uris)||!b.redirect_uris.length||b.redirect_uris.length>3||!b.redirect_uris.every(allowedRedirect)||(b.token_endpoint_auth_method && b.token_endpoint_auth_method!=="none")) return res.status(400).json({error:"invalid_client_metadata"});
  const id=randomToken();
  await pool.query("INSERT INTO bridge_oauth_clients(id,redirects) VALUES($1,$2::jsonb)",[id,JSON.stringify(b.redirect_uris)]);
  res.status(201).json({client_id:id,redirect_uris:b.redirect_uris,token_endpoint_auth_method:"none",grant_types:["authorization_code","refresh_token"],response_types:["code"]});
});
const escapeHtml=v=>String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
app.get("/oauth/authorize",oauthLimit,oauthAvailable,async(req,res)=>{
  const q=req.query;
  if(typeof q.client_id!=="string"||!allowedRedirect(q.redirect_uri)||q.response_type!=="code"||q.code_challenge_method!=="S256"||typeof q.code_challenge!=="string"||!/^[A-Za-z0-9_-]{43}$/.test(q.code_challenge)||typeof q.state!=="string"||q.state.length>2048||(q.resource!==undefined && q.resource!==resource)||(q.scope && q.scope!==oauthScope)) return res.status(400).send("Invalid OAuth request");
  const {rows:[client]}=await pool.query("SELECT redirects FROM bridge_oauth_clients WHERE id=$1",[q.client_id]);
  if(!client||!client.redirects.includes(q.redirect_uri)) return res.status(400).send("Invalid OAuth client");
  const requestId=randomToken();
  await pool.query("INSERT INTO bridge_oauth_requests(id,data,expires) VALUES($1,$2::jsonb,now()+interval '10 minutes')",[digest(requestId),JSON.stringify({client_id:q.client_id,redirect_uri:q.redirect_uri,challenge:q.code_challenge,state:q.state})]);
  oauthLog("request_created",{tag:oauthRequestTag(requestId)});
  res.set("X-Frame-Options","DENY");
  res.set("Content-Security-Policy","default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://chatgpt.com; frame-ancestors 'none'; base-uri 'none'");
  res.set("Referrer-Policy","same-origin");
  res.type("html").send('<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>DekSad Bridge</title><style>body{background:#071a13;color:#eee;font:18px system-ui;max-width:420px;margin:12vh auto;padding:24px}input,button{box-sizing:border-box;width:100%;padding:14px;margin:10px 0;font:inherit}button{background:#dab46a;border:0;border-radius:8px}</style><h1>DekSad Bridge</h1><p>Разрешить ChatGPT читать и редактировать тексты сайта, просматривать проекты и восстанавливать резервные копии?</p><form method="post" action="/oauth/authorize"><input type="hidden" name="request" value="'+escapeHtml(requestId)+'"><input type="password" name="password" autocomplete="current-password" required placeholder="Пароль админки DekSad"><button name="decision" value="allow">Разрешить доступ</button><button name="decision" value="deny" formnovalidate>Отказать</button></form></html>');
});
app.post("/oauth/authorize",oauthLimit,oauthAvailable,async(req,res)=>{
  const b=req.body;
  if(!b || typeof b.request!=="string" || !/^[A-Za-z0-9_-]{43}$/.test(b.request) || (req.get("origin") && req.get("origin")!=="null" && req.get("origin")!==issuer)) return res.status(400).send("Invalid authorization request. Restart the connection.");
  const tag=oauthRequestTag(b.request);
  if(b.decision!=="deny" && (b.decision!=="allow"||typeof b.password!=="string"||!safeEqual(b.password,process.env.ADMIN_PASSWORD))) return res.status(401).send("Неверный пароль. Вернитесь назад и попробуйте снова.");
  const c=await pool.connect();
  try{
    await c.query("BEGIN");
    const {rows:[pending]}=await c.query("SELECT data,decision,completed_at,expires>now() AS active,COALESCE(completed_at>now()-interval '30 seconds',false) AS retryable FROM bridge_oauth_requests WHERE id=$1 FOR UPDATE",[digest(b.request)]);
    oauthLog("request_lookup",{tag,found:!!pending,active:pending?.active??false,retryable:pending?.retryable??false});
    if(!pending || !pending.active || (pending.completed_at && (!pending.retryable || pending.decision!==b.decision))){
      await c.query("ROLLBACK");return res.status(400).send("Expired authorization request. Restart the connection.");
    }
    const q=pending.data,u=new URL(q.redirect_uri);
    u.searchParams.set("state",q.state);u.searchParams.set("iss",issuer);
    if(b.decision==="deny") u.searchParams.set("error","access_denied");
    else {
      const code=crypto.createHmac("sha256",adminSecret()).update("deksad-oauth-code-v2:"+b.request).digest("base64url");
      if(!pending.completed_at) await c.query("INSERT INTO bridge_oauth_codes(id,data,expires) VALUES($1,$2::jsonb,now()+interval '2 minutes')",[digest(code),JSON.stringify(q)]);
      u.searchParams.set("code",code);
    }
    if(!pending.completed_at) await c.query("UPDATE bridge_oauth_requests SET completed_at=now(),decision=$2 WHERE id=$1",[digest(b.request),b.decision]);
    await c.query("COMMIT");
    oauthLog(pending.completed_at?"authorization_duplicate":"authorization_completed",{tag,decision:b.decision});
    return res.redirect(303,u.toString());
  }catch(e){await c.query("ROLLBACK");throw e;}finally{c.release();}
});
app.post("/oauth/token",oauthLimit,oauthAvailable,async(req,res)=>{
  const b=req.body;
  if(b?.grant_type==="refresh_token") return refreshOAuth(b,res);
  if(!b || b.grant_type!=="authorization_code"||typeof b.code!=="string"||typeof b.code_verifier!=="string"||!/^[A-Za-z0-9._~-]{43,128}$/.test(b.code_verifier)||(b.resource!==undefined&&b.resource!==resource)) return res.status(400).json({error:"invalid_request"});
  const c=await pool.connect();
  try{
    await c.query("BEGIN");
    const {rows:[row]}=await c.query("SELECT data FROM bridge_oauth_codes WHERE id=$1 AND expires>now() FOR UPDATE",[digest(b.code)]);
    const q=row?.data;
    if(!q||q.client_id!==b.client_id||q.redirect_uri!==b.redirect_uri||!safeEqual(q.challenge,crypto.createHash("sha256").update(b.code_verifier).digest("base64url"))) {await c.query("ROLLBACK");return res.status(400).json({error:"invalid_grant"});}
    const token=randomToken();
    await c.query("DELETE FROM bridge_oauth_codes WHERE id=$1",[digest(b.code)]);
    await c.query("INSERT INTO bridge_oauth_tokens(id,expires) VALUES($1,now()+interval '24 hours')",[digest(token)]);
    const refresh=randomToken();
    await c.query("INSERT INTO bridge_oauth_refresh(id,client_id,access_id,expires) VALUES($1,$2,$3,now()+interval '30 days')",[digest(refresh),q.client_id,digest(token)]);
    await c.query("COMMIT");
    oauthLog("token_issued");
    return res.json({access_token:token,refresh_token:refresh,token_type:"Bearer",expires_in:86400,scope:oauthScope});
  }catch(e){await c.query("ROLLBACK");throw e;}finally{c.release();}
});

async function refreshOAuth(b,res) {
  if(typeof b.refresh_token!=="string" || typeof b.client_id!=="string" || (b.resource!==undefined && b.resource!==resource) || (b.scope && b.scope!==oauthScope)) return res.status(400).json({error:"invalid_request"});
  const c=await pool.connect();
  try {
    await c.query("BEGIN");
    const {rows:[row]}=await c.query("DELETE FROM bridge_oauth_refresh WHERE id=$1 AND client_id=$2 AND expires>now() RETURNING access_id,expires",[digest(b.refresh_token),b.client_id]);
    if(!row){await c.query("ROLLBACK");return res.status(400).json({error:"invalid_grant"});}
    const token=randomToken(),refresh=randomToken();
    await c.query("DELETE FROM bridge_oauth_tokens WHERE id=$1",[row.access_id]);
    await c.query("INSERT INTO bridge_oauth_tokens(id,expires) VALUES($1,now()+interval '24 hours')",[digest(token)]);
    await c.query("INSERT INTO bridge_oauth_refresh(id,client_id,access_id,expires) VALUES($1,$2,$3,$4)",[digest(refresh),b.client_id,digest(token),row.expires]);
    await c.query("COMMIT");
    return res.json({access_token:token,refresh_token:refresh,token_type:"Bearer",expires_in:86400,scope:oauthScope});
  }catch(e){await c.query("ROLLBACK");throw e;}finally{c.release();}
}
app.post("/oauth/revoke",oauthLimit,oauthAvailable,async(req,res)=>{
  const b=req.body;
  if(!b || typeof b.token!=="string" || typeof b.client_id!=="string") return res.status(400).json({error:"invalid_request"});
  const c=await pool.connect();
  try {
    await c.query("BEGIN");
    const {rows}=await c.query("DELETE FROM bridge_oauth_refresh WHERE client_id=$1 AND (id=$2 OR access_id=$2) RETURNING access_id",[b.client_id,digest(b.token)]);
    for(const row of rows) await c.query("DELETE FROM bridge_oauth_tokens WHERE id=$1",[row.access_id]);
    await c.query("COMMIT");return res.sendStatus(200);
  }catch(e){await c.query("ROLLBACK");throw e;}finally{c.release();}
});
async function bridgeAuth(req,res,next) {
  res.set("Cache-Control","no-store");
  const match=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.get("authorization")||"");
  if(match && dbReady) {
    const {rows}=await pool.query("SELECT 1 FROM bridge_oauth_tokens WHERE id=$1 AND expires>now()",[digest(match[1])]);
    if(rows.length) return next();
  }
  res.set("WWW-Authenticate",'Bearer resource_metadata="'+issuer+'/.well-known/oauth-protected-resource/mcp", scope="'+oauthScope+'"');
  return res.status(401).json({error:"unauthorized"});
}

const str={type:"string"}, idSchema={type:"string",pattern:"^[1-9][0-9]{0,17}$"};
const projectFields={title:str,category:str,description:str,image_id:{anyOf:[idSchema,{type:"null"}]},sort_order:{type:"integer"},published:{type:"boolean"}};
const providerFields={name:str,city:str,category:str,description:str,phone:str,email:str,website:str,social:str,image_id:{anyOf:[idSchema,{type:"null"}]},status:{type:"string",enum:["pending","published","rejected"]},featured:{type:"boolean"}};
const designFields={background:str,accent:str,text:str,hero_image_id:{anyOf:[idSchema,{type:"null"}]},hero_desktop_image_id:{anyOf:[idSchema,{type:"null"}]},hero_mobile_image_id:{anyOf:[idSchema,{type:"null"}]},parallax:{type:"boolean"},hero_layout:{type:"string",enum:["split","photo"]}};
const serviceKeys=["weddings","floristry","decor","events"];
for(const key of serviceKeys){
 designFields["service_"+key+"_title"]=str;
 designFields["service_"+key+"_description"]=str;
 designFields["service_"+key+"_image_id"]={anyOf:[idSchema,{type:"null"}]};
}
const isServiceImage=k=>/^service_(weddings|floristry|decor|events)_image_id$/.test(k);
function tool(name,description,properties={},required=[],readOnly=false){
 return {name,description,inputSchema:{type:"object",properties,required,additionalProperties:false},annotations:{readOnlyHint:readOnly,destructiveHint:!readOnly,openWorldHint:false}};
}
const patchSchema=properties=>({type:"object",properties,additionalProperties:false,minProperties:1});
bridgeTools.push(
 tool("list_media","List uploaded photographs with IDs and public URLs",{},[],true),
 tool("upload_photo","Upload a JPEG, PNG or WebP photograph as base64 (maximum 1 MB decoded); returns media ID",{filename:str,base64:str},["filename","base64"]),
 tool("create_project","Create a draft portfolio project. Publish separately.",{fields:patchSchema(projectFields)},["fields"]),
 tool("update_project","Edit a project using its current revision. Saves backup.",{id:idSchema,revision:str,changes:patchSchema(projectFields)},["id","revision","changes"]),
 tool("list_providers","List organizer and provider records including moderation status",{},[],true),
 tool("create_provider","Create a pending provider record. Publish separately.",{fields:patchSchema(providerFields)},["fields"]),
 tool("update_provider","Edit or moderate an organizer using its current revision. Saves backup.",{id:idSchema,revision:str,changes:patchSchema(providerFields)},["id","revision","changes"]),
 tool("get_design","Read current theme settings and revision",{},[],true),
 tool("update_design","Change safe theme colors, hero photo, layout and parallax. Saves backup.",{revision:str,changes:patchSchema(designFields)},["revision","changes"]),
 tool("list_entity_backups","List project, provider and design backups",{},[],true),
 tool("restore_entity","Restore a project, provider or design backup after explicit confirmation",{backup_id:idSchema,revision:str},["backup_id","revision"])
);
const entityConfigs={
 projects:{fields:projectFields,required:"title",defaults:{category:"Событие",description:"",image_id:null,sort_order:100,published:false}},
 providers:{fields:providerFields,required:"name",defaults:{city:"",category:"Организатор",description:"",phone:"",email:"",website:"",social:"",image_id:null,status:"pending",featured:false}},
 bridge_design:{fields:designFields}
};
const validId=v=>typeof v==="string"&&/^[1-9][0-9]{0,17}$/.test(v);
function validatedPatch(entity,patch){
 if(!patch||typeof patch!=="object"||Array.isArray(patch)||!Object.keys(patch).length)throw Error("Invalid fields");
 const out={};
 for(const [k,v] of Object.entries(patch)){
  if(!Object.hasOwn(entityConfigs[entity].fields,k))throw Error("Invalid fields");
  if(["image_id","hero_image_id","hero_desktop_image_id","hero_mobile_image_id"].includes(k)||isServiceImage(k)){if(v!==null&&!validId(v))throw Error("Invalid image ID");}
  else if(["published","featured","parallax"].includes(k)){if(typeof v!=="boolean")throw Error("Invalid fields");}
  else if(k==="sort_order"){if(!Number.isInteger(v)||Math.abs(v)>100000)throw Error("Invalid fields");}
  else if(["background","accent","text"].includes(k)){if(typeof v!=="string"||!/^#[0-9a-fA-F]{6}$/.test(v))throw Error("Invalid color");}
  else if(k==="hero_layout"){if(!["split","photo"].includes(v))throw Error("Invalid fields");}
  else if(k==="status"){if(!["pending","published","rejected"].includes(v))throw Error("Invalid fields");}
  else {if(typeof v!=="string"||v.length>(k.startsWith("service_")?(k.endsWith("_description")?600:100):k==="description"?3000:300))throw Error("Invalid fields");if((["title","name"].includes(k)||/^service_.*_title$/.test(k))&&!v.trim())throw Error("Invalid fields");if(k==="website"&&v&&!/^https?:\/\//i.test(v))throw Error("Invalid website");if(k==="social"&&v&&!/^https?:\/\//i.test(v)&&!/^@[a-zA-Z0-9_.-]+$/.test(v))throw Error("Invalid website");}
  out[k]=v;
 }
 return out;
}
async function checkImage(c,patch){
 for(const k of ["image_id","hero_image_id","hero_desktop_image_id","hero_mobile_image_id",...serviceKeys.map(key=>"service_"+key+"_image_id")])if(patch[k]!=null && !(await c.query("SELECT 1 FROM media WHERE id=$1",[patch[k]])).rowCount)throw Error("Image not found");
}
async function createEntity(entity,fields){
 const cfg=entityConfigs[entity],patch=validatedPatch(entity,fields);
 if(!patch[cfg.required])throw Error("Invalid fields");
 if(entity==="projects")patch.published=false;else patch.status="pending";
 const data={...cfg.defaults,...patch},keys=Object.keys(data);
 await checkImage(pool,data);
 const {rows:[row]}=await pool.query("INSERT INTO "+entity+"("+keys.join(",")+") VALUES("+keys.map((_,i)=>"$"+(i+1)).join(",")+") RETURNING id::text,updated_at::text AS revision",Object.values(data));
 return row;
}
async function editEntity(entity,id,revision,changes,backupId){
 if(!Object.hasOwn(entityConfigs,entity)||!validId(id)||typeof revision!=="string")throw Error("Invalid fields");
 const c=await pool.connect();
 try{
  await c.query("BEGIN");
  const {rows:[current]}=await c.query("SELECT *,updated_at::text AS revision FROM "+entity+" WHERE id=$1 FOR UPDATE",[id]);
  if(!current)throw Error("Record not found");
  if(current.revision!==revision)throw Error("Revision conflict; read current content first");
  let patch;
  if(backupId){
   const {rows:[backup]}=await c.query("SELECT data FROM bridge_entity_history WHERE id=$1 AND entity=$2 AND entity_id=$3",[backupId,entity,id]);
   if(!backup)throw Error("Backup not found");
   patch=backup.data;
  }else patch=validatedPatch(entity,changes);
  await checkImage(c,patch);
  const old=entity==="bridge_design"?current.data:Object.fromEntries(Object.keys(entityConfigs[entity].fields).map(k=>[k,current[k]]));
  const {rows:[saved]}=await c.query("INSERT INTO bridge_entity_history(entity,entity_id,data) VALUES($1,$2,$3::jsonb) RETURNING id::text",[entity,id,JSON.stringify(old)]);
  let updated;
  if(entity==="bridge_design"){
   ({rows:[updated]}=await c.query("UPDATE bridge_design SET data=$1::jsonb,updated_at=clock_timestamp() WHERE id=1 RETURNING updated_at::text AS revision",[JSON.stringify(backupId?patch:{...current.data,...patch})]));
  }else{
   const keys=Object.keys(patch);
   ({rows:[updated]}=await c.query("UPDATE "+entity+" SET "+keys.map((k,i)=>k+"=$"+(i+1)).join(",")+",updated_at=clock_timestamp() WHERE id=$"+(keys.length+1)+" RETURNING updated_at::text AS revision",[...Object.values(patch),id]));
  }
  await c.query("COMMIT");return {ok:true,id,revision:updated.revision,backupId:saved.id};
 }catch(e){await c.query("ROLLBACK");throw e;}finally{c.release();}
}
async function extendedCall(name,args){
 if(name==="list_media")return (await pool.query("SELECT id::text,filename,mime_type,size_bytes,created_at FROM media ORDER BY id DESC LIMIT 200")).rows.map(x=>({...x,url:issuer+"/media/"+x.id}));
 if(name==="upload_photo"){
  if(typeof args.filename!=="string"||!args.filename.trim()||args.filename.length>250||typeof args.base64!=="string"||args.base64.length>1398104||!/^[A-Za-z0-9+/]+={0,2}$/.test(args.base64))throw Error("Invalid image");
  const bytes=Buffer.from(args.base64,"base64");
  if(!bytes.length||bytes.length>1048576||bytes.toString("base64")!==args.base64)throw Error("Invalid image");
  let mime;
  if(bytes.length>4&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255&&bytes.at(-2)===255&&bytes.at(-1)===217)mime="image/jpeg";
  else if(bytes.length>24&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))mime="image/png";
  else if(bytes.length>16&&bytes.toString("ascii",0,4)==="RIFF"&&bytes.toString("ascii",8,12)==="WEBP")mime="image/webp";
  else throw Error("Invalid image");
  const {rows:[row]}=await pool.query("INSERT INTO media(filename,mime_type,bytes,size_bytes) VALUES($1,$2,$3,$4) RETURNING id::text",[args.filename,mime,bytes,bytes.length]);
  return {...row,url:issuer+"/media/"+row.id};
 }
 if(name==="list_providers")return (await pool.query("SELECT *,updated_at::text AS revision FROM providers ORDER BY id DESC LIMIT 100")).rows;
 if(name==="create_project")return createEntity("projects",args.fields);
 if(name==="create_provider")return createEntity("providers",args.fields);
 if(name==="update_project")return editEntity("projects",args.id,args.revision,args.changes);
 if(name==="update_provider")return editEntity("providers",args.id,args.revision,args.changes);
 if(name==="get_design")return (await pool.query("SELECT data,updated_at::text AS revision FROM bridge_design WHERE id=1")).rows[0];
 if(name==="update_design")return editEntity("bridge_design","1",args.revision,args.changes);
 if(name==="list_entity_backups")return (await pool.query("SELECT id::text,entity,entity_id,created_at FROM bridge_entity_history ORDER BY id DESC LIMIT 100")).rows;
 if(name==="restore_entity"){
  if(!validId(args.backup_id))throw Error("Invalid backup ID");
  const {rows:[b]}=await pool.query("SELECT entity,entity_id FROM bridge_entity_history WHERE id=$1",[args.backup_id]);
  if(!b)throw Error("Backup not found");
  return editEntity(b.entity,b.entity_id,args.revision,null,args.backup_id);
 }
 throw Error("Unknown tool");
}

app.get("/api/admin/design",requireAdmin,dbGuard,async(_req,res)=>{
 res.set("Cache-Control","no-store");
 res.json(await extendedCall("get_design",{}));
});
app.put("/api/admin/design",requireAdmin,dbGuard,async(req,res)=>{
 try{
  const args=req.body||{};
  res.json(await extendedCall("update_design",{revision:args.revision,changes:args.changes}));
 }catch(e){
  const msg=e.message||"";
  if(msg==="Revision conflict; read current content first")return res.status(409).json({error:"Настройки изменились. Откройте раздел заново."});
  if(["Invalid fields","Invalid image ID","Invalid color","Image not found"].includes(msg))return res.status(400).json({error:"Проверьте выбранные настройки и фотографию."});
  console.error("Admin design update failed",e.message);
  res.status(500).json({error:"Не удалось сохранить дизайн"});
 }
});

app.get("/api/design",dbGuard,async(_req,res)=>{
 const {rows:[row]}=await pool.query("SELECT data FROM bridge_design WHERE id=1");
 res.json(row?.data||{});
});

async function bridgeCall(name,args) {
  if(name==="status") return {database:dbReady,adminConfigured:Boolean(process.env.ADMIN_PASSWORD && process.env.ADMIN_SECRET),version:"1.1.0"};
  if(!dbReady) throw new Error("Database unavailable");
  if(name==="get_content") {
    const {rows}=await pool.query("SELECT data,updated_at::text AS revision FROM site_content WHERE id=1");
    return rows[0];
  }
  if(name==="list_projects") return (await pool.query("SELECT id::text,title,category,description,image_id,published,sort_order,updated_at::text AS revision FROM projects ORDER BY id DESC LIMIT 100")).rows;
  if(name==="list_revisions") return (await pool.query("SELECT id::text,created_at FROM bridge_content_history ORDER BY id DESC LIMIT 50")).rows;
  if(!["update_content","restore_content"].includes(name)) return extendedCall(name,args);
  if(typeof args.revision!=="string") throw new Error("Current revision required");
  if(name==="update_content") {
    if(!args.changes || typeof args.changes!=="object" || Array.isArray(args.changes) || !Object.keys(args.changes).length) throw new Error("Changes required");
    for(const [key,val] of Object.entries(args.changes)) if(!Object.hasOwn(defaultContent,key)||typeof val!=="string"||val.length>6000) throw new Error("Invalid content field");
  }
  if(name==="restore_content" && (typeof args.id!=="string" || !/^\d+$/.test(args.id))) throw new Error("Invalid backup ID");
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    const {rows:[current]}=await client.query("SELECT data,updated_at::text AS revision FROM site_content WHERE id=1 FOR UPDATE");
    if(current.revision!==args.revision) throw new Error("Revision conflict; read current content first");
    let next;
    if(name==="restore_content") {
      const {rows:[backup]}=await client.query("SELECT data FROM bridge_content_history WHERE id=$1",[args.id]);
      if(!backup) throw new Error("Backup not found");
      next=backup.data;
    } else next={...current.data,...args.changes};
    const {rows:[saved]}=await client.query("INSERT INTO bridge_content_history(data) VALUES($1::jsonb) RETURNING id::text",[JSON.stringify(current.data)]);
    const {rows:[updated]}=await client.query("UPDATE site_content SET data=$1::jsonb,updated_at=clock_timestamp() WHERE id=1 RETURNING updated_at::text AS revision",[JSON.stringify(next)]);
    await client.query("COMMIT");
    return {ok:true,backupId:saved.id,revision:updated.revision};
  } catch(e) {await client.query("ROLLBACK");throw e;} finally {client.release();}
}
app.post("/mcp",bridgeAuth,async(req,res)=>{
  const origin=req.get("origin");
  if(origin && origin!=="https://chatgpt.com" && origin!=="https://chat.openai.com" && origin!==issuer) return res.sendStatus(403);
  const msg=req.body;
  if(!msg || msg.jsonrpc!=="2.0" || typeof msg.method!=="string" || Array.isArray(msg)) return res.status(400).json({jsonrpc:"2.0",id:null,error:{code:-32600,message:"Invalid request"}});
  if(msg.id===undefined) return res.sendStatus(202);
  const send=result=>res.json({jsonrpc:"2.0",id:msg.id,result});
  if(msg.method==="initialize") return send({protocolVersion:["2024-11-05","2025-03-26","2025-06-18"].includes(msg.params?.protocolVersion)?msg.params.protocolVersion:"2025-03-26",capabilities:{tools:{}},serverInfo:{name:"DekSad Bridge",version:"1.1.0"}});
  if(msg.method==="ping") return send({});
  if(msg.method==="tools/list") return send({tools:bridgeTools});
  if(msg.method==="tools/call") {
    try {const value=await bridgeCall(msg.params?.name,msg.params?.arguments||{});return send({content:[{type:"text",text:JSON.stringify(value)}]});}
    catch(e){const allowed=["Database unavailable","Unknown tool","Current revision required","Changes required","Invalid content field","Invalid backup ID","Revision conflict; read current content first","Backup not found","Invalid fields","Invalid image ID","Invalid color","Invalid website","Image not found","Invalid image","Record not found"];return send({isError:true,content:[{type:"text",text:allowed.includes(e.message)?e.message:"Bridge operation failed; check server logs"}]});}
  }
  return res.json({jsonrpc:"2.0",id:msg.id,error:{code:-32601,message:"Method not found"}});
});
app.get("/mcp",bridgeAuth,(_req,res)=>res.sendStatus(405));
app.delete("/mcp",bridgeAuth,(_req,res)=>res.sendStatus(405));

app.get("/admin", (_req, res) => res.sendFile(path.join(__dirname, "admin.html")));
app.get("/admin/", (_req, res) => res.sendFile(path.join(__dirname, "admin.html")));
app.use("/assets", express.static(path.join(__dirname, "assets"), { maxAge: "10m" }));
for (const filename of ["styles.css", "script.js", "robots.txt", "sitemap.xml"]) {
  app.get(`/${filename}`, (_req, res) => res.sendFile(path.join(__dirname, filename)));
}
app.get("/", (_req, res) => res.sendFile(path.join(__dirname, "index.html")));

app.use((err, _req, res, _next) => {
  console.error(err);
  if (err?.code === "LIMIT_FILE_SIZE") return res.status(413).json({ error: "file_too_large" });
  res.status(500).json({ error: "server_error", message: process.env.NODE_ENV === "production" ? undefined : err?.message });
});

app.listen(port, "0.0.0.0", () => {
  console.log(`DekSad listening on 0.0.0.0:${port}`);
  oauthLog("diagnostics_enabled",{version:"1.0.1-diag"});
  initDb();
});
