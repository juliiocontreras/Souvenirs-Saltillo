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

export function proxiedProductImage(src, variant) {
  const url = supplierImageUrl(src);
  if (!url) return src;
  // El proveedor guarda dos tamaños: lg (800 px) y sm (380 px). La tarjeta
  // se muestra a ~170-300 px: servir lg ahí pesaba ~60 KB por foto contra
  // ~16 KB de sm (medido 2026-12-23). El proxy cae a lg si sm no existe.
  if (variant === "sm") {
    url.pathname = url.pathname.replace("/catalogo/lg/", "/catalogo/sm/");
  }
  return `/api/product-photo?src=${encodeURIComponent(url.toString())}`;
}

// srcset para que el navegador elija: sm en móvil, lg solo si la pantalla
// y la densidad lo piden. Fuera de la lista blanca no hay variantes.
export function productImageSrcSet(src) {
  if (!supplierImageUrl(src)) return undefined;
  return `${proxiedProductImage(src, "sm")} 380w, ${proxiedProductImage(src)} 800w`;
}
