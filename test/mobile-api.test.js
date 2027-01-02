import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import express from "express";
import { createMobileApiRouter } from "../src/mobile-api.js";

let server;
let baseUrl;

const productHtml = `
  <script>
    window.product = { skus: {
      "12": {
        "id":"12","product_id":"34","sku":"A-12","available":true,"status":1,
        "count":6,"price":"1250.50",
        "features":{"nursery_sku1":"Садовый Лабиринт","plant_size_sku":"80–100 см · обхват 8–10 см","package_sku":"C5"}
      }
    }};
  </script>`;

before(async () => {
  process.env.EGOR_WEBASYST_TOKEN = "test-order-token";
  const app = express();
  const fetchImpl = async (url, options = {}) => {
    if (String(url).includes("shop.product.getInfo")) {
      return Response.json({ id: 34, status: 1, currency: "RUB", skus: [{ id: 12, available: 1, price: 1250.5, count: 6 }] });
    }
    if (String(url).includes("shop.order.add")) {
      assert.equal(options.headers.authorization, "Bearer test-order-token");
      const body = new URLSearchParams(options.body);
      assert.equal(body.get("items[0][sku_id]"), "12");
      assert.equal(body.get("items[0][quantity]"), "2");
      assert.equal(body.get("contact[firstname]"), "Иван");
      assert.equal(body.get("contact[phone]"), "+7 999 123-45-67");
      assert.equal(body.get("contact[address][0][data][city]"), "Химки");
      assert.match(body.get("comment"), /рассчитать после заказа/i);
      return Response.json({ id: 501, total: "2501.00" }, { status: 200 });
    }
    if (String(url).includes("/search/")) {
      return new Response('<article class="product-card">Спирея</article>', {
        status: 200,
        headers: { "content-type": "text/html" },
      });
    }
    return new Response(productHtml, {
      status: 200,
      headers: { "content-type": "text/html" },
    });
  };
  app.use("/mobile/api", createMobileApiRouter({ fetchImpl }));
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test("catalog proxy returns HTML with app CORS", async () => {
  const response = await fetch(`${baseUrl}/mobile/api/catalog?query=спирея`, {
    headers: { origin: "https://app.onlyflora.ru" },
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "https://app.onlyflora.ru");
  assert.match(await response.text(), /Спирея/);
});

test("offers endpoint extracts nursery, dimensions, price and stock", async () => {
  const response = await fetch(`${baseUrl}/mobile/api/offers`, {
    method: "POST",
    headers: {
      origin: "https://app.onlyflora.ru",
      "content-type": "application/json",
    },
    body: JSON.stringify({ name: "Клён", productUrl: "https://onlyflora.ru/klen/" }),
  });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.offers.length, 1);
  assert.deepEqual(data.offers[0], {
    productId: "34",
    skuId: "12",
    sku: "A-12",
    name: "Клён",
    productUrl: "https://onlyflora.ru/klen/",
    nursery: "Садовый Лабиринт",
    height: "80–100 см",
    girth: "8–10 см",
    container: "C5",
    priceKopecks: 125050,
    count: 6,
  });
});

test("order endpoint validates required customer fields", async () => {
  const response = await fetch(`${baseUrl}/mobile/api/orders`, {
    method: "POST",
    headers: {
      origin: "https://app.onlyflora.ru",
      "content-type": "application/json",
    },
    body: JSON.stringify({ items: [] }),
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /Обновите страницу/);
});

test("order endpoint names the cart item with an invalid SKU", async () => {
  const response = await fetch(`${baseUrl}/mobile/api/orders`, {
    method: "POST",
    headers: { origin: "https://app.onlyflora.ru", "content-type": "application/json" },
    body: JSON.stringify({
      requestId: "request_invalid_123456789", name: "Иван", phone: "+7 999 123-45-67",
      settlement: "Химки", address: "ул. Центральная, д. 10",
      items: [{ skuId: "SLB-2026-1", quantity: 1, name: "Бересклет европейский" }],
    }),
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /Бересклет европейский.*актуальным SKU/);
});

test("order endpoint creates a Webasyst order and is idempotent", async () => {
  const payload = {
    requestId: "request_1234567890abcdef",
    name: "Иван",
    phone: "+7 999 123-45-67",
    settlement: "Химки",
    address: "ул. Центральная, д. 10",
    email: "ivan@example.ru",
    comment: "Позвонить заранее",
    website: "",
    items: [{ productId: "34", skuId: "12", quantity: 2 }],
  };
  const request = () => fetch(`${baseUrl}/mobile/api/orders`, {
    method: "POST",
    headers: {
      origin: "https://app.onlyflora.ru",
      "content-type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  const first = await request();
  assert.equal(first.status, 201);
  assert.deepEqual(await first.json(), {
    ok: true,
    orderId: "501",
    total: 2501,
    currency: "RUB",
    deliveryPending: true,
  });
  const second = await request();
  assert.equal(second.status, 200);
  assert.equal((await second.json()).orderId, "501");
});

test("order endpoint rejects non-app origins", async () => {
  const response = await fetch(`${baseUrl}/mobile/api/orders`, {
    method: "POST",
    headers: { origin: "https://example.com", "content-type": "application/json" },
    body: JSON.stringify({}),
  });
  assert.equal(response.status, 403);
});
