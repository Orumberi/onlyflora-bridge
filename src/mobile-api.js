import express from "express";
import { rateLimit } from "express-rate-limit";
import { config } from "./config.js";
import { toWebasystForm } from "./webasyst.js";
import checkoutValidation from "./mobile-checkout-validation.cjs";
import { openRuntimeSecurityStore } from "./security-store.js";

const ONLYFLORA = "https://onlyflora.ru";
const APP_ORIGIN = "https://app.onlyflora.ru";
const SITES_ORIGIN = "https://onlyflora-mobile.silver-tapir-1656.chatgpt.site";
const ALLOWED_APP_ORIGINS = new Set([APP_ORIGIN, SITES_ORIGIN]);
const ORDER_TOKEN = () => String(process.env.MOBILE_ORDER_WEBASYST_TOKEN || process.env.EGOR_WEBASYST_TOKEN || "").trim();

function setCors(req, res, next) {
  const origin = req.get("origin");
  if (ALLOWED_APP_ORIGINS.has(origin)) {
    res.set({
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "86400",
      "Cross-Origin-Resource-Policy": "cross-origin",
      Vary: "Origin",
    });
  }
  if (req.method === "OPTIONS") {
    res.sendStatus(204);
    return;
  }
  next();
}

function cleanText(value, maxLength) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

function strictInteger(value) {
  if (typeof value !== "number" && (typeof value !== "string" || !/^\d+$/.test(value))) return NaN;
  return Number(value);
}

export function validateOrder(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "Некорректный заказ." };
  const name = cleanText(body?.name, 80);
  const phone = cleanText(body?.phone, 32);
  const phoneDigits = phone.replace(/\D/g, "");
  const settlement = cleanText(body?.settlement, 100);
  const address = cleanText(body?.address, 200);
  const email = cleanText(body?.email, 160).toLowerCase();
  const comment = cleanText(body?.comment, 1000);
  const requestId = typeof body.requestId === "string" ? body.requestId : "";
  const honeypot = cleanText(body?.website, 200);
  const sourceItems = Array.isArray(body?.items) ? body.items : [];

  if (typeof body.comment !== "undefined" && (typeof body.comment !== "string" || body.comment.length > 1000 || /[<>]/.test(body.comment))) return { error: "Комментарий содержит недопустимые символы или слишком длинный." };
  if (honeypot) return { error: "Не удалось оформить заказ." };
  if (!/^[a-zA-Z0-9_-]{16,80}$/.test(requestId)) return { error: "Обновите страницу и повторите заказ." };
  const fieldErrors = checkoutValidation.validate(body);
  if (Object.keys(fieldErrors).length) return { error: Object.values(fieldErrors)[0], fieldErrors };
  if (sourceItems.length < 1 || sourceItems.length > 30) return { error: "В заказе должно быть от 1 до 30 позиций." };

  const items = sourceItems.map((item) => ({
    sku_id: strictInteger(item?.skuId),
    product_id: strictInteger(item?.productId),
    quantity: strictInteger(item?.quantity),
    name: cleanText(item?.name, 180) || "без названия",
  }));
  const invalidItem = items.find((item) => !Number.isSafeInteger(item.sku_id) || item.sku_id < 1 ||
    !Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > 999 ||
    !Number.isSafeInteger(item.product_id) || item.product_id < 1);
  if (invalidItem) {
    return { error: `Позиция «${invalidItem.name}» не связана с актуальным SKU. Удалите её из корзины и добавьте заново.` };
  }

  if (new Set(items.map(item => item.sku_id)).size !== items.length) {
    return { error: "Одинаковый товар указан несколько раз. Объедините позиции в корзине." };
  }

  const webasystItems = items.map(({ sku_id, product_id, quantity }) => ({ sku_id, product_id, quantity }));

  return {
    value: { name, phone, phoneDigits, settlement, address, email, comment, requestId, items: webasystItems },
  };
}

