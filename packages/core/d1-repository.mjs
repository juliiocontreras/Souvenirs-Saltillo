// Repositorios Cloudflare D1 (SQLite). Misma interfaz que las variantes
// Postgres de repository.mjs / quote-repository.mjs / order-repository.mjs
// / product-images.mjs, para que los stores elijan D1 cuando existe el
// binding DB sin tocar el resto de la app.
//
// Migración 2026-12-15: Neon suspendió la base por cuota gratuita (402) y
// Julio decidió migrar directo a D1 gratis. Las tablas conservan los
// nombres de Postgres; `data` pasa de jsonb a TEXT (JSON) y los bytea a
// BLOB. Pedidos/cotizaciones/fotos históricas quedaron inaccesibles en
// Neon: estas tablas arrancan vacías, sin datos inventados.
import { CatalogRepository } from "./repository.mjs";
import { importSummary } from "./imports.mjs";
import { toBytes } from "./bytes.mjs";

const empty = () => ({
  products: {},
  checks: {},
  alternatives: {},
  drafts: {},
  sessions: {},
  attempts: {},
  runs: {},
  leases: {},
  searchUsage: {},
  settings: {},
});
const copy = (value) => structuredClone(value);
const parse = (value) =>
  typeof value === "string" ? JSON.parse(value) : value;

export const D1_SCHEMA = [
  "CREATE TABLE IF NOT EXISTS souvenirs_catalog_records (namespace TEXT NOT NULL, key TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(namespace,key))",
  "CREATE INDEX IF NOT EXISTS idx_catalog_source_key ON souvenirs_catalog_records(namespace, json_extract(data,'$.sourceKey'))",
  "CREATE TABLE IF NOT EXISTS souvenirs_quote_requests (id TEXT PRIMARY KEY, data TEXT NOT NULL, logo_data BLOB)",
  "CREATE TABLE IF NOT EXISTS souvenirs_product_images (id TEXT PRIMARY KEY, product_id TEXT, data BLOB NOT NULL, content_type TEXT NOT NULL, filename TEXT NOT NULL, created_at TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS souvenirs_orders (id TEXT PRIMARY KEY, data TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS souvenirs_stripe_events (id TEXT PRIMARY KEY, data TEXT NOT NULL)",
];

async function initialize(db, holder) {
  holder.ready ||= db
    .batch(D1_SCHEMA.map((sql) => db.prepare(sql)))
    .catch((error) => {
      holder.ready = null;
      throw error;
    });
  await holder.ready;
}

const UPSERT_RECORD =
  "INSERT INTO souvenirs_catalog_records(namespace,key,data) VALUES(?1,?2,?3) ON CONFLICT(namespace,key) DO UPDATE SET data=excluded.data";

