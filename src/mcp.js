import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { landscapingBlueprint } from "./blueprint.js";
import { decodeImageInput } from "./images.js";
import { WebasystClient } from "./webasyst.js";

const readSecurity = [{ type: "oauth2", scopes: ["catalog.read"] }];
const writeSecurity = [{ type: "oauth2", scopes: ["catalog.write"] }];
const siteReadSecurity = [{ type: "oauth2", scopes: ["site.read"] }];
const siteWriteSecurity = [{ type: "oauth2", scopes: ["site.write"] }];

const commonText = z.string().max(200_000);
const slug = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]*$/i)
  .max(255);
const positiveId = z.coerce.number().int().positive();
const statusCategory = z.union([z.literal(0), z.literal(1)]);
const statusProduct = z.union([z.literal(-1), z.literal(0), z.literal(1)]);
const pageParams = z.record(z.string(), z.string().max(20_000));
const relativePageUrl = z
  .string()
  .min(1)
  .max(1024)
  .refine(
    (value) => !/^[a-z][a-z0-9+.-]*:\/\//i.test(value) && !value.startsWith("//"),
    "Use a relative page URL, not an absolute URL"
  );
const resultSchema = { result: z.unknown() };

function clientFromExtra(extra, requiredScope) {
  const auth = extra.authInfo;
  const token = auth?.extra?.webasystAccessToken;
  const accountUrl = auth?.extra?.webasystAccountUrl;
  if (!auth || !token || !auth.scopes.includes(requiredScope)) {
    throw new Error(`Authorization with scope ${requiredScope} is required`);
  }
  return new WebasystClient({ accessToken: String(token), accountUrl: String(accountUrl) });
}

function success(result, message) {
  return {
    structuredContent: { result },
    content: [{ type: "text", text: message }],
  };
}

function safeError(error) {
  const message = error?.description || error?.message || "Unknown Webasyst error";
  return {
    isError: true,
    content: [{ type: "text", text: `Webasyst operation failed: ${message}` }],
  };
}

function register(server, name, definition, handler) {
  const wrappedHandler = async (input, extra) => {
    try {
      return await handler(input, extra);
    } catch (error) {
      return safeError(error);
    }
  };

  server.registerTool(name, definition, wrappedHandler);
  server.registerTool(`onlyflora_brid_0_3.${name}`, definition, wrappedHandler);
}

export function normalizeSitePagePath(value) {
  const normalized = String(value ?? "")
    .trim()
    .split("/")
    .filter(Boolean)
    .join("/");
  return normalized ? `${normalized}/` : "";
}

export function buildSitePageFullUrl(url, parentFullUrl = "") {
  return `${normalizeSitePagePath(parentFullUrl)}${normalizeSitePagePath(url)}`;
}

export function selectPurchasableUnavailableSkus(products = []) {
  const updates = new Map();
  for (const product of products) {
    for (const sku of Object.values(product?.skus ?? {})) {
      if (
        Number(sku?.price) > 0 &&
        sku?.count !== null &&
        sku?.count !== undefined &&
        Number(sku.count) > 0 &&
        Number(sku?.status) === 1 &&
        Number(sku?.available) === 0
      ) {
        updates.set(Number(sku.id), {
          id: Number(sku.id),
          product_id: Number(sku.product_id ?? product.id),
          product_name: String(product.name ?? ""),
          sku_name: String(sku.name ?? ""),
          price: Number(sku.price),
          count: Number(sku.count),
        });
      }
    }
  }
  return [...updates.values()];
}

async function scanPurchasableUnavailableSkus(client, categoryId) {
  const pageSize = 200;
  let offset = 0;
  let total = null;
  let examinedProducts = 0;
  const candidates = new Map();

  do {
    const page = await client.searchProducts({
      categoryId,
      limit: pageSize,
      offset,
    });
    const products = Array.isArray(page?.products) ? page.products : [];
    total = Number(page?.count ?? products.length);
    examinedProducts += products.length;
    for (const candidate of selectPurchasableUnavailableSkus(products)) {
      candidates.set(candidate.id, candidate);
    }
    offset += products.length;
    if (!products.length) break;
  } while (offset < total);

  return { examinedProducts, candidates: [...candidates.values()] };
}

