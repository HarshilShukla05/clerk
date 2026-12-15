import { extractUrl } from "./api";

// Android can deliver a link as EXTRA_TEXT or as a small text attachment.
// Never advertise image or video uploads. Clerk transcribes links.
export const SHARE_TYPES = ["text/plain", "text/uri-list", "text/html"];
const MAX_BYTES = 64 * 1024;

async function readShare(req: Request): Promise<string | null> {
  const type = req.headers.get("Content-Type") ?? "";
  if (!/^multipart\/form-data\s*;/i.test(type) || !req.body) return null;

  // A multipart body may have no Content-Length. Bound it before parsing it.
  const reader = req.body.getReader();
  const chunks = [];
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const form = await new Response(new Blob(chunks), { headers: { "Content-Type": type } }).formData();
  const direct = extractUrl(form.get("url")) ?? extractUrl(form.get("text"));
  if (direct) return direct;
  for (const item of form.getAll("link")) {
    if (typeof item === "string" || !SHARE_TYPES.includes(item.type.split(";")[0])) continue;
    let text = await item.text();
    if (item.type.startsWith("text/uri-list")) text = text.replace(/^#.*$/gm, "");
    if (item.type.startsWith("text/html")) {
      // Read the link without ever rendering the sender's markup.
      text = (text.match(/<a\s[^>]*?\bhref=["']([^"']+)["']/i)?.[1] ?? "").replace(/&amp;/gi, "&");
    }
    const link = extractUrl(text);
    if (link) return link;
  }
  return extractUrl(form.get("title"));
}

export async function receiveShare(req: Request): Promise<Response> {
  // Redirect to a clean GET so reload cannot replay a POST and SameSite=Lax
  // sessions work on launch. Only the extracted link travels in the fragment.
  const link = await readShare(req).catch(() => null);
  const location = link ? "/app/share#url=" + encodeURIComponent(link) : "/app/share";
  return new Response(null, {
    status: 303,
    headers: { Location: location, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
}