export class D1CatalogRepository extends CatalogRepository {
  constructor(db) {
    super();
    this.db = db;
    this.ready = null;
  }
  async initialize() {
    await initialize(this.db, this);
  }
  async read() {
    await this.initialize();
    const { results } = await this.db
      .prepare(
        "SELECT namespace,key,data FROM souvenirs_catalog_records ORDER BY namespace,key",
      )
      .all();
    const state = empty();
    for (const row of results)
      if (state[row.namespace]) state[row.namespace][row.key] = parse(row.data);
    return state;
  }
  async listProducts() {
    await this.initialize();
    const { results } = await this.db
      .prepare(
        "SELECT data FROM souvenirs_catalog_records WHERE namespace=?1 ORDER BY key",
      )
      .bind("products")
      .all();
    return results
      .map((row) => parse(row.data))
      .sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
  }
  async getProduct(id) {
    if (typeof id !== "string" || !id) return null;
    return this.getRecord("products", id);
  }
  async findProductsBySourceKeys(sourceKeys) {
    if (!sourceKeys.length) return [];
    await this.initialize();
    const placeholders = sourceKeys.map((_, i) => `?${i + 2}`).join(",");
    const { results } = await this.db
      .prepare(
        `SELECT data FROM souvenirs_catalog_records WHERE namespace=?1 AND json_extract(data,'$.sourceKey') IN (${placeholders})`,
      )
      .bind("products", ...sourceKeys)
      .all();
    return results.map((row) => parse(row.data));
  }
  async saveProductsBulk(products) {
    await this.initialize();
    for (let i = 0; i < products.length; i += 100)
      await this.db.batch(
        products
          .slice(i, i + 100)
          .map((product) =>
            this.db
              .prepare(UPSERT_RECORD)
              .bind("products", product.id, JSON.stringify(product)),
          ),
      );
    return products;
  }
  async getRecord(namespace, key) {
    await this.initialize();
    const row = await this.db
      .prepare(
        "SELECT data FROM souvenirs_catalog_records WHERE namespace=?1 AND key=?2",
      )
      .bind(namespace, key)
      .first();
    return row ? parse(row.data) : null;
  }
  async listNamespace(namespace) {
    await this.initialize();
    const { results } = await this.db
      .prepare(
        "SELECT data FROM souvenirs_catalog_records WHERE namespace=?1 ORDER BY key",
      )
      .bind(namespace)
      .all();
    return results.map((row) => parse(row.data));
  }
  async saveRecord(namespace, key, value) {
    await this.initialize();
    await this.db
      .prepare(UPSERT_RECORD)
      .bind(namespace, key, JSON.stringify(value))
      .run();
    return value;
  }
  async deleteRecord(namespace, key) {
    await this.initialize();
    await this.db
      .prepare(
        "DELETE FROM souvenirs_catalog_records WHERE namespace=?1 AND key=?2",
      )
      .bind(namespace, key)
      .run();
  }
  async getContactSettings() {
    return (await this.getRecord("settings", "publicContact")) || null;
  }
  async searchUsage(provider, now = Date.now()) {
    const month = new Date(now).toISOString().slice(0, 7);
    return (
      (await this.getRecord("searchUsage", provider + ":" + month)) || {
        provider,
        month,
        used: 0,
      }
    );
  }
  async listSupplierChecks(id) {
    return (await this.getRecord("checks", id)) || [];
  }
  async listAlternatives(id) {
    return (await this.getRecord("alternatives", id)) || [];
  }
  async getDraft(id) {
    return typeof id === "string" && id ? this.getRecord("drafts", id) : null;
  }
  async listPendingImports() {
    return (await this.listNamespace("drafts"))
      .filter((draft) => draft.status === "preview")
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""))
      .map(importSummary);
  }
  async listDrafts() {
    return (await this.listNamespace("drafts")).sort((a, b) =>
      (b.createdAt || "").localeCompare(a.createdAt || ""),
    );
  }
  async listQueuedImports() {
    return (await this.listNamespace("drafts"))
      .filter((draft) => draft.status === "queued")
      .sort((a, b) => (a.createdAt || "").localeCompare(b.createdAt || ""))
      .map((draft) => ({
        id: draft.id,
        sourceUrl: draft.sourceUrl,
        status: "queued",
        attempts: draft.attempts || 0,
        lastError: draft.lastError || null,
        failedAt: draft.failedAt || null,
        createdAt: draft.createdAt,
      }));
  }
  async getSession(hash) {
    return this.getRecord("sessions", hash);
  }
  async saveSession(hash, session) {
    return this.saveRecord("sessions", hash, session);
  }
  async deleteSession(hash) {
    return this.deleteRecord("sessions", hash);
  }
  async loginAttempt(key, now = Date.now()) {
    const current = await this.getRecord("attempts", key);
    const value =
      current && current.until > now
        ? current
        : { count: 0, until: now + 15 * 60 * 1000 };
    if (value.count >= 10) return false;
    value.count++;
    await this.saveRecord("attempts", key, value);
    return true;
  }
  async listRuns() {
    return (await this.listNamespace("runs")).sort((a, b) =>
      b.startedAt.localeCompare(a.startedAt),
    );
  }
  // Mismo contrato que PostgresCatalogRepository.mutate: lee el estado,
  // aplica el cambio y escribe solo el diff, en lotes (batch es
  // transaccional en D1). Sin bloqueo consultivo: D1 serializa escrituras.
  async mutate(change) {
    await this.initialize();
    const { results } = await this.db
      .prepare(
        "SELECT namespace,key,data FROM souvenirs_catalog_records ORDER BY namespace,key",
      )
      .all();
    const state = empty(),
      before = new Map();
    for (const row of results)
      if (state[row.namespace]) {
        state[row.namespace][row.key] = parse(row.data);
        before.set(row.namespace + ":" + row.key, row.data);
      }
    const result = change(state),
      after = new Set(),
      statements = [];
    for (const [namespace, records] of Object.entries(state))
      for (const [key, value] of Object.entries(records)) {
        const identity = namespace + ":" + key,
          data = JSON.stringify(value);
        after.add(identity);
        if (before.get(identity) !== data)
          statements.push(
            this.db.prepare(UPSERT_RECORD).bind(namespace, key, data),
          );
      }
    for (const row of results)
      if (state[row.namespace] && !after.has(row.namespace + ":" + row.key))
        statements.push(
          this.db
            .prepare(
              "DELETE FROM souvenirs_catalog_records WHERE namespace=?1 AND key=?2",
            )
            .bind(row.namespace, row.key),
        );
    for (let i = 0; i < statements.length; i += 100)
      await this.db.batch(statements.slice(i, i + 100));
    return copy(result);
  }
}

