import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, join, resolve } from "node:path";

import { GET as healthGet } from "../api/v1/health.js";
import { POST as predictionsPost } from "../api/v1/predictions.js";
import { GET as activeModelGet } from "../api/v1/models/active.js";
import { GET as statsGet } from "../api/v1/stats/dataset.js";
import { GET as compatGet } from "../api/v1/brand-types/compatibility.js";

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "127.0.0.1";
const DIST_DIR = resolve(process.cwd(), "frontend/dist");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

const API_ROUTES = new Map([
  ["GET /api/v1/health", healthGet],
  ["POST /api/v1/predictions", predictionsPost],
  ["GET /api/v1/models/active", activeModelGet],
  ["GET /api/v1/stats/dataset", statsGet],
  ["GET /api/v1/brand-types/compatibility", compatGet],
]);

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);
  const handler = API_ROUTES.get(`${req.method} ${url.pathname}`);
  if (handler) {
    const body = req.method === "GET" || req.method === "HEAD" ? undefined : await readBody(req);
    const webReq = new Request(url.toString(), {
      method: req.method,
      headers: req.headers,
      body,
    });
    const webRes = await handler(webReq);
    res.writeHead(webRes.status, Object.fromEntries(webRes.headers.entries()));
    res.end(Buffer.from(await webRes.arrayBuffer()));
    return;
  }

  if (url.pathname.startsWith("/api/")) {
    res.writeHead(404, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ detail: "Not found" }));
    return;
  }

  const rel = url.pathname === "/" ? "index.html" : url.pathname.replace(/^\/+/, "");
  let filePath = resolve(DIST_DIR, rel);
  if (!filePath.startsWith(DIST_DIR) || !existsSync(filePath) || statSync(filePath).isDirectory()) {
    filePath = join(DIST_DIR, "index.html");
  }
  const type = MIME[extname(filePath)] || "application/octet-stream";
  res.writeHead(200, { "content-type": type });
  res.end(readFileSync(filePath));
});

server.listen(PORT, HOST, () => {
  console.log(`local server listening on http://${HOST}:${PORT}`);
});
