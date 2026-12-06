// Fetch a proveedores sobre el `fetch` global de Workers (sin undici, sin
// proxy, sin CA propia y sin pinning DNS: nada de eso existe en Workers).
// La protección SSRF queda en dos capas: `assertPublicSupplierUrl`
// (esquema, puerto, credenciales, host literal privado, `.local`) y el flag
// `global_fetch_strictly_public` del runtime, que rechaza `fetch` a IPs
// privadas, loopback y link-local en la conexión. Riesgo residual TOCTOU
// documentado en packages/core/url-safety.mjs.
// El `fetch` de Workers descomprime gzip/br de forma transparente, así que
// ya no se rechaza `content-encoding` distinto de `identity` (antes lo
// hacía el cliente undici con `accept-encoding: identity`).
import {
  resolvePublicSupplier,
  assertPublicSupplierUrl,
} from "../packages/core/url-safety.mjs";
import robotsParser from "robots-parser";

export const BOT = "SouvenirsSaltilloSupplierAgent/2.0";
// Tope de descarga de una ficha (R4): la extracción JSON-LD por regex cuesta
// 0–1 ms incluso a este tamaño; el fallback Open Graph con cheerio solo se
// aplica a páginas pequeñas (ver lib/supplier-scraper.mjs).
export const SUPPLIER_PAGE_MAX_BYTES = 1000000;
export class SupplierError extends Error {
  constructor(message, code = "SUPPLIER_EXTRACTION") {
    super(message);
    this.code = code;
  }
}
const robotsCache = new Map();
export async function publicFetch(
  value,
  {
    maxBytes = SUPPLIER_PAGE_MAX_BYTES,
    timeout = 12000,
    headers = {},
    redirects = 4,
    checkRedirect = null,
    method = "GET",
    body = undefined,
  } = {},
) {
  let current = value;
  const deadline = Date.now() + timeout;
  for (let index = 0; index <= redirects; index++) {
    let resolved;
    try {
      resolved = await resolvePublicSupplier(current);
    } catch {
      throw new SupplierError(
        "La URL o el destino del proveedor no es seguro.",
        "SUPPLIER_UNSAFE_URL",
      );
    }
    const { url } = resolved;
    try {
      const remaining = deadline - Date.now();
      if (remaining <= 0)
        throw new SupplierError(
          "El proveedor tardó demasiado.",
          "SUPPLIER_TIMEOUT",
        );
      const response = await fetch(url, {
        method,
        body,
        redirect: "manual",
        signal: AbortSignal.timeout(remaining),
        headers: {
          "user-agent": BOT,
          ...headers,
        },
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        await response.body?.cancel();
        if (!location || index === redirects)
          throw new SupplierError(
            "Redirecciones del proveedor no válidas.",
            "SUPPLIER_REDIRECT",
          );
        const next = new URL(location, url);
        assertPublicSupplierUrl(next.href);
        if (url.protocol === "https:" && next.protocol !== "https:")
          throw new SupplierError(
            "Redirección insegura.",
            "SUPPLIER_UNSAFE_URL",
          );
        if (checkRedirect) await checkRedirect(next.href);
        current = next.href;
        continue;
      }
      let size = 0;
      const chunks = [];
      const reader = response.body?.getReader();
      if (reader) {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > maxBytes) {
            await reader.cancel().catch(() => {});
            throw new SupplierError(
              "La ficha excede el tamaño permitido.",
              "SUPPLIER_TOO_LARGE",
            );
          }
          chunks.push(value);
        }
      }
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.length;
      }
      return {
        url: url.href,
        status: response.status,
        headers: response.headers,
        text: new TextDecoder().decode(bytes),
      };
    } catch (error) {
      if (error instanceof SupplierError) throw error;
      throw new SupplierError(
        "No se pudo consultar al proveedor; intenta más tarde.",
        "SUPPLIER_TRANSIENT",
      );
    }
  }
}
export async function checkRobots(value) {
  const url = assertPublicSupplierUrl(value),
    robotsUrl = new URL("/robots.txt", url).href;
  let cached = robotsCache.get(url.origin);
  if (!cached || cached.expires < Date.now()) {
    const result = await publicFetch(robotsUrl, { maxBytes: 100000 });
    if (![200, 404, 410].includes(result.status))
      throw new SupplierError(
        "No fue posible verificar las reglas de rastreo del proveedor.",
        "SUPPLIER_ROBOTS_UNAVAILABLE",
      );
    cached = {
      parser: robotsParser(robotsUrl, result.status === 200 ? result.text : ""),
      expires: Date.now() + 3600000,
    };
    if (robotsCache.size >= 100)
      robotsCache.delete(robotsCache.keys().next().value);
    robotsCache.set(url.origin, cached);
  }
  if (cached.parser.isAllowed(value, BOT) === false)
    throw new SupplierError(
      "El proveedor no permite consultar esta ficha de forma automatizada.",
      "SUPPLIER_ROBOTS_DENIED",
    );
  const delay = cached.parser.getCrawlDelay(BOT);
  if (delay > 3)
    throw new SupplierError(
      "El proveedor exige un ritmo específico; necesita un adaptador dedicado.",
      "SUPPLIER_CRAWL_DELAY",
    );
  if (delay) await new Promise((resolve) => setTimeout(resolve, delay * 1000));
}
export async function fetchSupplierPage(value) {
  await checkRobots(value);
  let result;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      result = await publicFetch(value, { checkRedirect: checkRobots });
    } catch (error) {
      if (error.code !== "SUPPLIER_TRANSIENT" || attempt === 1) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000));
      continue;
    }
    if (result.status >= 500 && attempt === 0) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      continue;
    }
    break;
  }
  if (result.status !== 200) {
    const code = [404, 410].includes(result.status)
      ? "SUPPLIER_REMOVED"
      : [401, 403].includes(result.status)
        ? "SUPPLIER_BLOCKED"
        : result.status === 429
          ? "SUPPLIER_RATE_LIMIT"
          : "SUPPLIER_TRANSIENT";
    throw new SupplierError(
      `El proveedor respondió HTTP ${result.status}.`,
      code,
    );
  }
  if (
    !/text\/html|application\/(ld\+json|json|xhtml\+xml)/i.test(
      result.headers.get("content-type") || "",
    )
  )
    throw new SupplierError(
      "La URL no contiene una ficha HTML o JSON.",
      "SUPPLIER_FORMAT",
    );
  return result;
}
