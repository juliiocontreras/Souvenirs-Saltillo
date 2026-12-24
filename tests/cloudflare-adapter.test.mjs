// Capa adaptada a Cloudflare: driver Neon (bytea + guarda optimista),
// webhook de Stripe con `constructEventAsync` y extracción JSON-LD por
// regex. Sin base real ni red: el driver se prueba con el fake de
// tests/neon-fake.mjs y el webhook con el SDK real y claves inventadas.
import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import Stripe from "stripe";
import { FakeNeonSql } from "./neon-fake.mjs";
import { toBytes } from "../packages/core/bytes.mjs";
import { PostgresCatalogRepository } from "../packages/core/repository.mjs";
import { PostgresQuoteRepository } from "../packages/core/quote-repository.mjs";
import {
  PostgresProductImageRepository,
  validateProductImage,
} from "../packages/core/product-images.mjs";
import { PostgresOrderRepository } from "../packages/core/order-repository.mjs";
import {
  extractSupplierProducts,
  extractJsonLd,
  OPEN_GRAPH_MAX_BYTES,
} from "../lib/supplier-scraper.mjs";
import { handleStripeWebhook } from "../lib/checkout-service.mjs";
import { ApiError } from "../lib/admin-auth.mjs";
import { StateOrderRepository } from "../packages/core/order-repository.mjs";
import { MemoryCatalogRepository } from "../packages/core/repository.mjs";

const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);

test("toBytes normaliza Buffer, Uint8Array, hex \\x y base64 en un solo punto", () => {
  assert.deepEqual([...toBytes(png)], [...png]);
  assert.deepEqual([...toBytes(new Uint8Array(png))], [...png]);
  assert.deepEqual([...toBytes("\\x89504e470d0a1a0a01020304")], [...png]);
  assert.deepEqual([...toBytes(png.toString("base64"))], [...png]);
  assert.equal(toBytes(null), null);
  assert.equal(toBytes(undefined), null);
  assert.throws(() => toBytes(123), /binario/);
});

test("Neon quote repository: el logo hace round-trip byte a byte como Buffer", async () => {
  const sql = new FakeNeonSql(),
    repository = new PostgresQuoteRepository(sql),
    quote = {
      id: "00000000-0000-0000-0000-000000000001",
      name: "Cliente",
      reference: "SS-TEST-1",
      createdAt: "2026-11-14T00:00:00.000Z",
    };
  await repository.save(quote, png);
  const logo = await repository.getLogo(quote.id);
  assert.ok(Buffer.isBuffer(logo.data));
  assert.deepEqual(logo.data, png);
  assert.equal(logo.reference, "SS-TEST-1");
});

test("Neon quote repository: el logo se normaliza aunque el endpoint devuelva hex o base64", async () => {
  for (const byteaAs of ["hex", "base64"]) {
    const sql = new FakeNeonSql({ byteaAs }),
      repository = new PostgresQuoteRepository(sql),
      quote = {
        id: "00000000-0000-0000-0000-000000000002",
        name: "Cliente",
        reference: "SS-TEST-2",
        createdAt: "2026-11-14T00:00:00.000Z",
      };
    await repository.save(quote, png);
    const logo = await repository.getLogo(quote.id);
    assert.deepEqual(Buffer.from(logo.data), png);
  }
});

test("Neon product image repository: la foto hace round-trip byte a byte", async () => {
  for (const byteaAs of ["buffer", "hex", "base64"]) {
    const sql = new FakeNeonSql({ byteaAs }),
      repository = new PostgresProductImageRepository(sql),
      image = {
        id: "00000000-0000-0000-0000-000000000003",
        productId: null,
        data: new Uint8Array(png),
        contentType: "image/png",
        filename: "foto.png",
        createdAt: "2026-11-14T00:00:00.000Z",
      };
    assert.equal(validateProductImage(image.data, image.filename).type, "image/png");
    await repository.save(image);
    const saved = await repository.get(image.id);
    assert.deepEqual(Buffer.from(saved.data), png);
    assert.equal(saved.contentType, "image/png");
  }
});

test("Neon order repository: el upsert conserva createdAt y actualiza el total (fix $3::text)", async () => {
  const sql = new FakeNeonSql(),
    repository = new PostgresOrderRepository(sql),
    order = {
      id: "00000000-0000-0000-0000-000000000004",
      stripeSessionId: "cs_test_neon",
      status: "paid",
      totalCents: 15000,
      createdAt: "2026-11-14T00:00:00.000Z",
    };
  const saved = await repository.saveOrder(order);
  assert.equal(saved.totalCents, 15000);
  const again = await repository.saveOrder({
    ...order,
    createdAt: "2099-01-01T00:00:00.000Z",
    totalCents: 39950,
  });
  assert.equal(again.id, saved.id);
  assert.equal(again.totalCents, 39950);
  assert.equal(again.createdAt, saved.createdAt);
  assert.equal(typeof again.updatedAt, "string");
  assert.equal((await repository.listOrders()).length, 1);
  assert.equal(
    await repository.recordStripeEvent("evt_neon_1", "checkout.session.completed"),
    true,
  );
  assert.equal(
    await repository.recordStripeEvent("evt_neon_1", "checkout.session.completed"),
    false,
  );
});