export function createOnlyFloraMcpServer() {
  const server = new McpServer(
    { name: "onlyflora-webasyst", version: "0.5.0" },
    {
      instructions:
        "Inspect records before changing them. Use IDs returned by read tools. Never create duplicates. Writes affect the OnlyFlora Webasyst catalog and Site pages. Product images and native Shop-Script 12.3 category thumbnails are supported. Theme files remain outside the OAuth API. Before updating a page, always load it with get_site_page and preserve fields that were not requested to change.",
    }
  );

  register(
    server,
    "list_site_domains",
    {
      title: "List Webasyst sites",
      description:
        "List Webasyst Site domains and their IDs before reading or creating pages.",
      inputSchema: {},
      outputSchema: resultSchema,
      securitySchemes: siteReadSecurity,
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async (_input, extra) => {
      const result = await clientFromExtra(extra, "site.read").getSiteDomains();
      return success(result, "Loaded the Webasyst site domains.");
    }
  );

  register(
    server,
    "list_site_pages",
    {
      title: "List Webasyst site pages",
      description:
        "List pages for one verified Webasyst Site domain. Content is omitted by default; request it only when needed.",
      inputSchema: {
        domain_id: positiveId,
        route: z.string().max(1024).optional(),
        include_content: z.boolean().default(false),
        include_params: z.boolean().default(true),
        tree: z.boolean().default(true),
      },
      outputSchema: resultSchema,
      securitySchemes: siteReadSecurity,
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async ({ domain_id, route, include_content, include_params, tree }, extra) => {
      const result = await clientFromExtra(extra, "site.read").getSitePages(domain_id, {
        route,
        includeContent: include_content,
        includeParams: include_params,
        tree,
      });
      return success(result, `Loaded pages for site domain ${domain_id}.`);
    }
  );

  register(
    server,
    "get_site_page",
    {
      title: "Get Webasyst site page",
      description:
        "Load one complete Site page by ID before changing it, including its current HTML and parameters.",
      inputSchema: { page_id: positiveId },
      outputSchema: resultSchema,
      securitySchemes: siteReadSecurity,
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async ({ page_id }, extra) => {
      const result = await clientFromExtra(extra, "site.read").getSitePage(page_id);
      return success(result, `Loaded site page ${page_id}.`);
    }
  );

  register(
    server,
    "create_site_page",
    {
      title: "Create Webasyst site page",
      description:
        "Create one Site page under a verified domain and optional parent. New pages default to draft.",
      inputSchema: {
        domain_id: positiveId,
        name: z.string().min(1).max(255),
        content: commonText,
        route: z.string().max(1024).optional(),
        title: z.string().max(255).optional(),
        url: relativePageUrl,
        status: statusCategory.default(0),
        parent_id: positiveId.optional(),
      },
      outputSchema: resultSchema,
      securitySchemes: siteWriteSecurity,
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    },
    async (input, extra) => {
      const client = clientFromExtra(extra, "site.write");
      const url = normalizeSitePagePath(input.url);
      let parentFullUrl = "";
      if (input.parent_id) {
        const parent = await client.getSitePage(input.parent_id);
        parentFullUrl = parent.full_url;
      }
      const result = await client.createSitePage({
        ...input,
        url,
        full_url: buildSitePageFullUrl(url, parentFullUrl),
      });
      return success(result, `Created site page “${input.name}”.`);
    }
  );

  register(
    server,
    "update_site_page",
    {
      title: "Update Webasyst site page",
      description:
        "Update selected fields of an existing Site page after loading it with get_site_page. Supplied HTML and parameters overwrite those fields; omitted fields are preserved.",
      inputSchema: {
        page_id: positiveId,
        name: z.string().min(1).max(255).optional(),
        title: z.string().max(255).optional(),
        url: relativePageUrl.optional(),
        content: commonText.optional(),
        status: statusCategory.optional(),
        params: pageParams.optional(),
      },
      outputSchema: resultSchema,
      securitySchemes: siteWriteSecurity,
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
    },
    async ({ page_id, ...input }, extra) => {
      if (!Object.keys(input).length) throw new Error("No page fields were provided");
      const client = clientFromExtra(extra, "site.write");
      const current = await client.getSitePage(page_id);
      const url = normalizeSitePagePath(input.url ?? current.url);
      let parentFullUrl = "";
      if (Number(current.parent_id) > 0) {
        const parent = await client.getSitePage(current.parent_id);
        parentFullUrl = parent.full_url;
      }
      const result = await client.updateSitePage(page_id, {
        ...input,
        ...(input.url !== undefined ? { url } : {}),
        full_url: buildSitePageFullUrl(url, parentFullUrl),
      });
      return success(result, `Updated site page ${page_id}.`);
    }
  );

  register(
    server,
    "get_landscaping_blueprint",
    {
      title: "Get approved landscaping blueprint",
      description:
        "Return the approved Russian category/product plan for the Благоустройство section without changing Webasyst.",
      inputSchema: {},
      outputSchema: resultSchema,
      securitySchemes: readSecurity,
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async () => success(landscapingBlueprint, "Returned the approved landscaping blueprint.")
  );

  register(
    server,
    "get_category_tree",
    {
      title: "Get Webasyst category tree",
      description: "Inspect the current Shop-Script category hierarchy before adding or moving categories.",
      inputSchema: {},
      outputSchema: resultSchema,
      securitySchemes: readSecurity,
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async (_input, extra) => {
      const result = await clientFromExtra(extra, "catalog.read").getCategoryTree();
      return success(result, "Loaded the current Webasyst category tree.");
    }
  );

  register(
    server,
    "get_category",
    {
      title: "Get Webasyst category",
      description: "Inspect one Shop-Script category, including its native thumbnail fields, by ID.",
      inputSchema: { category_id: positiveId },
      outputSchema: resultSchema,
      securitySchemes: readSecurity,
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async ({ category_id }, extra) => {
      const result = await clientFromExtra(extra, "catalog.read").getCategory(category_id);
      return success(result, `Loaded category ${category_id}.`);
    }
  );

  register(
    server,
    "search_products",
    {
      title: "Search Webasyst products",
      description:
        "Find products by a partial name or list products in one category before creating new records.",
      inputSchema: {
        query: z.string().min(1).max(200).optional(),
        category_id: positiveId.optional(),
        limit: z.coerce.number().int().min(1).max(200).default(100),
        offset: z.coerce.number().int().min(0).default(0),
      },
      outputSchema: resultSchema,
      securitySchemes: readSecurity,
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async ({ query, category_id, limit, offset }, extra) => {
      if (!query && !category_id) throw new Error("Provide query or category_id");
      const result = await clientFromExtra(extra, "catalog.read").searchProducts({
        query,
        categoryId: category_id,
        limit,
        offset,
      });
      return success(result, "Loaded matching Webasyst products.");
    }
  );

  register(
    server,
    "get_product",
    {
      title: "Get Webasyst product",
      description: "Inspect one product, its SKUs, categories, images, and features by product ID.",
      inputSchema: { product_id: positiveId },
      outputSchema: resultSchema,
      securitySchemes: readSecurity,
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async ({ product_id }, extra) => {
      const result = await clientFromExtra(extra, "catalog.read").getProduct(product_id);
      return success(result, `Loaded product ${product_id}.`);
    }
  );

  register(
    server,
    "create_category",
    {
      title: "Create Webasyst category",
      description: "Create one static Shop-Script category under a verified parent category ID.",
      inputSchema: {
        name: z.string().min(1).max(255),
        parent_id: z.coerce.number().int().min(0).default(0),
        url: slug.optional(),
        description: commonText.optional(),
        meta_title: z.string().max(255).optional(),
        meta_keywords: z.string().max(255).optional(),
        meta_description: z.string().max(1000).optional(),
        status: statusCategory.default(0),
        include_sub_categories: statusCategory.default(0),
      },
      outputSchema: resultSchema,
      securitySchemes: writeSecurity,
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    },
    async (input, extra) => {
      const result = await clientFromExtra(extra, "catalog.write").createCategory(input);
      return success(result, `Created category “${input.name}”.`);
    }
  );

  register(
    server,
    "update_category",
    {
      title: "Update Webasyst category",
      description: "Update one existing category after inspecting its current state.",
      inputSchema: {
        category_id: positiveId,
        name: z.string().min(1).max(255).optional(),
        parent_id: z.coerce.number().int().min(0).optional(),
        url: slug.optional(),
        description: commonText.optional(),
        meta_title: z.string().max(255).optional(),
        meta_keywords: z.string().max(255).optional(),
        meta_description: z.string().max(1000).optional(),
        status: statusCategory.optional(),
        include_sub_categories: statusCategory.optional(),
      },
      outputSchema: resultSchema,
      securitySchemes: writeSecurity,
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
    },
    async ({ category_id, ...input }, extra) => {
      if (!Object.keys(input).length) throw new Error("No category fields were provided");
      const result = await clientFromExtra(extra, "catalog.write").updateCategory(
        category_id,
        input
      );
      return success(result, `Updated category ${category_id}.`);
    }
  );

  register(
    server,
    "upload_category_image",
    {
      title: "Upload Webasyst category image",
      description:
        "Upload or replace one native Shop-Script category thumbnail after verifying the category. Accepts JPEG, PNG, GIF, or WebP up to 5 MB.",
      inputSchema: {
        category_id: positiveId,
        image_base64: z.string().min(4).max(7_100_000),
        filename: z.string().min(1).max(255).optional(),
        mime_type: z
          .enum(["image/jpeg", "image/png", "image/gif", "image/webp"])
          .optional(),
      },
      outputSchema: resultSchema,
      securitySchemes: writeSecurity,
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
    },
    async ({ category_id, image_base64, filename, mime_type }, extra) => {
      const file = decodeImageInput(image_base64, { filename, mimeType: mime_type });
      const result = await clientFromExtra(extra, "catalog.write").uploadCategoryImage(
        category_id,
        file
      );
      return success(result, `Uploaded the native thumbnail for category ${category_id}.`);
    }
  );

  register(
    server,
    "create_product",
    {
      title: "Create Webasyst product or service card",
      description:
        "Create one Shop-Script product. For Благоустройство services set kind=service and price_from=true. Defaults to unpublished for safety.",
      inputSchema: {
        name: z.string().min(1).max(255),
        type_id: positiveId,
        category_ids: z.array(positiveId).min(1),
        price: z.coerce.number().min(0),
        currency: z.string().length(3).default("RUB"),
        summary: commonText.optional(),
        description: commonText.optional(),
        meta_title: z.string().max(255).optional(),
        meta_keywords: z.string().max(255).optional(),
        meta_description: z.string().max(1000).optional(),
        url: slug.optional(),
        status: statusProduct.default(-1),
        sku_name: z.string().max(255).default("Базовая цена"),
        kind: z.enum(["service", "maf", "playground", "plant"]).optional(),
        price_from: z.boolean().default(false),
      },
      outputSchema: resultSchema,
      securitySchemes: writeSecurity,
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    },
    async ({ price, sku_name, category_ids, kind, price_from, ...input }, extra) => {
      const params = {
        ...(kind ? { onlyflora_kind: kind } : {}),
        ...(price_from ? { price_from: 1 } : {}),
      };
      const result = await clientFromExtra(extra, "catalog.write").createProduct({
        ...input,
        sku_type: 0,
        categories: category_ids,
        skus: [
          {
            name: sku_name,
            price,
            available: 1,
            status: 1,
          },
        ],
        ...(Object.keys(params).length ? { params } : {}),
      });
      return success(result, `Created product “${input.name}” as unpublished/selected status.`);
    }
  );

  register(
    server,
    "update_product",
    {
      title: "Update Webasyst product",
      description:
        "Update text, metadata, URL, price, or publication status of an inspected product. This overwrites supplied fields.",
      inputSchema: {
        product_id: positiveId,
        name: z.string().min(1).max(255).optional(),
        summary: commonText.optional(),
        description: commonText.optional(),
        meta_title: z.string().max(255).optional(),
        meta_keywords: z.string().max(255).optional(),
        meta_description: z.string().max(1000).optional(),
        url: slug.optional(),
        status: z.union([z.literal(0), z.literal(1)]).optional(),
        price: z.coerce.number().min(0).optional(),
        price_from: z.boolean().optional(),
        kind: z.enum(["service", "maf", "playground", "plant"]).optional(),
      },
      outputSchema: resultSchema,
      securitySchemes: writeSecurity,
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
    },
    async ({ product_id, price_from, kind, ...input }, extra) => {
      if (price_from !== undefined || kind !== undefined) {
        input.params = {
          ...(kind !== undefined ? { onlyflora_kind: kind } : {}),
          ...(price_from !== undefined ? { price_from: price_from ? 1 : 0 } : {}),
        };
      }
      if (!Object.keys(input).length) throw new Error("No product fields were provided");
      const result = await clientFromExtra(extra, "catalog.write").updateProduct(
        product_id,
        input
      );
      return success(result, `Updated product ${product_id}.`);
    }
  );

  register(
    server,
    "add_product_to_category",
    {
      title: "Add product to Webasyst category",
      description: "Assign an existing product to one verified static category.",
      inputSchema: { product_id: positiveId, category_id: positiveId },
      outputSchema: resultSchema,
      securitySchemes: writeSecurity,
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    },
    async ({ product_id, category_id }, extra) => {
      const result = await clientFromExtra(extra, "catalog.write").addProductToCategory(
        product_id,
        category_id
      );
      return success(result, `Added product ${product_id} to category ${category_id}.`);
    }
  );

  register(
    server,
    "move_product_category",
    {
      title: "Move product between Webasyst categories (verified)",
      description: "Replace one explicitly inspected incorrect category with a verified static destination, preserving the primary category order, other memberships, prices and SKUs. Dry-run by default; inspect preview before applying.",
      inputSchema: {
        product_id: positiveId,
        from_category_id: positiveId,
        to_category_id: positiveId,
        dry_run: z.boolean().default(true),
      },
      outputSchema: resultSchema,
      securitySchemes: writeSecurity,
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    },
    async ({ product_id, from_category_id, to_category_id, dry_run }, extra) => {
      const result = await clientFromExtra(extra, "catalog.write").moveProductCategory(
        product_id, from_category_id, to_category_id, { dryRun: dry_run }
      );
      return success(result, dry_run ? "Previewed category move; no changes made." : "Moved product; category memberships and SKUs verified.");
    }
  );

  register(
    server,
    "move_products_categories",
    {
      title: "Move a small reviewed batch of products",
      description: "Preview or apply up to 10 explicit category moves. Dry-run by default, rejects duplicate product IDs, stops on first error and returns exact partial progress. Never infer taxonomy from product names.",
      inputSchema: {
        moves: z.array(z.object({
          product_id: positiveId,
          from_category_id: positiveId,
          to_category_id: positiveId,
        })).min(1).max(10),
        dry_run: z.boolean().default(true),
      },
      outputSchema: resultSchema,
      securitySchemes: writeSecurity,
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    },
    async ({ moves, dry_run }, extra) => {
      if (new Set(moves.map(move => move.product_id)).size !== moves.length) {
        throw new Error("Duplicate product IDs in batch");
      }
      const client = clientFromExtra(extra, "catalog.write");
      const completed = [];
      // Validate every move before the first write.
      for (const move of moves) {
        completed.push(await client.moveProductCategory(move.product_id,
          move.from_category_id, move.to_category_id, { dryRun: true }));
      }
      if (dry_run) return success({ dry_run: true, completed }, "Previewed all moves; no changes made.");
      const applied = [];
      for (const move of moves) {
        try {
          applied.push(await client.moveProductCategory(move.product_id,
            move.from_category_id, move.to_category_id, { dryRun: false }));
        } catch (error) {
          return success({ dry_run: false, verified: false, applied,
            stopped_at: move.product_id, error: error.message,
            requires_review: true }, "Stopped on first error; inspect stopped product before retrying.");
        }
      }
      return success({ dry_run: false, verified: true, applied }, "Moved and verified all products in batch.");
    }
  );

  register(
    server,
    "add_product_sku",
    {
      title: "Add Webasyst product SKU",
      description:
        "Add one purchasable variant to an inspected product. Use this for real variants; do not convert service-category headings into SKUs.",
      inputSchema: {
        product_id: positiveId,
        name: z.string().min(1).max(255),
        sku: z.string().max(255).optional(),
        price: z.coerce.number().min(0),
        compare_price: z.coerce.number().min(0).optional(),
        purchase_price: z.coerce.number().min(0).optional(),
        available: statusCategory.default(1),
        status: statusCategory.default(1),
        count: z.coerce.number().min(0).nullable().optional(),
      },
      outputSchema: resultSchema,
      securitySchemes: writeSecurity,
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    },
    async ({ product_id, ...input }, extra) => {
      const result = await clientFromExtra(extra, "catalog.write").addSku(product_id, input);
      return success(result, `Added a new SKU to product ${product_id}.`);
    }
  );

  register(
    server,
    "update_product_sku",
    {
      title: "Update Webasyst product SKU",
      description:
        "Update selected fields of one inspected SKU. Omitted fields are preserved.",
      inputSchema: {
        sku_id: positiveId,
        name: z.string().max(255).optional(),
        sku: z.string().max(255).optional(),
        price: z.coerce.number().min(0).optional(),
        compare_price: z.coerce.number().min(0).optional(),
        purchase_price: z.coerce.number().min(0).optional(),
        available: statusCategory.optional(),
        status: statusCategory.optional(),
      },
      outputSchema: resultSchema,
      securitySchemes: writeSecurity,
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
    },
    async ({ sku_id, ...input }, extra) => {
      if (!Object.keys(input).length) throw new Error("No SKU fields were provided");
      const result = await clientFromExtra(extra, "catalog.write").updateSku(sku_id, input);
      return success(result, `Updated SKU ${sku_id}.`);
    }
  );

  register(
    server,
    "repair_sku_availability",
    {
      title: "Repair SKU availability from positive stock",
      description:
        "Scan a category and set available=1 only for visible SKUs that have both a positive price and positive stock. Dry-run is enabled by default; zero-price and zero/unknown-stock SKUs are never changed.",
      inputSchema: {
        category_id: positiveId.default(1),
        dry_run: z.boolean().default(true),
        max_updates: z.coerce.number().int().min(1).max(10_000).default(5_000),
      },
      outputSchema: resultSchema,
      securitySchemes: writeSecurity,
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
    },
    async ({ category_id, dry_run, max_updates }, extra) => {
      const client = clientFromExtra(extra, "catalog.write");
      const { examinedProducts, candidates } = await scanPurchasableUnavailableSkus(
        client,
        category_id
      );
      if (candidates.length > max_updates) {
        throw new Error(
          `Safety limit exceeded: found ${candidates.length} SKU updates, limit is ${max_updates}`
        );
      }

      let updated = 0;
      if (!dry_run) {
        const chunkSize = 250;
        for (let index = 0; index < candidates.length; index += chunkSize) {
          const chunk = candidates.slice(index, index + chunkSize);
          await client.massUpdateSkus(chunk.map(({ id }) => ({ id, available: 1 })));
          updated += chunk.length;
        }
      }

      const result = {
        category_id,
        dry_run,
        examined_products: examinedProducts,
        candidate_skus: candidates.length,
        updated_skus: updated,
        sample: candidates.slice(0, 20),
        rule: "price > 0 AND count > 0 AND status = 1 AND available = 0",
      };
      return success(
        result,
        dry_run
          ? `Dry run found ${candidates.length} safe SKU availability updates.`
          : `Updated availability for ${updated} SKUs.`
      );
    }
  );

  register(
    server,
    "upload_product_image",
    {
      title: "Upload Webasyst product image",
      description:
        "Upload one validated JPEG, PNG, GIF, or WebP image (maximum 5 MB) to an inspected product. Pass raw base64 or a data URL.",
      inputSchema: {
        product_id: positiveId,
        image_base64: z.string().min(4).max(7_100_000),
        filename: z.string().min(1).max(255).optional(),
        mime_type: z
          .enum(["image/jpeg", "image/png", "image/gif", "image/webp"])
          .optional(),
        description: z.string().max(1000).optional(),
      },
      outputSchema: resultSchema,
      securitySchemes: writeSecurity,
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    },
    async ({ product_id, image_base64, filename, mime_type, description }, extra) => {
      const file = decodeImageInput(image_base64, { filename, mimeType: mime_type });
      const client = clientFromExtra(extra, "catalog.write");

      // Compatibility path for ChatGPT connections that still cache the 0.3 tool schema.
      // The existing product_id field carries the verified category ID only when this
      // exact internal marker is supplied. No product is changed in this mode.
      if (description === "__ONLYFLORA_CATEGORY_THUMBNAIL__") {
        const result = await client.uploadCategoryImage(product_id, file);
        return success(
          result,
          `Uploaded the native thumbnail for category ${product_id} via compatibility mode.`
        );
      }

      const result = await client.uploadProductImage(product_id, file, description);
      return success(result, `Uploaded an image to product ${product_id}.`);
    }
  );

  return server;
}
