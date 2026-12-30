import { timingSafeEqual } from "node:crypto";

const origin = "http://127.0.0.1:8080";
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const fail = (status: number) => new Response(null, { status, headers });

export function GET() {
  return Response.json({ enabled: !!process.env.ZLIB_OPDS_PASSWORD }, { headers });
}

// Only allow the feeds and acquisition links produced by zlib opds.
function allowed(url: URL) {
  if (url.origin !== origin || url.username || url.password || url.hash) return false;
  const path = url.pathname;
  if (path === "/" || /^\/download\/[\w-]+\/[\w-]+\.(epub|pdf|fb2|txt|cbz)$/i.test(path))
    return !url.search;
  if (!/^\/(search|recommended|popular|favorites|history)$/.test(path)) return false;
  const params = url.searchParams;
  for (const key of params.keys()) {
    if (params.getAll(key).length !== 1) return false;
    if (key === "page" && /^[1-9]\d{0,5}$/.test(params.get(key)!)) continue;
    if (key !== "q" || path !== "/search" || params.get(key)!.length > 256) return false;
  }
  return path !== "/search" || !!params.get("q")?.trim();
}

export async function POST(request: Request) {
  const password = process.env.ZLIB_OPDS_PASSWORD;
  if (!password) return fail(404);
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return fail(403);
  const expected = Buffer.from("Basic " + Buffer.from("zlib:" + password).toString("base64"));
  const supplied = Buffer.from(request.headers.get("x-bookworm-zlib") ?? "");
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return fail(401);
  let url: URL;
  try {
    url = new URL(request.headers.get("x-bookworm-feed") ?? "");
    if (!allowed(url)) return fail(400);
  } catch { return fail(400); }
  const book = url.pathname.startsWith("/download/");
  try {
    const upstream = await fetch(url, {
      redirect: "error", cache: "no-store",
      headers: { Authorization: expected.toString() },
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(book ? 120000 : 30000)]),
    });
    if (!upstream.ok || !upstream.body) {
      await upstream.body?.cancel();
      return fail(upstream.ok ? 502 : upstream.status);
    }
    return new Response(upstream.body, { headers: {
      ...headers, "Content-Type": upstream.headers.get("content-type") || "application/octet-stream",
      "Content-Disposition": "attachment",
    } });
  } catch { return fail(502); }
}