test("bloqueo consultivo: un mutate concurrente sobre otra clave no pierde ningún cambio", async () => {
  const sql = new FakeNeonSql(),
    first = new PostgresCatalogRepository(sql),
    second = new PostgresCatalogRepository(sql);
  await first.initialize();
  // El segundo `mutate` escribe entre la lectura y el lote del primero.
  // Sin guarda optimista no hay reintento: el bloqueo serializa los
  // lotes y, como son claves distintas, ambos cambios quedan.
  sql.beforeTransaction = async () => {
    await second.saveProduct({
      id: "concurrent",
      title: "Concurrente",
      status: "draft",
    });
  };
  await first.recordSupplierCheck("p1", { status: "ok" });
  // 1 init del primero + 1 lote del primero (con el hook dentro: init
  // del segundo + su escritura).
  assert.equal(sql.transactionCount, 4);
  const checks = await first.listSupplierChecks("p1");
  assert.equal(checks.length, 1);
  assert.equal(checks[0].status, "ok");
  assert.equal((await first.getProduct("concurrent")).title, "Concurrente");
});

test("sin guarda optimista: dos mutates concurrentes sobre la misma clave, gana el último en escribir", async () => {
  const sql = new FakeNeonSql(),
    first = new PostgresCatalogRepository(sql),
    second = new PostgresCatalogRepository(sql);
  await first.initialize();
  await first.saveProduct({ id: "shared", title: "Original", status: "draft" });
  await second.initialize();
  // El primer repositorio escribe entre la lectura y el lote del segundo.
  // Sin guarda, el segundo escribe sobre su lectura vieja y pisa el
  // cambio del primero: gana el último en escribir. Es el costo de no
  // tener guarda (el driver HTTP de Neon no admite el truco del `1/0`
  // en el lote); en esta tienda ese solape es despreciable.
  sql.beforeTransaction = async () => {
    await first.saveProduct({ id: "shared", title: "Primero", status: "draft" });
  };
  await second.saveProduct({ id: "shared", title: "Segundo", status: "draft" });
  assert.equal((await first.getProduct("shared")).title, "Segundo");
});

test("mutate sin cambios no toca la base", async () => {
  const sql = new FakeNeonSql(),
    repository = new PostgresCatalogRepository(sql);
  await repository.initialize();
  const before = sql.transactionCount;
  await repository.mutate(() => {});
  assert.equal(sql.transactionCount, before);
});

// --- Webhook de Stripe con el SDK real (claves inventadas, sin red) ---

const WEBHOOK_SECRET = "whsec_inventado_solo_para_pruebas_123456";
const STRIPE_KEY = "sk_test_" + "x".repeat(24);
function realStripe() {
  return new Stripe(STRIPE_KEY, {
    httpClient: Stripe.createFetchHttpClient(),
  });
}
function signPayload(payload) {
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac("sha256", WEBHOOK_SECRET)
    .update(timestamp + "." + payload)
    .digest("hex");
  return `t=${timestamp},v1=${signature}`;
}
function sessionCompletedEvent() {
  return {
    id: "evt_adapter_1",
    type: "checkout.session.completed",
    data: {
      object: {
        id: "cs_adapter_1",
        payment_intent: "pi_adapter_1",
        payment_status: "paid",
        amount_total: 29950,
        currency: "mxn",
        customer_details: { name: "Cliente", email: "cliente@example.test" },
        shipping_details: null,
        shipping_cost: { amount_total: 0 },
      },
    },
  };
}

test("webhook: constructEventAsync con firma válida procesa el pedido", async () => {
  const orders = new StateOrderRepository(new MemoryCatalogRepository()),
    client = realStripe(),
    stripe = {
      webhooks: client.webhooks,
      checkout: {
        sessions: {
          list: async () => ({
            data: [
              {
                description: "Taza Saltillo",
                quantity: 1,
                amount_total: 29950,
                price: {
                  unit_amount: 29950,
                  product: { id: "prod_adapter", metadata: {} },
                },
              },
            ],
          }),
        },
      },
    },
    payload = JSON.stringify(sessionCompletedEvent());
  const result = await handleStripeWebhook({
    rawBody: payload,
    signature: signPayload(payload),
    stripe,
    orders,
    webhookSecret: WEBHOOK_SECRET,
  });
  assert.equal(result.eventId, "evt_adapter_1");
  assert.equal(result.duplicate, false);
  assert.ok(result.orderId);
  assert.equal((await orders.listOrders()).length, 1);
  assert.equal(await orders.hasStripeEvent("evt_adapter_1"), true);
  const again = await handleStripeWebhook({
    rawBody: payload,
    signature: signPayload(payload),
    stripe,
    orders,
    webhookSecret: WEBHOOK_SECRET,
  });
  assert.equal(again.duplicate, true);
  assert.equal((await orders.listOrders()).length, 1);
});