// Verify current public product and actual SKU membership on the server before writing.
export async function verifyOrderItems(fetchImpl, order) {
  const token = String(process.env.EGOR_WEBASYST_TOKEN || ORDER_TOKEN()).trim();
  const fail = (status, message) => Object.assign(new Error(message), { status });
  const ids = [...new Set(order.items.map(item => item.product_id))];
  const signal = AbortSignal.timeout(20000);
  const products = new Map();
  for (let i=0; i<ids.length; i+=4) {
    await Promise.all(ids.slice(i,i+4).map(async id => {
      const url = new URL(`${config.webasyst.accountUrl}/api.php/shop.product.getInfo`);
      url.search = new URLSearchParams({ id: String(id), format: "json" }).toString();
      const response = await fetchImpl(url, { headers: { authorization: `Bearer ${token}`, accept: "application/json" },
        signal, redirect: "error" });
      if (!response.ok) throw fail(502, "Не удалось проверить актуальность товара.");
      const product = await response.json();
      if (product?.error || String(product?.id) !== String(id)) throw fail(409, "Товар больше недоступен.");
      products.set(id, product);
    }));
  }
  for (const item of order.items) {
    const product = products.get(item.product_id);
    const sku = Object.values(product.skus || {}).find(row => String(row.id) === String(item.sku_id));
    const active = value => value === true || String(value) === "1";
    if (!active(product.status) || product.currency !== "RUB" || !sku || !active(sku.available) ||
      !active(sku.status ?? 1) || !Number.isFinite(Number(sku.price)) || Number(sku.price) <= 0 ||
      (sku.count !== null && (sku.count === undefined || !Number.isFinite(Number(sku.count)) || Number(sku.count) < item.quantity))) {
      throw fail(409, "Товар или выбранное количество больше недоступны. Обновите корзину.");
    }
    const min = Number(sku.order_count_min ?? product.order_count_min ?? 1);
    const step = Number(sku.order_count_step ?? product.order_count_step ?? 1);
    if (!Number.isSafeInteger(min) || min<1 || !Number.isSafeInteger(step) || step<1 ||
      item.quantity < min || (item.quantity-min)%step !== 0 ||
      Number(product.count_denominator ?? 1) !== 1 || Number(product.order_multiplicity_factor ?? 1) !== 1) {
      throw fail(409, "Количество не соответствует условиям продажи. Обновите корзину.");
    }
  }
}

async function createWebasystOrder(fetchImpl, order) {
  const token = ORDER_TOKEN();
  if (!token) {
    const error = new Error("Оформление временно недоступно.");
    error.status = 503;
    throw error;
  }

  const endpoint = new URL(`${config.webasyst.accountUrl}/api.php/shop.order.add`);
  endpoint.searchParams.set("format", "json");
  const addressValue = `${order.settlement}, ${order.address}`;
  const body = toWebasystForm({
    items: order.items.map(({sku_id, quantity}) => ({sku_id, quantity})),
    contact: {
      firstname: order.name,
      phone: order.phone,
      ...(order.email ? { email: order.email } : {}),
      address: [{
        ext: "shipping",
        value: addressValue,
        data: { country: "rus", city: order.settlement, street: order.address },
      }],
    },
    comment: [
      order.comment,
      `Населённый пункт: ${order.settlement}`,
      `Адрес: ${order.address}`,
      "Доставка: рассчитать после заказа по объёму растений и месту питомника.",
      "Источник: OnlyFlora Mobile",
    ].filter(Boolean).join("\n"),
    params: {
      shipping_name: "Рассчитать после заказа",
      storefront: "app.onlyflora.ru",
      app_request_id: order.requestId,
    },
  });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25_000);
  try {
    const response = await fetchImpl(endpoint, {
      method: "POST",
      redirect: "error",
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/json",
        "content-type": "application/x-www-form-urlencoded; charset=UTF-8",
      },
      body: body.toString(),
      signal: controller.signal,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data || data.error) {
      const error = new Error("Не удалось создать заказ. Попробуйте ещё раз.");
      error.status = response.status >= 400 && response.status < 500 ? 502 : response.status || 502;
      throw error;
    }
    const orderId = data.id ?? data.order_id ?? data.order?.id;
    if (!orderId) {
      const error = new Error("Сервер не подтвердил создание заказа.");
      error.status = 502;
      throw error;
    }
    return {
      ok: true,
      orderId: String(orderId),
      total: Number(data.total ?? data.order?.total ?? 0) || null,
      currency: "RUB",
      deliveryPending: true,
    };
  } catch (error) {
    if (error?.name === "AbortError") {
      const timeoutError = new Error("Сервер отвечает слишком долго. Корзина сохранена.");
      timeoutError.status = 504;
      throw timeoutError;
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function balancedObject(source, marker) {
  const markerIndex = source.search(marker);
  if (markerIndex < 0) return null;
  const start = source.indexOf("{", markerIndex);
  if (start < 0) return null;
  let depth = 0;
  let quoted = false;
  let escaped = false;
  for (let index = start; index < source.length; index += 1) {
    const character = source[index];
    if (quoted) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === '"') quoted = false;
      continue;
    }
    if (character === '"') quoted = true;
    else if (character === "{") depth += 1;
    else if (character === "}" && --depth === 0) return source.slice(start, index + 1);
  }
  return null;
}

