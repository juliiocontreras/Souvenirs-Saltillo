import test from "node:test";
import assert from "node:assert/strict";
import {
  MemoryCatalogRepository,
  PostgresCatalogRepository,
} from "../packages/core/repository.mjs";
import { FakeNeonSql } from "./neon-fake.mjs";
import {
  bulkPublicPrice,
  importBulkCatalog,
} from "../lib/bulk-catalog-service.mjs";

const priced = {
  title: "Bore OF-350000",
  description: "Libreta ecológica con espiral y pluma.",
  category: "Oficina",
  subcategory: "Libretas",
  images: ["https://example.com/bore.jpg"],
  supplierUrl: "https://promocionalesapi.com/catalogo/oficina/bore-of-350000",
  sku: "OF-350000",
  supplierCost: 56,
  currency: "MXN",
};

test("bulk price applies IVA and a 10% markup to the 50–149 tier", () => {
  assert.equal(bulkPublicPrice(56), 71.46);
});

test("bulk import publishes priced products and keeps unpriced products as drafts", async () => {
  const repository = new MemoryCatalogRepository();
  const result = await importBulkCatalog(repository, {
    sourceName: "Promocionales API",
    pricing: { taxPercent: 16, markupPercent: 10, minQuantity: 50, maxQuantity: 149 },
    products: [
      priced,
      {
        title: "Playera sin precio",
        description: "Playera personalizable.",
        category: "Textiles y gorras",
        subcategory: "Playeras",
        images: ["https://example.com/playera.jpg"],
        supplierUrl: "https://enlacepublicidad.com/product/playera/",
        sku: "PLAYERA-1",
        supplierCost: null,
        currency: null,
      },
    ],
  });
  assert.deepEqual(
    {
      imported: result.imported,
      published: result.published,
      drafts: result.drafts,
    },
    { imported: 2, published: 1, drafts: 1 },
  );
  const [publicProduct] = await repository.listPublicProducts();
  assert.equal(publicProduct.publicPrice, 71.46);
  assert.equal(publicProduct.minQuantity, 50);
  assert.equal(publicProduct.maxQuantity, 149);
  assert.match(publicProduct.pricingNote, /50 a 149/);
  assert.equal("supplierCost" in publicProduct, false);
  assert.equal("supplierUrl" in publicProduct, false);
});

test("bulk import is idempotent by supplier URL and SKU", async () => {
  const repository = new MemoryCatalogRepository();
  await importBulkCatalog(repository, {
    sourceName: "Promocionales API",
    products: [priced],
  });
  const second = await importBulkCatalog(repository, {
    sourceName: "Promocionales API",
    products: [{ ...priced, supplierCost: 60 }],
  });
  assert.equal(second.created, 0);
  assert.equal(second.updated, 1);
  assert.equal((await repository.listProducts()).length, 1);
  assert.equal((await repository.listPublicProducts())[0].publicPrice, 76.56);
});

test("Postgres bulk import upserts only the chunk without reading full state", async () => {
  const fake = new FakeNeonSql();
  const repository = new PostgresCatalogRepository(fake);
  await importBulkCatalog(repository, {
    sourceName: "Promocionales API",
    products: [priced],
  });
  const second = await importBulkCatalog(repository, {
    sourceName: "Promocionales API",
    products: [{ ...priced, supplierCost: 60 }],
  });
  assert.equal(second.updated, 1);
  assert.equal((await repository.listProducts()).length, 1);
  assert.equal((await repository.listPublicProducts())[0].publicPrice, 76.56);
  const queries = fake.batches.flat().map((query) => query.text);
  assert.equal(
    queries.some((text) =>
      text.startsWith("SELECT namespace,key,data FROM souvenirs_catalog_records"),
    ),
    false,
  );
});

test("Postgres session and run reads do not read full catalog state", async () => {
  const fake = new FakeNeonSql();
  const repository = new PostgresCatalogRepository(fake);
  await repository.saveSession("hash", { expiresAt: Date.now() + 1000 });
  assert.equal((await repository.getSession("hash")).expiresAt > Date.now(), true);
  assert.deepEqual(await repository.listRuns(), []);
  assert.deepEqual(await repository.listPendingImports(), []);
  const queries = fake.batches.flat().map((query) => query.text);
  assert.equal(
    queries.some((text) =>
      text.startsWith("SELECT namespace,key,data FROM souvenirs_catalog_records"),
    ),
    false,
  );
});
