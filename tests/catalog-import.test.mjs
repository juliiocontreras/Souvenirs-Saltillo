import test from "node:test";
import assert from "node:assert/strict";
import { MemoryCatalogRepository } from "../packages/core/repository.mjs";
import {
  parseSitemap,
  parsePromocionalesApiProduct,
  parseEnlaceProduct,
  importCatalogEntries,
} from "../lib/catalog-import-service.mjs";

test("sitemap parser keeps only unique product URLs and images", () => {
  const xml = `
    <urlset>
      <url><loc>https://promocionalesapi.com/catalogo/oficina</loc></url>
      <url>
        <loc>https://promocionalesapi.com/catalogo/oficina/adriel-bl-302</loc>
        <image:image><image:loc>https://example.com/adriel.jpg</image:loc></image:image>
      </url>
      <url><loc>https://promocionalesapi.com/catalogo/oficina/adriel-bl-302</loc></url>
    </urlset>`;
  assert.deepEqual(parseSitemap(xml, "promocionales-api"), [
    {
      url: "https://promocionalesapi.com/catalogo/oficina/adriel-bl-302",
      images: ["https://example.com/adriel.jpg"],
    },
  ]);
});

test("Promocionales API parser reads the price row starting at 50 pieces", () => {
  const html = `
    <meta property="og:title" content="Adriel BL 302 personalizable con tu logo | Oficina | Promocionales API">
    <meta property="og:description" content="Bolsa de hombro con organizador interno.">
    <main>
      <p>BL 302 · Oficina</p>
      <p>Desde $528.86 MXN + IVA · a partir de 500 piezas</p>
      <table>
        <tr><td>De 1 a 9</td><td>$1,057.71</td></tr>
        <tr><td>De 50 a 99</td><td>$589.30</td></tr>
        <tr><td>De 100 a 249</td><td>$574.19</td></tr>
      </table>
    </main>`;
  const product = parsePromocionalesApiProduct(html, {
    url: "https://promocionalesapi.com/catalogo/oficina/adriel-bl-302",
    images: ["https://example.com/adriel.jpg"],
  });
  assert.equal(product.title, "Adriel BL 302");
  assert.equal(product.sku, "BL 302");
  assert.equal(product.supplierCost, 589.3);
  assert.equal(product.supplierPriceTier, "50-99");
  assert.equal(product.category, "Equipaje");
});

test("Enlace parser keeps unpriced products as drafts", () => {
  const html = `
    <meta property="og:description" content="BOLÍGRAFO EVEREST Mecanismo twist. Incluye estuche.">
    <h1>RQ-008</h1>
    <h2>BOLÍGRAFO EVEREST</h2>
    <p>In Stock</p>
    <table><tr><td>Categoría</td><td>BOLÍGRAFOS METÁLICOS</td></tr>
    <tr><td>Material</td><td>Aleación Cobre</td></tr></table>
    <img src="https://enlacepublicidad.com/wp-content/uploads/2020/12/RQ-008.jpg">`;
  const product = parseEnlaceProduct(html, {
    url: "https://enlacepublicidad.com/product/rq-008/",
    images: [],
  });
  assert.equal(product.title, "BOLÍGRAFO EVEREST RQ-008");
  assert.equal(product.sku, "RQ-008");
  assert.equal(product.supplierCost, null);
  assert.equal(product.status, "draft");
  assert.equal(product.category, "Oficina");
  assert.equal(product.subcategory, "Plumas");
});

test("catalog entry import publishes API products with IVA plus 10%", async () => {
  const repository = new MemoryCatalogRepository();
  const result = await importCatalogEntries(
    repository,
    {
      source: "promocionales-api",
      entries: [
        {
          url: "https://promocionalesapi.com/catalogo/oficina/bore-of-350000",
          images: ["https://example.com/bore.jpg"],
        },
      ],
      pricing: {
        taxPercent: 16,
        markupPercent: 10,
        minQuantity: 50,
        maxQuantity: 149,
        supplierPriceTier: "50-99",
      },
    },
    {
      fetchPage: async () => `
        <meta property="og:title" content="Bore OF-350000 personalizable con tu logo | Oficina | Promocionales API">
        <meta property="og:description" content="Libreta ecológica con espiral y pluma.">
        <p>OF-350000 · Oficina</p>
        <p>Desde $44.00 MXN + IVA · a partir de 500 piezas</p>
        <table><tr><td>De 50 a 99</td><td>$56.00</td></tr></table>`,
    },
  );
  assert.equal(result.published, 1);
  assert.equal((await repository.listPublicProducts())[0].publicPrice, 71.46);
});
