import assert from "node:assert/strict";
import test from "node:test";

import { WebasystClient, toWebasystForm } from "../src/webasyst.js";

test("toWebasystForm serializes nested Webasyst arrays", () => {
  const form = toWebasystForm({
    name: "Геодезическая съёмка",
    categories: [10, 20],
    skus: [{ name: "Базовая цена", price: 1500, available: true }],
    params: { price_from: 1, onlyflora_kind: "service" },
  });

  assert.equal(form.get("name"), "Геодезическая съёмка");
  assert.equal(form.get("categories[0]"), "10");
  assert.equal(form.get("categories[1]"), "20");
  assert.equal(form.get("skus[0][name]"), "Базовая цена");
  assert.equal(form.get("skus[0][available]"), "1");
  assert.equal(form.get("params[price_from]"), "1");
});

test("WebasystClient sends access token in Authorization header", async () => {
  let captured;
  const client = new WebasystClient({
    accessToken: "test-token",
    accountUrl: "https://example.webasyst.cloud",
    fetchImpl: async (url, options) => {
      captured = { url: String(url), options };
      return new Response(JSON.stringify({ id: 42, name: "Озеленение" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });

  const result = await client.createCategory({ name: "Озеленение", parent_id: 7 });

  assert.equal(result.id, 42);
  assert.match(captured.url, /api\.php\/shop\.category\.add/);
  assert.equal(captured.options.headers.Authorization, "Bearer test-token");
  assert.match(captured.options.body, /name=/);
  assert.match(captured.options.body, /parent_id=7/);
});

test("WebasystClient blocks methods outside the explicit allowlist", async () => {
  const client = new WebasystClient({
    accessToken: "test-token",
    accountUrl: "https://example.webasyst.cloud",
    fetchImpl: async () => new Response("{}"),
  });

  await assert.rejects(() => client.call("site.theme.write"), /Blocked Webasyst method/);
});

test("WebasystClient lists Site pages with explicit compact flags", async () => {
  let captured;
  const client = new WebasystClient({
    accessToken: "test-token",
    accountUrl: "https://example.webasyst.cloud",
    fetchImpl: async (url, options) => {
      captured = { url: String(url), options };
      return new Response(JSON.stringify([{ id: 12, name: "О компании" }]), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });

  const result = await client.getSitePages(3, {
    includeContent: true,
    includeParams: true,
    tree: false,
  });

  assert.equal(result[0].id, 12);
  assert.match(captured.url, /api\.php\/site\.page\.getList/);
  assert.match(captured.url, /domain_id=3/);
  assert.match(captured.url, /content=1/);
  assert.match(captured.url, /params=1/);
  assert.match(captured.url, /tree=0/);
  assert.equal(captured.options.headers.Authorization, "Bearer test-token");
});

test("WebasystClient updates only supplied Site page fields", async () => {
  let captured;
  const client = new WebasystClient({
    accessToken: "test-token",
    accountUrl: "https://example.webasyst.cloud",
    fetchImpl: async (url, options) => {
      captured = { url: String(url), options };
      return new Response(JSON.stringify({ id: 12, status: 1 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });

  const result = await client.updateSitePage(12, {
    title: "Политика конфиденциальности — OnlyFlora",
    content: "<h1>Политика конфиденциальности</h1>",
    params: { description: "Правила обработки персональных данных" },
  });

  assert.equal(result.id, 12);
  assert.match(captured.url, /api\.php\/site\.page\.update/);
  assert.match(captured.url, /id=12/);
  assert.match(captured.options.body, /title=/);
  assert.match(captured.options.body, /content=/);
  assert.match(captured.options.body, /params%5Bdescription%5D=/);
  assert.equal(captured.options.headers.Authorization, "Bearer test-token");
});

test("WebasystClient uploads a product image as authenticated multipart data", async () => {
  let captured;
  const client = new WebasystClient({
    accessToken: "test-token",
    accountUrl: "https://example.webasyst.cloud",
    fetchImpl: async (url, options) => {
      captured = { url: String(url), options };
      return new Response(JSON.stringify({ id: 77, product_id: 42 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });

  const result = await client.uploadProductImage(
    42,
    {
      buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
      filename: "garden.png",
      mimeType: "image/png",
    },
    "Сад после благоустройства"
  );

  assert.equal(result.id, 77);
  assert.match(captured.url, /shop\.product\.images\.add/);
  assert.match(captured.url, /product_id=42/);
  assert.equal(captured.options.headers.Authorization, "Bearer test-token");
  assert.equal(captured.options.headers["Content-Type"], undefined);
  assert.ok(captured.options.body instanceof FormData);
  assert.equal(captured.options.body.get("product_id"), "42");
  assert.equal(captured.options.body.get("description"), "Сад после благоустройства");
  assert.equal(captured.options.body.get("file").name, "garden.png");
});

test("WebasystClient verifies a category and uploads its native thumbnail", async () => {
  const captured = [];
  const client = new WebasystClient({
    accessToken: "test-token",
    accountUrl: "https://example.webasyst.cloud",
    fetchImpl: async (url, options) => {
      captured.push({ url: String(url), options });
      if (String(url).includes("shop.category.getInfo")) {
        return new Response(JSON.stringify({ id: 49, name: "Рябины" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(
        JSON.stringify({ status: "ok", data: { thumb: { url192x192: "rowan.png" } } }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    },
  });

  const result = await client.uploadCategoryImage(49, {
    buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
    filename: "rowan.png",
    mimeType: "image/png",
  });

  assert.equal(captured.length, 2);
  assert.match(captured[0].url, /shop\.category\.getInfo/);
  assert.match(captured[0].url, /id=49/);
  assert.match(captured[1].url, /\/webasyst\/shop\//);
  assert.match(captured[1].url, /module=prodCategoryThumb/);
  assert.match(captured[1].url, /action=upload/);
  assert.equal(captured[1].options.headers.Authorization, "Bearer test-token");
  assert.equal(captured[1].options.headers["X-Requested-With"], "XMLHttpRequest");
  assert.equal(captured[1].options.redirect, "manual");
  assert.ok(captured[1].options.body instanceof FormData);
  assert.equal(captured[1].options.body.get("category_id"), "49");
  assert.equal(captured[1].options.body.get("file").name, "rowan.png");
  assert.equal(result.thumb.url192x192, "rowan.png");
});

test("WebasystClient fails closed when category thumbnail upload redirects to login", async () => {
  const client = new WebasystClient({
    accessToken: "test-token",
    accountUrl: "https://example.webasyst.cloud",
    fetchImpl: async (url) => {
      if (String(url).includes("shop.category.getInfo")) {
        return new Response(JSON.stringify({ id: 49, name: "Рябины" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(null, {
        status: 302,
        headers: { location: "/webasyst/login/" },
      });
    },
  });

  await assert.rejects(
    () =>
      client.uploadCategoryImage(49, {
        buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
        filename: "rowan.png",
        mimeType: "image/png",
      }),
    /rejected category thumbnail upload authorization/
  );
});

test("WebasystClient updates one SKU without overwriting omitted fields", async () => {
  let captured;
  const client = new WebasystClient({
    accessToken: "test-token",
    accountUrl: "https://example.webasyst.cloud",
    fetchImpl: async (url, options) => {
      captured = { url: String(url), options };
      return new Response(JSON.stringify({ id: 51128, available: 1 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });

  const result = await client.updateSku(51128, { available: 1 });

  assert.equal(result.id, 51128);
  assert.match(captured.url, /shop\.product\.skus\.update/);
  assert.match(captured.url, /id=51128/);
  assert.equal(captured.options.body, "available=1");
});

test("WebasystClient sends bulk SKU updates as Webasyst jsku JSON", async () => {
  let captured;
  const client = new WebasystClient({
    accessToken: "test-token",
    accountUrl: "https://example.webasyst.cloud",
    fetchImpl: async (url, options) => {
      captured = { url: String(url), options };
      return new Response(JSON.stringify({ status: "ok" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });

  await client.massUpdateSkus([
    { id: 51128, available: 1 },
    { id: 55131, available: 1 },
  ]);

  assert.match(captured.url, /shop\.product\.massUpdate/);
  const form = new URLSearchParams(captured.options.body);
  assert.deepEqual(JSON.parse(form.get("jsku")), [
    { id: 51128, available: 1 },
    { id: 55131, available: 1 },
  ]);
});

test("moveProductCategory previews and replaces only the wrong primary category", async () => {
  const calls = [];
  let memberships = [74, 41];
  const sku = { id: 63641, sku: "test", price: 27, purchase_price: 18, count: null, available: 1, status: 1, stocks: [] };
  const client = new WebasystClient({
    accessToken: "test-token", accountUrl: "https://example.webasyst.cloud",
    fetchImpl: async (url, options) => {
      const method = url.pathname.split("/").pop();
      calls.push({ method, body: options.body });
      if (method === "shop.category.getInfo") return new Response(JSON.stringify({id: 95, type: 0, name:"Другие многолетники"}));
      if (method === "shop.product.update") {
        const form = new URLSearchParams(options.body);
        assert.deepEqual([...form.keys()], ["categories[0]", "categories[1]"]);
        memberships = [...form.values()].map(Number);
        return new Response("{}");
      }
      return new Response(JSON.stringify({id:27114, name:"Рябчик ассирийский", category_id: memberships[0], categories: memberships.map(id => ({id})), price:27, count:null, skus:[sku]}));
    },
  });
  const preview = await client.moveProductCategory(27114, 74, 95);
  assert.deepEqual(preview.after, ["95", "41"]);
  assert.equal(calls.filter(c => c.method === "shop.product.update").length, 0);
  const result = await client.moveProductCategory(27114,74,95,{dryRun:false});
  assert.equal(result.verified,true);
  assert.deepEqual(memberships,[95,41]);
  await assert.rejects(() => client.moveProductCategory(27114,74,95,{dryRun:false}), /Source category is no longer assigned/);
  assert.equal(calls.filter(c => c.method === "shop.product.update").length, 1);
});

test("moveProductCategory preserves a different primary category and rejects dynamic destination", async () => {
  let targetType = 1;
  let writes = 0;
  const client = new WebasystClient({
    accessToken:"test-token", accountUrl:"https://example.webasyst.cloud",
    fetchImpl: async (url) => {
      const method = url.pathname.split("/").pop();
      if (method === "shop.category.getInfo") return new Response(JSON.stringify({id:95,type:targetType}));
      if (method === "shop.product.update") writes++;
      return new Response(JSON.stringify({id:1,category_id:41,categories:[{id:74},{id:41},{id:95}]}));
    }
  });
  await assert.rejects(() => client.moveProductCategory(1,74,95,{dryRun:false}), /static category/);
  targetType=0;
  assert.deepEqual((await client.moveProductCategory(1,74,95)).after, ["41","95"]);
  assert.equal(writes,0);
});
