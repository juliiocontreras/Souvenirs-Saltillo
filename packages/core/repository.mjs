import { toPublicProduct } from "./catalog.mjs";
import { validateContactSettings } from "./contact.mjs";
import { importSummary } from "./imports.mjs";

// `node:fs`/`node:path` solo se cargan bajo demanda dentro de la variante
// de archivo (desarrollo local): el bundle del Worker nunca debe incluir
// `node:fs` ni siquiera como stub. En producción esa variante no se
// instancia (el store lanza antes si no hay DATABASE_URL).
let nodeFs = null,
  nodePath = null;
async function nodeModules() {
  nodeFs ||= await import("node:fs/promises");
  nodePath ||= await import("node:path");
  return { fs: nodeFs, path: nodePath };
}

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
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class CatalogRepository {
  async getContactSettings() {
    return (await this.read()).settings?.publicContact || null;
  }
  async saveContactSettings(input) {
    const settings = validateContactSettings(input);
    return this.mutate((state) => {
      state.settings ||= {};
      state.settings.publicContact = {
        ...settings,
        updatedAt: new Date().toISOString(),
      };
      return state.settings.publicContact;
    });
  }
  async searchUsage(provider, now = Date.now()) {
    const month = new Date(now).toISOString().slice(0, 7);
    return (await this.read()).searchUsage?.[provider + ':' + month] ||
      { provider, month, used: 0 };
  }
  async reserveSearch(provider, limit, now = Date.now()) {
    const month = new Date(now).toISOString().slice(0, 7);
    return this.mutate((state) => {
      state.searchUsage ||= {};
      const key = provider + ':' + month;
      const usage = (state.searchUsage[key] ||= { provider, month, used: 0 });
      if (usage.used >= limit) return false;
      usage.used++;
      return true;
    });
  }
  async saveProduct(product) {
    if (
      typeof product.id !== "string" ||
      !product.id ||
      product.id === "__proto__"
    )
      throw new Error("Valid product id required");
    return this.mutate((state) => {
      const old = state.products[product.id];
      state.products[product.id] = {
        ...old,
        ...product,
        status: product.status || old?.status || "draft",
        updatedAt: new Date().toISOString(),
      };
      return state.products[product.id];
    });
  }
  async getProduct(id) {
    const products = (await this.read()).products;
    return typeof id === "string" && Object.hasOwn(products, id)
      ? products[id]
      : null;
  }
  async listProducts() {
    return Object.values((await this.read()).products).sort((a, b) =>
      (b.updatedAt || "").localeCompare(a.updatedAt || ""),
    );
  }
  async listPublicProducts() {
    return (await this.listProducts())
      .filter((p) => p.status === "published")
      .map(toPublicProduct);
  }
  async recordSupplierCheck(id, check) {
    return this.mutate((state) => {
      const list = (state.checks[id] ||= []);
      list.push({ id: crypto.randomUUID(), ...check });
      state.checks[id] = list.slice(-200);
      return check;
    });
  }
  async listSupplierChecks(id) {
    return (await this.read()).checks[id] || [];
  }
  async saveAlternative(id, candidate) {
    return this.mutate((state) => {
      const list = (state.alternatives[id] ||= []);
      const existing = list.findIndex(
        (a) =>
          a.url === candidate.url && a.identityKey === candidate.identityKey,
      );
      const value = {
        id: existing >= 0 ? list[existing].id : crypto.randomUUID(),
        ...candidate,
      };
      if (existing >= 0) list[existing] = value;
      else list.push(value);
      state.alternatives[id] = list.slice(-20);
      return value;
    });
  }
  async listAlternatives(id) {
    return (await this.read()).alternatives[id] || [];
  }
  async saveDraft(draft) {
    return this.mutate((state) => {
      state.drafts[draft.id] = draft;
      const ids = Object.keys(state.drafts).sort((a, b) =>
        (state.drafts[b].createdAt || "").localeCompare(
          state.drafts[a].createdAt || "",
        ),
      );
      for (const id of ids.slice(100)) delete state.drafts[id];
      return draft;
    });
  }
  async getDraft(id) {
    const drafts = (await this.read()).drafts;
    return typeof id === "string" && Object.hasOwn(drafts, id) ? drafts[id] : null;
  }
  async listPendingImports() {
    return Object.values((await this.read()).drafts)
      .filter(draft => draft.status === "preview")
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""))
      .map(importSummary);
  }
  async listDrafts() {
    return Object.values((await this.read()).drafts).sort((a, b) =>
      (b.createdAt || "").localeCompare(a.createdAt || ""),
    );
  }
  // Cola de importación por lotes: borradores con status "queued", del más
  // antiguo al más reciente, con solo los campos que muestra el panel.
  async listQueuedImports() {
    return Object.values((await this.read()).drafts)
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
  async deleteDraft(id) {
    return this.mutate((state) => {
      delete state.drafts[id];
    });
  }
  async getSession(hash) {
    return (await this.read()).sessions[hash] || null;
  }
  async saveSession(hash, session) {
    return this.mutate((state) => {
      for (const [id, value] of Object.entries(state.sessions))
        if (value.expiresAt <= Date.now()) delete state.sessions[id];
      state.sessions[hash] = session;
      return session;
    });
  }
  async deleteSession(hash) {
    return this.mutate((state) => {
      delete state.sessions[hash];
    });
  }
  async loginAttempt(key, now = Date.now()) {
    return this.mutate((state) => {
      for (const [id, value] of Object.entries(state.attempts))
        if (value.until <= now) delete state.attempts[id];
      const value = (state.attempts[key] ||= {
        count: 0,
        until: now + 15 * 60 * 1000,
      });
      if (value.count >= 10) return false;
      value.count++;
      return true;
    });
  }
  async acquireLease(name, owner, ttl = 120000) {
    return this.mutate((state) => {
      if (state.leases[name]?.expiresAt > Date.now()) return false;
      state.leases[name] = { owner, expiresAt: Date.now() + ttl };
      return true;
    });
  }
  async renewLease(name, owner) {
    return this.mutate((state) => {
      if (state.leases[name]?.owner === owner)
        state.leases[name].expiresAt = Date.now() + 120000;
    });
  }
  async releaseLease(name, owner) {
    return this.mutate((state) => {
      if (state.leases[name]?.owner === owner) delete state.leases[name];
    });
  }
  async saveRun(run) {
    return this.mutate((state) => {
      state.runs[run.id] = run;
      const keys = Object.keys(state.runs).sort((a, b) =>
        state.runs[b].startedAt.localeCompare(state.runs[a].startedAt),
      );
      for (const key of keys.slice(50)) delete state.runs[key];
      return run;
    });
  }
  async listRuns() {
    return Object.values((await this.read()).runs).sort((a, b) =>
      b.startedAt.localeCompare(a.startedAt),
    );
  }
}