export class D1QuoteRepository {
  constructor(db) {
    this.db = db;
    this.ready = null;
  }
  async initialize() {
    await initialize(this.db, this);
  }
  async save(quote, logoData = null) {
    await this.initialize();
    // Idempotente como Postgres: si el id ya existe se devuelve el recibo
    // guardado, sin sobrescribir.
    await this.db
      .prepare(
        "INSERT INTO souvenirs_quote_requests(id,data,logo_data) VALUES(?1,?2,?3) ON CONFLICT(id) DO NOTHING",
      )
      .bind(quote.id, JSON.stringify(quote), logoData)
      .run();
    const row = await this.db
      .prepare("SELECT data FROM souvenirs_quote_requests WHERE id=?1")
      .bind(quote.id)
      .first();
    const saved = parse(row.data);
    return {
      id: saved.id,
      reference: saved.reference,
      createdAt: saved.createdAt,
    };
  }
  async list() {
    await this.initialize();
    const { results } = await this.db
      .prepare(
        "SELECT data FROM souvenirs_quote_requests ORDER BY json_extract(data,'$.createdAt') DESC LIMIT 200",
      )
      .all();
    return results.map((row) => parse(row.data));
  }
  async getLogo(id) {
    await this.initialize();
    const row = await this.db
      .prepare(
        "SELECT logo_data AS data, data AS quote FROM souvenirs_quote_requests WHERE id=?1 AND logo_data IS NOT NULL",
      )
      .bind(id)
      .first();
    if (!row) return null;
    const quote = parse(row.quote);
    return { data: toBytes(row.data), meta: quote.logo, reference: quote.reference };
  }
  async setStatus(id, status) {
    await this.initialize();
    const row = await this.db
      .prepare("SELECT data FROM souvenirs_quote_requests WHERE id=?1")
      .bind(id)
      .first();
    if (!row) return null;
    const quote = {
      ...parse(row.data),
      status,
      updatedAt: new Date().toISOString(),
    };
    await this.db
      .prepare("UPDATE souvenirs_quote_requests SET data=?2 WHERE id=?1")
      .bind(id, JSON.stringify(quote))
      .run();
    return { id, status };
  }
}

export class D1OrderRepository {
  constructor(db) {
    this.db = db;
    this.ready = null;
  }
  async initialize() {
    await initialize(this.db, this);
  }
  async saveOrder(order) {
    await this.initialize();
    const previous = await this.getOrder(order.id);
    const saved = {
      ...order,
      createdAt: previous?.createdAt || order.createdAt,
      updatedAt: new Date().toISOString(),
    };
    await this.db
      .prepare(
        "INSERT INTO souvenirs_orders(id,data) VALUES(?1,?2) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
      )
      .bind(order.id, JSON.stringify(saved))
      .run();
    return saved;
  }
  async getOrder(id) {
    await this.initialize();
    const row = await this.db
      .prepare("SELECT data FROM souvenirs_orders WHERE id=?1")
      .bind(id)
      .first();
    return row ? parse(row.data) : null;
  }
  async getOrderBySession(sessionId) {
    await this.initialize();
    const row = await this.db
      .prepare(
        "SELECT data FROM souvenirs_orders WHERE json_extract(data,'$.stripeSessionId')=?1",
      )
      .bind(sessionId)
      .first();
    return row ? parse(row.data) : null;
  }
  async listOrders() {
    await this.initialize();
    const { results } = await this.db
      .prepare(
        "SELECT data FROM souvenirs_orders ORDER BY json_extract(data,'$.createdAt') DESC LIMIT 200",
      )
      .all();
    return results.map((row) => parse(row.data));
  }
  async hasStripeEvent(eventId) {
    await this.initialize();
    const row = await this.db
      .prepare("SELECT 1 AS found FROM souvenirs_stripe_events WHERE id=?1")
      .bind(eventId)
      .first();
    return Boolean(row);
  }
  async recordStripeEvent(eventId, type) {
    await this.initialize();
    const result = await this.db
      .prepare(
        "INSERT INTO souvenirs_stripe_events(id,data) VALUES(?1,?2) ON CONFLICT(id) DO NOTHING",
      )
      .bind(
        eventId,
        JSON.stringify({
          id: eventId,
          type,
          processedAt: new Date().toISOString(),
        }),
      )
      .run();
    return (result.meta?.changes ?? 0) > 0;
  }
}

export class D1ProductImageRepository {
  constructor(db) {
    this.db = db;
    this.ready = null;
  }
  async initialize() {
    await initialize(this.db, this);
  }
  async save(image) {
    await this.initialize();
    await this.db
      .prepare(
        "INSERT INTO souvenirs_product_images(id,product_id,data,content_type,filename,created_at) VALUES(?1,?2,?3,?4,?5,?6)",
      )
      .bind(
        image.id,
        image.productId || null,
        image.data,
        image.contentType,
        image.filename,
        image.createdAt,
      )
      .run();
    return {
      id: image.id,
      productId: image.productId,
      contentType: image.contentType,
      filename: image.filename,
      createdAt: image.createdAt,
    };
  }
  async get(id) {
    await this.initialize();
    const row = await this.db
      .prepare(
        "SELECT id,product_id AS productId,data,content_type AS contentType,filename,created_at AS createdAt FROM souvenirs_product_images WHERE id=?1",
      )
      .bind(id)
      .first();
    return row ? { ...row, data: toBytes(row.data) } : null;
  }
}
