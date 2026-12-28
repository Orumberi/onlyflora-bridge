import express from "express";
import { fileURLToPath } from "node:url";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { requireBearerAuth } from "@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js";
import {
  getOAuthProtectedResourceMetadataUrl,
  mcpAuthRouter,
} from "@modelcontextprotocol/sdk/server/auth/router.js";

import { config } from "./config.js";
import { openRuntimeSecurityStore } from "./security-store.js";
import { createOnlyFloraMcpServer } from "./mcp.js";
import { createMobileApiRouter } from "./mobile-api.js";
import { OnlyFloraOAuthProvider } from "./oauth.js";
import { createEgorRouter } from "../egor/router.js";

const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: "same-site" },
  })
);
// Only explicitly committed, public category illustrations are served here.
// The private bridge and OAuth routes keep their normal security headers.
app.use("/category-images", express.static(
  fileURLToPath(new URL("../public/category-images/", import.meta.url)),
  {
    dotfiles: "deny",
    index: false,
    redirect: false,
    maxAge: "1y",
    immutable: true,
    setHeaders(res) {
      res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    },
  }
));
// Versioned, signed Android preview package. No directory listing or arbitrary file access.
app.get("/downloads/OnlyFlora-2.0.10-preview.apk", (_req, res) => {
  res.type("application/vnd.android.package-archive");
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  res.download(
    fileURLToPath(new URL("../public/downloads/OnlyFlora-2.0.10-preview.apk", import.meta.url)),
    "OnlyFlora-2.0.10-preview.apk",
    { maxAge: "1y", immutable: true }
  );
});

// Keep Egor's authentication/body limits/error handling ahead of the MCP parser.
const securityStore = openRuntimeSecurityStore({secret: process.env.SECURITY_HMAC_SECRET || config.authSecret});
app.use("/egor", createEgorRouter({securityStore}));
app.use("/mobile/api", createMobileApiRouter({securityStore}));
app.use(express.json({ limit: "8mb" }));

const baseUrl = new URL(config.appBaseUrl || `http://localhost:${config.port}`);
const resourceUrl = new URL("/mcp", baseUrl);
const oauthProvider = new OnlyFloraOAuthProvider({
  issuerUrl: baseUrl,
  resourceUrl,
});

app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "onlyflora-bridge", version: "0.5.0" });
});


app.get("/", (_req, res) => {
  res.type("text/plain").send(
    "OnlyFlora Bridge is running. Connect the MCP endpoint at /mcp."
  );
});

app.get("/oauth/webasyst/callback", async (req, res) => {
  try {
    await oauthProvider.completeWebasystAuthorization(req, res);
  } catch (error) {
    console.error("Webasyst OAuth callback failed", {
      name: error?.name,
      message: error?.message,
    });
    if (!res.headersSent) {
      res.status(500).type("text/plain").send(
        "Authorization failed. Return to ChatGPT and try connecting again."
      );
    }
  }
});

app.use(
  mcpAuthRouter({
    provider: oauthProvider,
    issuerUrl: baseUrl,
    resourceServerUrl: resourceUrl,
    serviceDocumentationUrl: new URL("/", baseUrl),
    resourceName: "OnlyFlora Webasyst site and catalog",
    scopesSupported: ["catalog.read", "catalog.write", "site.read", "site.write"],
    clientRegistrationOptions: {
      clientSecretExpirySeconds: 0,
      rateLimit: { windowMs: 60 * 60 * 1000, max: 20 },
    },
  })
);

const mcpLimiter = rateLimit({
  windowMs: 60_000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
});

const resourceMetadataUrl = getOAuthProtectedResourceMetadataUrl(resourceUrl);
const mcpAuth = requireBearerAuth({
  verifier: oauthProvider,
  requiredScopes: [],
  resourceMetadataUrl,
});

app.post("/mcp", mcpLimiter, mcpAuth, async (req, res) => {
  const server = createOnlyFloraMcpServer();
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (error) {
    console.error("MCP request failed", {
      name: error?.name,
      message: error?.message,
    });
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: "2.0",
        error: { code: -32603, message: "Internal server error" },
        id: null,
      });
    }
  } finally {
    res.on("close", () => {
      transport.close().catch(() => {});
      server.close().catch(() => {});
    });
  }
});

app.all("/mcp", (_req, res) => {
  res.status(405).json({
    jsonrpc: "2.0",
    error: { code: -32000, message: "Method not allowed" },
    id: null,
  });
});

app.use((error, _req, res, _next) => {
  console.error("Unhandled request error", {
    name: error?.name,
    message: error?.message,
  });
  res.status(500).json({ error: "internal_server_error" });
});

app.listen(config.port, "0.0.0.0", () => {
  console.log(`OnlyFlora Bridge listening on port ${config.port}`);
});