export class MemoryCatalogRepository extends CatalogRepository {
  constructor() {
    super();
    this.state = empty();
  }
  async read() {
    return copy(this.state);
  }
  async mutate(change) {
    const result = change(this.state);
    return copy(result);
  }
}

export class FileCatalogRepository extends CatalogRepository {
  constructor(file) {
    super();
    this.file = file;
  }
  async read() {
    const { fs, path } = await nodeModules(),
      file = path.resolve(this.file);
    try {
      return { ...empty(), ...JSON.parse(await fs.readFile(file, "utf8")) };
    } catch (error) {
      if (error.code === "ENOENT") return empty();
      throw error;
    }
  }
  async mutate(change) {
    const { fs, path } = await nodeModules(),
      file = path.resolve(this.file);
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    const lockPath = file + ".lock",
      end = Date.now() + 10000;
    let lock;
    while (!lock) {
      try {
        lock = await fs.open(lockPath, "wx", 0o600);
      } catch (error) {
        if (error.code !== "EEXIST") throw error;
        const info = await fs.stat(lockPath).catch(() => null);
        if (info && Date.now() - info.mtimeMs > 60000)
          await fs.unlink(lockPath).catch(() => {});
        if (Date.now() >= end)
          throw new Error("Catalog storage is busy; retry shortly");
        await wait(25);
      }
    }
    const temp = file + "." + crypto.randomUUID() + ".tmp";
    try {
      const state = await this.read(),
        result = change(state);
      await fs.writeFile(temp, JSON.stringify(state), { mode: 0o600 });
      await fs.rename(temp, file);
      return copy(result);
    } finally {
      await fs.unlink(temp).catch(() => {});
      await lock.close();
      await fs.unlink(lockPath).catch(() => {});
    }
  }
}