function splitSize(value) {
  const text = String(value || "").trim();
  const match = text.match(/^(.*?)\s*[·•]\s*обхват\s+(.+)$/i);
  return match
    ? { height: match[1].trim(), girth: match[2].trim() }
    : { height: text, girth: "" };
}

async function readProductOffers(fetchImpl, productUrl, name) {
  const source = new URL(String(productUrl || ""), ONLYFLORA);
  if (source.origin !== ONLYFLORA || !source.pathname || source.pathname === "/") {
    const error = new Error("Некорректная ссылка на товар.");
    error.status = 400;
    throw error;
  }
  const response = await fetchImpl(source, {
    headers: { accept: "text/html" },
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error("Карточка товара временно недоступна.");
  const html = await response.text();
  const skuJson = balancedObject(html.slice(0, 2_500_000), /skus\s*:\s*\{/);
  if (!skuJson) throw new Error("В карточке товара не найдены предложения.");

  const skus = JSON.parse(skuJson);
  const offers = Object.values(skus)
    .filter((sku) => {
      const available = !(sku.available === false || sku.available === 0 || sku.available === "0");
      const active = !(sku.status === false || sku.status === 0 || sku.status === "0");
      const inStock = !(sku.count === 0 || sku.count === "0");
      return available && active && inStock;
    })
    .map((sku) => {
      const size = splitSize(sku.features?.plant_size_sku);
      const count = sku.count === null || typeof sku.count === "undefined"
        ? null
        : Math.max(0, Math.floor(Number(sku.count)));
      return {
        productId: String(sku.product_id || ""),
        skuId: String(sku.id || ""),
        sku: String(sku.sku || ""),
        name,
        productUrl: source.toString(),
        nursery: String(sku.features?.nursery_sku1 || "Питомник"),
        height: size.height,
        girth: size.girth,
        container: String(sku.features?.package_sku || ""),
        priceKopecks: Math.round(Number(sku.price || sku.primary_price || 0) * 100),
        count,
      };
    })
    .filter((offer) => offer.productId && offer.skuId && offer.priceKopecks > 0)
    .sort((left, right) => left.priceKopecks - right.priceKopecks || left.skuId.localeCompare(right.skuId));

  return {
    offers,
    checkedAt: new Date().toISOString(),
    searchComplete: true,
    source: "onlyflora-product-card",
  };
}

export function createMobileApiRouter({ fetchImpl = fetch, securityStore } = {}) {
  const orders = securityStore || openRuntimeSecurityStore({ secret: process.env.SECURITY_HMAC_SECRET || config.authSecret, test:fetchImpl !== fetch });
  const router = express.Router();
  router.use(setCors);
  router.use(rateLimit({
    windowMs: 60_000,
    limit: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Слишком много запросов. Попробуйте через минуту." },
  }));

  router.get("/health", async (_req, res) => {
    let securityReady = orders.configured !== false;
    if (securityReady && orders.ping) { try { securityReady = await orders.ping(); } catch { securityReady = false; } }
    res.json({ ok: true, service: "onlyflora-mobile-api", ordersReady: Boolean(ORDER_TOKEN()) && securityReady, securityReady });
  });

  router.get("/catalog", async (req, res) => {
    const query = String(req.query.query || "").trim();
    if (query.length < 2 || query.length > 100) {
      res.status(400).json({ error: "Введите от 2 до 100 символов." });
      return;
    }
    try {
      const body = new URLSearchParams({ query });
      const endpoint = `${ONLYFLORA}/search/?query=${encodeURIComponent(query)}&ajax=1`;
      const response = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded; charset=UTF-8",
          "x-requested-with": "XMLHttpRequest",
          accept: "text/html",
        },
        body,
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) throw new Error("upstream_catalog_error");
      res.set("Cache-Control", "no-store").type("html").send(await response.text());
    } catch {
      res.status(502).json({ error: "Каталог временно недоступен." });
    }
  });

  router.post("/offers", express.json({ limit: "256kb" }), async (req, res) => {
    const name = String(req.body?.name || "").trim();
    if (name.length < 2 || name.length > 160) {
      res.status(400).json({ error: "Некорректное название товара." });
      return;
    }
    try {
      res.set("Cache-Control", "no-store").json(
        await readProductOffers(fetchImpl, req.body?.productUrl, name)
      );
    } catch (error) {
      const status = error.name === "TimeoutError" ? 504 : error.status || 502;
      res.status(status).json({
        error: status === 504
          ? "Каталог отвечает слишком долго."
          : error.message || "Не удалось получить предложения товара.",
      });
    }
  });

  const orderLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Слишком много попыток оформления. Попробуйте позже." },
  });

  router.post("/orders", orderLimiter, express.json({ limit: "128kb" }), async (req, res) => {
    if (!ALLOWED_APP_ORIGINS.has(req.get("origin"))) {
      res.status(403).json({ error: "Оформление доступно только в приложении OnlyFlora." });
      return;
    }
    const parsed = validateOrder(req.body);
    if (parsed.error) {
      res.status(400).json({ error: parsed.error, ...(parsed.fieldErrors ? { fieldErrors: parsed.fieldErrors } : {}) });
      return;
    }
    if (!ORDER_TOKEN()) {
      res.status(503).json({ error: "Оформление временно недоступно." });
      return;
    }
    res.set("Cache-Control", "no-store");
    let reservation;
    let writeStarted = false;
    try {
      reservation = await orders.reserve(parsed.value);
      if (reservation.state === "done") return res.json(reservation.result);
      if (reservation.state === "limited") return res.status(429).json({ error: "Слишком много заявок. Попробуйте позже." });
      if (reservation.state !== "new") return res.status(409).json({
        error: reservation.state === "conflict" ? "Данные заказа изменились. Обновите оформление."
          : "Этот или похожий заказ уже отправлен либо ожидает подтверждения. Не создавайте повтор; проверьте статус у OnlyFlora.",
      });
      await verifyOrderItems(fetchImpl, parsed.value);
      writeStarted = true;
      const result = await createWebasystOrder(fetchImpl, parsed.value);
      await orders.complete(reservation.id, result);
      res.status(201).json(result);
    } catch (error) {
      if (reservation?.state === "new") {
        // An upstream error or timeout may have happened after the order was created.
        // Do not automatically retry a non-idempotent Webasyst operation.
        try { if (writeStarted) await orders.uncertain(reservation.id); else await orders.release(reservation.id); } catch { /* pending record still blocks repeats */ }
      }
      console.error("Mobile order creation failed", { name: error?.name, status: error?.status });
      res.status(error?.status || 502).json({
        error: writeStarted ? "Статус заказа не подтверждён. Корзина сохранена. Проверьте заказ у OnlyFlora перед повторной отправкой."
          : error?.status === 409 ? error.message : "Не удалось проверить заказ. Корзина сохранена.",
      });
    }
  });

  return router;
}
