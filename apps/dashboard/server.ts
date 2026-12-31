/// <reference types="bun" />
/**
 * Read-only production server for the built Astro dashboard.
 * Bun 1.5's Bun.serve runs in production mode by default; this file only
 * answers GET and HEAD for files inside dist/ and never mutates data.
 */
import { stat } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";

const DIST = resolve(import.meta.dir, "dist");
const PORT = Number.parseInt(process.env.PORT ?? "4321", 10);
const HOST = process.env.HOST ?? "127.0.0.1";

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".map": "application/json; charset=utf-8",
};

async function regularFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

async function resolveFile(pathname: string): Promise<string | null> {
  const safePath = pathname.includes("\0") ? null : pathname;
  if (safePath === null) return null;
  const base = resolve(DIST, `.${safePath}`);
  if (base !== DIST && !base.startsWith(DIST + sep)) return null;

  const candidates = [base];
  if (pathname.endsWith("/")) {
    candidates.push(join(base, "index.html"));
  } else {
    candidates.push(join(base, "index.html"), `${base}.html`);
  }
  for (const candidate of candidates) {
    if (candidate !== DIST && !candidate.startsWith(DIST + sep)) continue;
    if (await regularFile(candidate)) return candidate;
  }
  return null;
}

function headersFor(path: string): Record<string, string> {
  const ext = extname(path).toLowerCase();
  const immutable = path.includes(`${sep}_astro${sep}`) || path.includes(`${sep}fonts${sep}`);
  return {
    "content-type": CONTENT_TYPES[ext] ?? "application/octet-stream",
    "cache-control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
  };
}

const server = Bun.serve({
  port: PORT,
  hostname: HOST,
  async fetch(request: Request) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method Not Allowed\n", {
        status: 405,
        headers: { allow: "GET, HEAD", "content-type": "text/plain; charset=utf-8" },
      });
    }

    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(request.url).pathname);
    } catch {
      return new Response("Bad Request\n", { status: 400 });
    }

    const filePath = await resolveFile(pathname);
    if (!filePath) {
      const notFound = join(DIST, "404.html");
      const body = (await regularFile(notFound)) ? await Bun.file(notFound).text() : "Not Found\n";
      return new Response(request.method === "HEAD" ? null : body, {
        status: 404,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }

    const headers = headersFor(filePath);
    if (request.method === "HEAD") {
      const info = await stat(filePath);
      return new Response(null, {
        headers: { ...headers, "content-length": String(info.size) },
      });
    }
    return new Response(Bun.file(filePath), { headers });
  },
});

console.log(`bench/lab dashboard serving dist/ at http://${server.hostname}:${server.port} (GET/HEAD only)`);
