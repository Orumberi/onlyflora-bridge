import express from "express";
import { rateLimit } from "express-rate-limit";
import { fileURLToPath } from "node:url";
import { planSchema, parseText } from "./schema.js";
import { recognizePhoto, validatePhoto } from "./vision.js";
import { config } from "../src/config.js";
import { configuredLimit, openRuntimeSecurityStore } from "../src/security-store.js";
import { buildPlan, offersForName } from "./catalog.js";
import { EgorCatalog } from "./search.js";

export function createEgorRouter({ env = process.env, catalog, recognize = recognizePhoto, securityStore } = {}) {
  const router = express.Router();
  const enabled = env.EGOR_ENABLED === "true";
  const catalogClient = catalog || new EgorCatalog({ accountUrl: env.WEBASYST_ACCOUNT_URL || "https://onlyflora.ru", token: env.EGOR_WEBASYST_TOKEN });
  const ready = enabled && Boolean(catalog || env.EGOR_WEBASYST_TOKEN);
  const timewebPhotoReady = Boolean(env.EGOR_TIMEWEB_AI_KEY);
  const openaiPhotoReady = Boolean(env.EGOR_OPENAI_KEY && env.EGOR_OPENAI_MODEL);
  const dailyPhotoLimit = configuredLimit(env.EGOR_PHOTO_DAILY_LIMIT, 60, 1000);
  const photoReady = (timewebPhotoReady || openaiPhotoReady) && dailyPhotoLimit > 0;
  const photoProvider = timewebPhotoReady ? "timeweb" : openaiPhotoReady ? "openai" : "none";
  const photoOptions = timewebPhotoReady
    ? { apiKey: env.EGOR_TIMEWEB_AI_KEY, model: env.EGOR_TIMEWEB_AI_MODEL || "openai/gpt-4.1-mini", provider: "timeweb" }
    : { apiKey: env.EGOR_OPENAI_KEY, model: env.EGOR_OPENAI_MODEL, provider: "openai" };
  const photoBudget = securityStore || openRuntimeSecurityStore({env,secret: env.SECURITY_HMAC_SECRET || config.authSecret,test:env !== process.env });
  let busy = false;
  const publicDir = fileURLToPath(new URL("./public/", import.meta.url));
  router.use((_req, res, next) => {
    res.set({ "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors https://onlyflora.ru https://onlyflora.webasyst.cloud; object-src 'none'; base-uri 'none'" });
    if (["/widget.js", "/theme.js", "/theme.css"].includes(_req.path) || _req.path.startsWith("/assets/")) {
      res.set("Cross-Origin-Resource-Policy", "cross-origin");
      res.set("Access-Control-Allow-Origin", "*");
    }
    // The assistant is framed by Only Test; CSP restricts the permitted parents.
    res.removeHeader("X-Frame-Options"); next();
  });
  const apiOrigins = new Set([
    "https://app.onlyflora.ru",
    "https://onlyflora-mobile.silver-tapir-1656.chatgpt.site"
  ]);
  router.use("/api", (req, res, next) => {
    const origin = req.get("origin");
    if (origin && apiOrigins.has(origin)) {
      res.set("Access-Control-Allow-Origin", origin);
      res.vary("Origin");
      res.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      res.set("Access-Control-Allow-Headers", "content-type");
      res.set("Cross-Origin-Resource-Policy", "cross-origin");
    }
    if (req.method === "OPTIONS") return res.sendStatus(204);
    next();
  });
  router.get("/status", (_req, res) => res.json({ ready, textReady: true, photoReady: ready && photoReady && photoBudget.configured !== false, photoProvider, preview: true }));
  router.use("/api", rateLimit({ windowMs: 60000, limit: 10, standardHeaders: true, legacyHeaders: false,
    message: { error: "Слишком много запросов. Попробуйте через минуту." } }));
  router.use("/api", express.json({ limit: "8mb" }));
  // Deterministic text parsing needs no catalog or external AI and stays useful
  // while the read-only Shop-Script credential is being configured.
  router.post("/api/parse", (req, res) => {
    const text = req.body?.text;
    if (typeof text !== "string" || !text.trim() || text.length > 10000) return res.status(400).json({ error: "Введите список до 10 000 символов." });
    res.json(parseText(text));
  });
  router.use("/api", (req, res, next) => {
    if (!ready) return res.status(503).json({ error: "Тестовый помощник ещё не подключён к каталогу." });
    next();
  });
  router.use("/api/extract", rateLimit({ windowMs: 10*60*1000, limit: 5, skip: req => !req.body?.image,
    standardHeaders: true, legacyHeaders: false, message: { error: "Слишком много фото. Попробуйте позже или вставьте текст." } }));
  router.use("/api", (req, res, next) => {
    if (busy) return res.status(429).json({ error: "Егор завершает другой подбор. Повторите чуть позже." });
    busy = true;
    // Release on completed work, not socket close: disconnect must not bypass the lock.
    res.locals.release = () => { busy = false; }; next();
  });
  router.post("/api/extract", async (req, res, next) => {
    try {
      if (req.body?.image) {
        if (!photoReady) return res.status(503).json({ error: "Распознавание фото временно недоступно. Вставьте список текстом." });
        validatePhoto(req.body.image);
        // Fixed global limit, not dependent on IP addresses or forged Origin headers.
        // Each recognition makes at most two upstream calls, including a model fallback.
        if (!await photoBudget.consume("egor-photo", dailyPhotoLimit, 24*60*60*1000)) {
          return res.status(429).json({ error: "Дневной лимит распознавания фото исчерпан. Вставьте список текстом." });
        }
        res.json(await recognize(req.body.image, photoOptions));
      } else {
        const text = req.body?.text;
        if (typeof text !== "string" || !text.trim() || text.length > 10000) return res.status(400).json({ error: "Введите список до 10 000 символов." });
        res.json(parseText(text));
      }
    } catch (error) { next(error); }
    finally { res.locals.release(); }
  });
  router.post("/api/offers", async (req, res, next) => {
    try {
      const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
      if (name.length < 2 || name.length > 160) return res.status(400).json({ error: "Некорректное название товара." });
      const found = await catalogClient.find([{ name, quantity: 1, height: "", age: "", girth: "", container: "" }]);
      res.json({ offers: offersForName(name, found.products), checkedAt: found.checkedAt, searchComplete: found.complete });
    } catch (error) { next(error); }
    finally { res.locals.release(); }
  });
  router.post("/api/plan", async (req, res, next) => {
    try {
      const parsed = planSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Проверьте названия, положительные целые количества и подтвердите список (до 30 строк)." });
      const { lines, strategy } = parsed.data;
      const found = await catalogClient.find(lines);
      res.json(buildPlan(lines, found.products, { strategy, complete: found.complete, checkedAt: found.checkedAt }));
    } catch (error) { next(error); }
    finally { res.locals.release(); }
  });
  router.use("/api", (_req, res) => { res.locals.release?.(); res.status(404).json({ error: "Метод не найден." }); });
  router.use(express.static(publicDir, { index: "index.html", dotfiles: "deny" }));
  router.use((error, _req, res, _next) => {
    // Deliberately do not log user photos, lists, upstream errors or credentials.
    const status = error.type === "entity.too.large" ? 413 : error.status || 500;
    res.status(status).json({ error: status === 413 ? "Файл слишком большой." : error.type === "entity.parse.failed" ? "Некорректный запрос." : status === 500 ? "Не удалось выполнить подбор. Попробуйте ещё раз." : error.message });
  });
  return router;
}
