import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
  D1CatalogRepository,
  D1QuoteRepository,
  D1OrderRepository,
  D1ProductImageRepository,
} from "../packages/core/d1-repository.mjs";
import { importBulkCatalog } from "../lib/bulk-catalog-service.mjs";

// Fake mínimo de D1 (prepare/bind/all/first/run/batch) sobre node:sqlite,
// con la misma semántica SQL que usa el adaptador.
class FakeD1Statement {
  constructor(db, sql, params = []) {
    this.db = db;
    this.sql = sql;
    this.params = params;
  }
  bind(...params) {
    return new FakeD1Statement(
      this.db,
      this.sql,
      params.map((p) => (p instanceof Uint8Array ? Buffer.from(p) : p)),
    );
  }
  async all() {
    return { results: this.db.prepare(this.sql).all(...this.params) };
  }
  async first() {
    return this.db.prepare(this.sql).get(...this.params) ?? null;
  }
  async run() {
    const info = this.db.prepare(this.sql).run(...this.params);
    return { meta: { changes: Number(info.changes) } };
  }
}
class FakeD1 {
  constructor() {
    this.db = new DatabaseSync(":memory:");
  }
  prepare(sql) {
    return new FakeD1Statement(this.db, sql);
  }
  async batch(statements) {
    const results = [];
    for (const statement of statements) results.push(await statement.run());
    return results;
  }
}

test("D1 catalog: bulk import, public list, sourceKey lookup, mutate diff", async () => {
  const repository = new D1CatalogRepository(new FakeD1());
  const summary = await importBulkCatalog(repository, {
    sourceName: "Promocionales API",
    pricing: { taxPercent: 16, markupPercent: 10, minQuantity: 50, maxQuantity: 149 },
    products: [
      {
        title: "Bore OF-350000",
        description: "Libreta ecológica.",
        category: "Oficina",
        subcategory: "Libretas",
        images: ["https://example.com/bore.jpg"],
        supplierUrl: "https://promocionalesapi.com/catalogo/oficina/bore-of-350000",
        sku: "OF-350000",
        supplierCost: 56,
        currency: "MXN",
      },
      {
        title: "RQ-008",
        description: "Bolígrafo Everest.",
        category: "Oficina",
        subcategory: "Plumas",
        images: ["https://example.com/rq.jpg"],
        supplierUrl: "https://enlacepublicidad.com/product/rq-008/",
        sku: "RQ-008",
        supplierCost: null,
        currency: "MXN",
      },
    ],
  });
  assert.equal(summary.published, 1);
  assert.equal(summary.drafts, 1);
  const publicProducts = await repository.listPublicProducts();
  assert.equal(publicProducts.length, 1);
  assert.equal(publicProducts[0].publicPrice, 71.46);
  assert.equal(publicProducts[0].supplierCost, undefined);
  // Idempotente por sourceKey: reimportar actualiza, no duplica.
  await importBulkCatalog(repository, {
    sourceName: "Promocionales API",
    pricing: { taxPercent: 16, markupPercent: 10, minQuantity: 50, maxQuantity: 149 },
    products: [
      {
        title: "Bore OF-350000",
        description: "Libreta ecológica.",
        category: "Oficina",
        subcategory: "Libretas",
        images: ["https://example.com/bore.jpg"],
        supplierUrl: "https://promocionalesapi.com/catalogo/oficina/bore-of-350000",
        sku: "OF-350000",
        supplierCost: 60,
        currency: "MXN",
      },
    ],
  });
  assert.equal((await repository.listProducts()).length, 2);
  assert.equal((await repository.listPublicProducts())[0].publicPrice, 76.56);
  // mutate: sesiones, intentos y borrado por diff.
  await repository.saveSession("hash1", { expiresAt: Date.now() + 1000 });
  assert.ok(await repository.getSession("hash1"));
  assert.equal(await repository.loginAttempt("admin-login"), true);
  await repository.mutate((state) => {
    delete state.attempts["admin-login"];
  });
  const state = await repository.read();
  assert.equal(state.attempts["admin-login"], undefined);
  assert.ok(state.sessions.hash1);
  assert.equal(Object.keys(state.products).length, 2);
});

test("D1 quotes: save idempotente, logo BLOB y setStatus", async () => {
  const repository = new D1QuoteRepository(new FakeD1());
  const quote = {
    id: crypto.randomUUID(),
    reference: "SS-TEST",
    createdAt: new Date().toISOString(),
    status: "nueva",
    logo: { name: "logo.png", type: "image/png" },
  };
  const logo = new Uint8Array([137, 80, 78, 71]);
  const receipt = await repository.save(quote, logo);
  assert.equal(receipt.reference, "SS-TEST");
  const again = await repository.save({ ...quote, reference: "OTRA" }, null);
  assert.equal(again.reference, "SS-TEST");
  assert.equal((await repository.list()).length, 1);
  const saved = await repository.getLogo(quote.id);
  assert.deepEqual([...saved.data], [137, 80, 78, 71]);
  assert.deepEqual(await repository.setStatus(quote.id, "atendida"), {
    id: quote.id,
    status: "atendida",
  });
  assert.equal(await repository.setStatus(crypto.randomUUID(), "x"), null);
});

test("D1 orders: upsert conserva createdAt y eventos Stripe idempotentes", async () => {
  const repository = new D1OrderRepository(new FakeD1());
  const order = {
    id: crypto.randomUUID(),
    stripeSessionId: "cs_test_1",
    status: "pending",
    createdAt: "2026-12-15T00:00:00.000Z",
  };
  await repository.saveOrder(order);
  const updated = await repository.saveOrder({ ...order, status: "paid" });
  assert.equal(updated.createdAt, order.createdAt);
  assert.equal(updated.status, "paid");
  assert.equal(
    (await repository.getOrderBySession("cs_test_1")).status,
    "paid",
  );
  assert.equal((await repository.listOrders()).length, 1);
  assert.equal(await repository.hasStripeEvent("evt_1"), false);
  assert.equal(await repository.recordStripeEvent("evt_1", "checkout.session.completed"), true);
  assert.equal(await repository.recordStripeEvent("evt_1", "checkout.session.completed"), false);
  assert.equal(await repository.hasStripeEvent("evt_1"), true);
});

test("D1 product images: round-trip BLOB", async () => {
  const repository = new D1ProductImageRepository(new FakeD1());
  const image = {
    id: crypto.randomUUID(),
    productId: crypto.randomUUID(),
    data: new Uint8Array([255, 216, 255, 224]),
    contentType: "image/jpeg",
    filename: "foto.jpg",
    createdAt: new Date().toISOString(),
  };
  const receipt = await repository.save(image);
  assert.equal(receipt.contentType, "image/jpeg");
  const saved = await repository.get(image.id);
  assert.deepEqual([...saved.data], [255, 216, 255, 224]);
  assert.equal(saved.filename, "foto.jpg");
  assert.equal(await repository.get(crypto.randomUUID()), null);
});
