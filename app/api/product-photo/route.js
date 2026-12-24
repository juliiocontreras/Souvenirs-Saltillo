import { supplierImageUrl } from "../../../packages/core/product-photo.mjs";

// Proxy de fotos del catálogo masivo (S3 del proveedor). Mismo origen y
// caché de borde: en el iPhone las fotos cross-origin sin Cache-Control no
// cargaban y la tarjeta mostraba el texto alt (2026-12-23). Solo se sirve
// la lista blanca de product-photo.mjs; nada de proxy abierto.
export async function GET(request) {
  const src = new URL(request.url).searchParams.get("src");
  const upstream = supplierImageUrl(src);
  if (!upstream) {
    return new Response("Foto no disponible.", { status: 404 });
  }
  const fetchUpstream = (url) =>
    fetch(url, {
      headers: { Accept: "image/*" },
      cf: { cacheEverything: true, cacheTtl: 31536000 },
    });
  let response;
  try {
    response = await fetchUpstream(upstream);
    // Tamaño chico (sm) pedido pero inexistente en el proveedor: caer al
    // grande (lg) en vez de dejar la tarjeta sin foto.
    if (!response.ok && upstream.pathname.startsWith("/catalogo/sm/")) {
      const large = new URL(upstream);
      large.pathname = large.pathname.replace("/catalogo/sm/", "/catalogo/lg/");
      response = await fetchUpstream(large);
    }
  } catch {
    return new Response("Foto no disponible.", { status: 502 });
  }
  const contentType = response.headers.get("content-type") || "";
  if (!response.ok || !contentType.startsWith("image/")) {
    return new Response("Foto no disponible.", { status: 502 });
  }
  return new Response(response.body, {
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