test("webhook: constructEventAsync con firma mala rechaza sin tocar pedidos", async () => {
  const orders = new StateOrderRepository(new MemoryCatalogRepository()),
    payload = JSON.stringify(sessionCompletedEvent());
  await assert.rejects(
    handleStripeWebhook({
      rawBody: payload,
      signature: "t=1,v1=00",
      stripe: realStripe(),
      orders,
      webhookSecret: WEBHOOK_SECRET,
    }),
    (error) => error instanceof ApiError && error.status === 400,
  );
  assert.equal(await orders.hasStripeEvent("evt_adapter_1"), false);
  assert.deepEqual(await orders.listOrders(), []);
});

test("webhook: el servicio usa solo la API asíncrona (sin constructEvent síncrono)", async () => {
  const orders = new StateOrderRepository(new MemoryCatalogRepository()),
    client = realStripe(),
    stripe = {
      // Sin `constructEvent`: si el servicio llamara a la API síncrona,
      // fallaría con TypeError en vez de procesar el evento.
      webhooks: { constructEventAsync: client.webhooks.constructEventAsync.bind(client.webhooks) },
      checkout: { sessions: { list: async () => ({ data: [] }) } },
    },
    payload = JSON.stringify(sessionCompletedEvent());
  const result = await handleStripeWebhook({
    rawBody: payload,
    signature: signPayload(payload),
    stripe,
    orders,
    webhookSecret: WEBHOOK_SECRET,
  });
  assert.equal(result.eventId, "evt_adapter_1");
});

// --- JSON-LD por regex (R4) ---

function jsonLdPage({ fillerBytes = 300000, product = true, og = false } = {}) {
  const script = product
    ? `<script type="application/ld+json">${JSON.stringify({
        "@context": "https://schema.org",
        "@type": "Product",
        name: "Taza de prueba",
        description: "Taza cerámica 350 ml",
        image: ["https://images.example.com/mug.png"],
        offers: {
          "@type": "Offer",
          price: 1099,
          priceCurrency: "MXN",
          availability: "https://schema.org/InStock",
        },
      })}</script>`
    : "";
  const meta = og
    ? `<meta property="og:type" content="product"><meta property="og:title" content="Taza OG"><meta property="product:price:amount" content="899"><meta property="product:price:currency" content="MXN">`
    : "";
  const filler = "<div>" + "x".repeat(Math.max(0, fillerBytes)) + "</div>";
  return `<html><head>${script}${meta}</head><body>${filler}</body></html>`;
}

test("JSON-LD por regex extrae el producto de una página grande sin construir el DOM", () => {
  const html = jsonLdPage({ fillerBytes: 300000 });
  assert.equal(html.length > 300000, true);
  const blocks = extractJsonLd(html);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0]["@type"], "Product");
  const options = extractSupplierProducts(html, "https://supplier.example.com/p");
  assert.equal(options.length, 1);
  assert.equal(options[0].title, "Taza de prueba");
  assert.equal(options[0].supplierCost, 1099);
  assert.equal(options[0].method, "json_ld");
});

test("JSON-LD por regex encuentra varios bloques y filtra el Product", () => {
  const html =
    `<script type="application/ld+json">${JSON.stringify({ "@type": "Organization", name: "Tienda" })}</script>` +
    `<script type='application/ld+json'>${JSON.stringify({
      "@type": "Product",
      name: "Taza",
      offers: { "@type": "Offer", price: 100, priceCurrency: "MXN" },
    })}</script>`;
  const options = extractSupplierProducts(html, "https://supplier.example.com/p");
  assert.equal(options.length, 1);
  assert.equal(options[0].title, "Taza");
});

test("sin JSON-LD, el fallback Open Graph no parsea páginas grandes (límite CPU Free)", () => {
  const html = jsonLdPage({ product: false, og: true, fillerBytes: 300000 });
  assert.equal(html.length > OPEN_GRAPH_MAX_BYTES, true);
  assert.deepEqual(
    extractSupplierProducts(html, "https://supplier.example.com/p"),
    [],
  );
});

test("sin JSON-LD, el fallback Open Graph sigue funcionando en páginas pequeñas", () => {
  const html = jsonLdPage({ product: false, og: true, fillerBytes: 100 });
  const options = extractSupplierProducts(html, "https://supplier.example.com/p");
  assert.equal(options.length, 1);
  assert.equal(options[0].title, "Taza OG");
  assert.equal(options[0].method, "open_graph");
  assert.equal(options[0].supplierCost, 899);
});
