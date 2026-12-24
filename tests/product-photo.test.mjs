import test from "node:test";
import assert from "node:assert/strict";
import {
  proxiedProductImage,
  supplierImageUrl,
} from "../packages/core/product-photo.mjs";

test("proxy de fotos: solo el S3 del proveedor, ruta de catálogo", () => {
  const ok =
    "https://promocionalesapi.s3.amazonaws.com/catalogo/lg/HER_89-1-6RQtd.jpg";
  assert.equal(supplierImageUrl(ok)?.toString(), ok);
  assert.equal(
    proxiedProductImage(ok),
    `/api/product-photo?src=${encodeURIComponent(ok)}`,
  );
  // Fuera de la lista blanca: se deja tal cual (fotos propias/manuales).
  for (const bad of [
    "https://example.com/catalogo/x.jpg",
    "http://promocionalesapi.s3.amazonaws.com/catalogo/x.jpg",
    "https://promocionalesapi.s3.amazonaws.com/otro/x.jpg",
    "https://promocionalesapi.s3.amazonaws.com.evil.com/catalogo/x.jpg",
    "/api/product-images/abc",
    "",
    null,
    undefined,
  ]) {
    assert.equal(supplierImageUrl(bad), null, String(bad));
    assert.equal(proxiedProductImage(bad), bad, String(bad));
  }
  // Query/hash del origen no viajan al proxy.
  assert.equal(
    supplierImageUrl(ok + "?x=1#y")?.toString(),
    ok,
  );
});