// Concurrencia: SOLO el bloqueo consultivo. NO hay guarda optimista.
// Se probaron 4 formas de guarda (comparación jsonb del estado completo,
// versión por parámetro, versión literal con y sin comillas, y CASE con
// 1/0) y TODAS fallaban en el Worker: el lote devolvía división por cero
// en los 3 reintentos aunque la condición fuera falsa (verificado en la
// consola de Neon: sin fila `__meta` y con la comparación en falso, y en
// el tail del Worker). Sin guarda el lote funciona (login 401 correcto,
// 2026-12-03). El driver HTTP de Neon evalúa el `1/0` del lote aunque la
// condición no se cumpla, así que el truco de la guarda es incompatible
// con él (en Render, con el driver `pg`, la misma guarda sí funcionaba).
// El bloqueo consultivo serializa los lotes: dos `mutate` no escriben a
// la vez. Queda una carrera residual (leer y luego escribir con el estado
// ya cambiado por otro `mutate`) que puede perder una escritura si dos
// mutates se solapan en esa ventana; en esta tienda (un admin, monitor
// secuencial, cotizaciones esporádicas) ese solape es despreciable y se
// prefiere a un login que nunca funciona.
const ADVISORY_LOCK = 672215490;

export class PostgresCatalogRepository extends CatalogRepository {
  // `sql` es el cliente HTTP de Neon (`neon(DATABASE_URL)`): `sql.query`
  // devuelve las filas y `sql.transaction([...])` ejecuta el lote en una
  // sola transacción no interactiva.
  constructor(sql) {
    super();
    this.sql = sql;
    this.ready = null;
  }
  async close() {
    // El driver HTTP no tiene conexiones que cerrar.
  }
  async initialize() {
    this.ready ||= this.sql
      .transaction([
        this.sql.query("SELECT pg_advisory_xact_lock($1)", [ADVISORY_LOCK]),
        this.sql.query(
          "CREATE TABLE IF NOT EXISTS souvenirs_catalog_records (namespace text NOT NULL, key text NOT NULL, data jsonb NOT NULL, PRIMARY KEY(namespace,key))",
        ),
      ])
      .catch((error) => {
        this.ready = null;
        throw error;
      });
    await this.ready;
  }
  async read() {
    await this.initialize();
    const rows = await this.sql.query(
      "SELECT namespace,key,data FROM souvenirs_catalog_records ORDER BY namespace,key",
    );
    const state = empty();
    for (const row of rows)
      if (state[row.namespace]) state[row.namespace][row.key] = row.data;
    return state;
  }
  async listProducts() {
    await this.initialize();
    const rows = await this.sql.query(
      "SELECT key,data FROM souvenirs_catalog_records WHERE namespace=$1 ORDER BY key",
      ["products"],
    );
    return rows
      .map((row) => row.data)
      .sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
  }
  async getProduct(id) {
    if (typeof id !== "string" || !id) return null;
    await this.initialize();
    const rows = await this.sql.query(
      "SELECT data FROM souvenirs_catalog_records WHERE namespace=$1 AND key=$2",
      ["products", id],
    );
    return rows[0]?.data || null;
  }
  async findProductsBySourceKeys(sourceKeys) {
    if (!sourceKeys.length) return [];
    await this.initialize();
    const placeholders = sourceKeys.map((_, index) => `$${index + 2}`).join(",");
    const rows = await this.sql.query(
      `SELECT key,data FROM souvenirs_catalog_records WHERE namespace=$1 AND data->>'sourceKey' IN (${placeholders})`,
      ["products", ...sourceKeys],
    );
    return rows.map((row) => row.data);
  }
  async saveProductsBulk(products) {
    await this.initialize();
    const queries = [
      this.sql.query("SELECT pg_advisory_xact_lock($1)", [ADVISORY_LOCK]),
      ...products.map((product) =>
        this.sql.query(
          "INSERT INTO souvenirs_catalog_records(namespace,key,data) VALUES($1,$2,$3::jsonb) ON CONFLICT(namespace,key) DO UPDATE SET data=excluded.data",
          ["products", product.id, JSON.stringify(product)],
        ),
      ),
    ];
    await this.sql.transaction(queries);
    return products;
  }
  async getRecord(namespace, key) {
    await this.initialize();
    const rows = await this.sql.query(
      "SELECT data FROM souvenirs_catalog_records WHERE namespace=$1 AND key=$2",
      [namespace, key],
    );
    return rows[0]?.data || null;
  }
  async listNamespace(namespace) {
    await this.initialize();
    const rows = await this.sql.query(
      "SELECT key,data FROM souvenirs_catalog_records WHERE namespace=$1 ORDER BY key",
      [namespace],
    );
    return rows.map((row) => row.data);
  }
  async saveRecord(namespace, key, value) {
    await this.initialize();
    await this.sql.transaction([
      this.sql.query("SELECT pg_advisory_xact_lock($1)", [ADVISORY_LOCK]),
      this.sql.query(
        "INSERT INTO souvenirs_catalog_records(namespace,key,data) VALUES($1,$2,$3::jsonb) ON CONFLICT(namespace,key) DO UPDATE SET data=excluded.data",
        [namespace, key, JSON.stringify(value)],
      ),
    ]);
    return value;
  }
  async deleteRecord(namespace, key) {
    await this.initialize();
    await this.sql.transaction([
      this.sql.query("SELECT pg_advisory_xact_lock($1)", [ADVISORY_LOCK]),
      this.sql.query(
        "DELETE FROM souvenirs_catalog_records WHERE namespace=$1 AND key=$2",
        [namespace, key],
      ),
    ]);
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
    return typeof id === "string" && id
      ? this.getRecord("drafts", id)
      : null;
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
  async mutate(change) {
    await this.initialize();
    const rows = await this.sql.query(
      "SELECT namespace,key,data FROM souvenirs_catalog_records ORDER BY namespace,key",
    );
    const state = empty(),
      before = new Map();
    for (const row of rows)
      if (state[row.namespace]) {
        state[row.namespace][row.key] = row.data;
        before.set(row.namespace + ":" + row.key, JSON.stringify(row.data));
      }
    const result = change(state),
      after = new Set(),
      queries = [
        this.sql.query("SELECT pg_advisory_xact_lock($1)", [ADVISORY_LOCK]),
      ];
    for (const [namespace, records] of Object.entries(state))
      for (const [key, value] of Object.entries(records)) {
        const identity = namespace + ":" + key,
          data = JSON.stringify(value);
        after.add(identity);
        if (before.get(identity) !== data)
          queries.push(
            this.sql.query(
              "INSERT INTO souvenirs_catalog_records(namespace,key,data) VALUES($1,$2,$3::jsonb) ON CONFLICT(namespace,key) DO UPDATE SET data=excluded.data",
              [namespace, key, data],
            ),
          );
      }
    for (const row of rows)
      if (state[row.namespace] && !after.has(row.namespace + ":" + row.key))
        queries.push(
          this.sql.query(
            "DELETE FROM souvenirs_catalog_records WHERE namespace=$1 AND key=$2",
            [row.namespace, row.key],
          ),
        );
    if (queries.length === 1) return copy(result);
    await this.sql.transaction(queries);
    return copy(result);
  }
}
