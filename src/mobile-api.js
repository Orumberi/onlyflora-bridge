import express from "express";
import { rateLimit } from "express-rate-limit";
import { config } from "./config.js";
import { toWebasystForm } from "./webasyst.js";

const ONLYFLORA = "https://onlyflora.ru";
const APP_ORIGIN = "https://app.onlyflora.ru";
const SITES_ORIGIN = "https://onlyflora-mobile.silver-tapir-1656.chatgpt.site";
const ALLOWED_APP_ORIGINS = new Set([APP_ORIGIN, SITES_ORIGIN]);
const ORDER_TOKEN = () => String(process.env.EGOR_WEBASYST_TOKEN || "").trim();
const ORDER_REQUEST_TTL_MS = 24 * 60 * 60 * 1000;
const completedOrders = new Map();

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

function positiveInteger(value) {
  const text = String(value ?? "").trim();
  if (!/^\d+$/.test(text)) return NaN;
  const number = Number(text);
  return Number.isSafeInteger(number) && number > 0 ? number : NaN;
}

async function validateOrder(body, fetchImpl) {
  const name = cleanText(body?.name, 80);
  const phone = cleanText(body?.phone, 32);
  const phoneDigits = phone.replace(/\D/g, "");
  const settlement = cleanText(body?.settlement, 100);
  const address = cleanText(body?.address, 200);
  const email = cleanText(body?.email, 160).toLowerCase();
  const comment = cleanText(body?.comment, 1000);
  const requestId = cleanText(body?.requestId, 80);
  const honeypot = cleanText(body?.website, 200);
  const sourceItems = Array.isArray(body?.items) ? body.items : [];

  if (honeypot) return { error: "Не удалось оформить заказ." };
  if (!/^[a-zA-Z0-9_-]{16,80}$/.test(requestId)) return { error: "Обновите страницу и повторите заказ." };
  if (name.length < 2) return { error: "Укажите имя." };
  if (phoneDigits.length < 10 || phoneDigits.length > 15) return { error: "Укажите корректный телефон." };
  if (settlement.length < 2) return { error: "Укажите населённый пункт." };
  if (address.length < 5) return { error: "Укажите адрес доставки." };
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Проверьте адрес электронной почты." };
  if (sourceItems.length < 1 || sourceItems.length > 30) return { error: "В заказе должно быть от 1 до 30 позиций." };

  const webasystItems = [];
  for (const item of sourceItems) {
    const quantity = positiveInteger(item?.quantity);
    let sku_id = positiveInteger(item?.skuId);
    const itemName = cleanText(item?.name, 180) || "без названия";
    if (!Number.isSafeInteger(quantity) || quantity > 999) {
      return { error: `Проверьте количество позиции «${itemName}».` };
    }
    // A nursery's article code is not a Webasyst numeric SKU ID.
    // Resolve only against the exact product card and an unambiguous live offer.
    if (!Number.isSafeInteger(sku_id) && item?.productUrl) {
      const code = String(item?.skuId ?? "").trim();
      if (code && code.length <= 160) {
        try {
          const { offers } = await readProductOffers(fetchImpl, item.productUrl, itemName);
          const productId = positiveInteger(item?.productId);
          const matches = offers.filter(offer =>
            offer.sku === code &&
            (!Number.isSafeInteger(productId) || positiveInteger(offer.productId) === productId) &&
            (offer.count === null || offer.count >= quantity)
          );
          if (matches.length === 1) sku_id = positiveInteger(matches[0].skuId);
        } catch {
          // No guessing or automatic substitution when the live offer is unavailable.
        }
      }
    }
    if (!Number.isSafeInteger(sku_id)) {
      return { error: `Позиция «${itemName}» не связана с актуальным SKU. Удалите её из корзины и добавьте заново.` };
    }
    webasystItems.push({ sku_id, quantity });
  }

  return {
    value: { name, phone, phoneDigits, settlement, address, email, comment, requestId, items: webasystItems },
  };
}

function pruneCompletedOrders(now = Date.now()) {
  for (const [requestId, entry] of completedOrders) {
    if (now - entry.createdAt > ORDER_REQUEST_TTL_MS) completedOrders.delete(requestId);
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
    items: order.items,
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

export function createMobileApiRouter({ fetchImpl = fetch } = {}) {
  const router = express.Router();
  router.use(setCors);
  router.use(rateLimit({
    windowMs: 60_000,
    limit: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Слишком много запросов. Попробуйте через минуту." },
  }));

  router.get("/health", (_req, res) => {
    res.json({ ok: true, service: "onlyflora-mobile-api", ordersReady: Boolean(ORDER_TOKEN()) });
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
    const parsed = await validateOrder(req.body, fetchImpl);
    if (parsed.error) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    pruneCompletedOrders();
    const previous = completedOrders.get(parsed.value.requestId);
    if (previous) {
      res.set("Cache-Control", "no-store").json(previous.result);
      return;
    }
    try {
      const result = await createWebasystOrder(fetchImpl, parsed.value);
      completedOrders.set(parsed.value.requestId, { createdAt: Date.now(), result });
      res.status(201).set("Cache-Control", "no-store").json(result);
    } catch (error) {
      console.error("Mobile order creation failed", {
        name: error?.name,
        message: error?.message,
        status: error?.status,
      });
      res.status(error?.status || 502).json({
        error: error?.message || "Не удалось создать заказ. Корзина сохранена.",
      });
    }
  });

  return router;
}
