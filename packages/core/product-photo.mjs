// Fotos del catálogo masivo: viven en el S3 del proveedor, sin
// Cache-Control y cross-origin. En el iPhone de Julio no cargaban (se veía
// el texto alt sobre la tarjeta, 2026-12-23), así que se sirven por un
// proxy propio del Worker con caché de borde: mismo origen, respuesta
// cacheable un año y sin depender de que el teléfono alcance amazonaws.
const SUPPLIER_IMAGE_HOST = "promocionalesapi.s3.amazonaws.com";

export function supplierImageUrl(value) {
  if (typeof value !== "string" || !value) return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.hostname !== SUPPLIER_IMAGE_HOST) return null;
  if (!url.pathname.startsWith("/catalogo/")) return null;
  url.search = "";
  url.hash = "";
  return url;
}

export function proxiedProductImage(src) {
  const url = supplierImageUrl(src);
  if (!url) return src;
  return `/api/product-photo?src=${encodeURIComponent(url.toString())}`;
}
