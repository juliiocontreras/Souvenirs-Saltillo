// Fake del cliente HTTP de Neon (`neon()`) para probar los repositorios sin
// base real. Emula la interfaz que usa el código de producción:
// `sql.query(text, params)` devuelve las filas al hacer `await`, y
// `sql.transaction([queries])` ejecuta el lote en una sola transacción con
// rollback si alguna consulta falla. Solo entiende las sentencias exactas
// que emiten los repositorios; cualquier otra lanza.
// `byteaAs` simula el formato en que el endpoint devuelve `bytea`:
// "buffer" (lo verificado en el spike R1), "hex" ("\x...") o "base64".
export class FakeNeonSql {
  constructor({ byteaAs = "buffer" } = {}) {
    this.byteaAs = byteaAs;
    this.catalog = new Map();
    this.quotes = new Map();
    this.orders = new Map();
    this.stripeEvents = new Map();
    this.productImages = new Map();
    this.transactionCount = 0;
    this.queryCount = 0;
    this.beforeTransaction = null;
    // Textos y parámetros de las consultas de cada lote, para afirmar
    // sobre la guarda.
    this.batches = [];
  }

  query(text, params = []) {
    return new FakeNeonQuery(this, text, params);
  }

  async transaction(queries) {
    this.transactionCount++;
    this.batches.push(
      queries.map((item) => ({ text: item.text, params: item.params })),
    );
    if (this.beforeTransaction) {
      const hook = this.beforeTransaction;
      this.beforeTransaction = null;
      await hook();
    }
    const snapshot = this.snapshot();
    const results = [];
    try {
      for (const item of queries) results.push(this.run(item.text, item.params));
      return results;
    } catch (error) {
      this.restore(snapshot);
      throw error;
    }
  }

  snapshot() {
    const copyMap = (map, copyValue) =>
      new Map([...map].map(([k, v]) => [k, copyValue(v)]));
    return {
      catalog: copyMap(this.catalog, (v) => JSON.parse(JSON.stringify(v))),
      quotes: copyMap(this.quotes, (v) => ({
        data: JSON.parse(JSON.stringify(v.data)),
        logoData: v.logoData ? Buffer.from(v.logoData) : null,
      })),
      orders: copyMap(this.orders, (v) => JSON.parse(JSON.stringify(v))),
      stripeEvents: copyMap(this.stripeEvents, (v) =>
        JSON.parse(JSON.stringify(v)),
      ),
      productImages: copyMap(this.productImages, (v) => ({
        ...v,
        data: Buffer.from(v.data),
      })),
    };
  }

  restore(snapshot) {
    this.catalog = snapshot.catalog;
    this.quotes = snapshot.quotes;
    this.orders = snapshot.orders;
    this.stripeEvents = snapshot.stripeEvents;
    this.productImages = snapshot.productImages;
  }

  async runQuery(text, params) {
    this.queryCount++;
    return this.run(text, params);
  }

  encodeBytea(value) {
    const bytes = Buffer.from(value);
    if (this.byteaAs === "hex") return "\\x" + bytes.toString("hex");
    if (this.byteaAs === "base64") return bytes.toString("base64");
    return bytes;
  }

  run(text, params) {
    if (text.startsWith("SELECT pg_advisory_xact_lock"))
      return [{ pg_advisory_xact_lock: true }];
    if (text.startsWith("CREATE TABLE IF NOT EXISTS")) return [];
    if (text.startsWith("SELECT key,data FROM souvenirs_catalog_records WHERE namespace=$1 AND data->>'sourceKey' IN")) {
      const sourceKeys = new Set(params.slice(1));
      return [...this.catalog.entries()]
        .filter(([identity, data]) => identity.startsWith(params[0] + ":") && sourceKeys.has(data.sourceKey))
        .map(([identity, data]) => ({ key: identity.slice(params[0].length + 1), data }));
    }
    if (text.startsWith("SELECT key,data FROM souvenirs_catalog_records WHERE namespace=$1")) {
      return [...this.catalog.entries()]
        .filter(([identity]) => identity.startsWith(params[0] + ":"))
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([identity, data]) => ({ key: identity.slice(params[0].length + 1), data }));
    }
    if (text.startsWith("SELECT data FROM souvenirs_catalog_records WHERE namespace=$1 AND key=$2")) {
      const data = this.catalog.get(params[0] + ":" + params[1]);
      return data ? [{ data }] : [];
    }
    if (text.startsWith("SELECT namespace,key,data FROM souvenirs_catalog_records")) {
      return [...this.catalog.entries()]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([identity, data]) => {
          const [namespace, key] = identity.split(":");
          return { namespace, key, data };
        });
    }
    if (text.startsWith("INSERT INTO souvenirs_catalog_records")) {
      this.catalog.set(params[0] + ":" + params[1], JSON.parse(params[2]));
      return [{ namespace: params[0] }];
    }
    if (text.startsWith("DELETE FROM souvenirs_catalog_records")) {
      const deleted = this.catalog.delete(params[0] + ":" + params[1]);
      return deleted ? [{ namespace: params[0] }] : [];
    }
    if (text.startsWith("INSERT INTO souvenirs_quote_requests")) {
      const data = JSON.parse(params[1]);
      this.quotes.set(params[0], {
        data,
        logoData: params[2] == null ? null : Buffer.from(params[2]),
      });
      return [{ id: data.id, reference: data.reference, createdAt: data.createdAt }];
    }
    if (text.startsWith("SELECT data FROM souvenirs_quote_requests")) {
      return [...this.quotes.values()]
        .map(({ data }) => ({ data }))
        .sort((a, b) => b.data.createdAt.localeCompare(a.data.createdAt));
    }
    if (text.startsWith("SELECT logo_data AS data")) {
      const quote = this.quotes.get(params[0]);
      if (!quote || quote.logoData == null) return [];
      return [
        {
          data: this.encodeBytea(quote.logoData),
          meta: quote.data.logo ?? null,
          reference: quote.data.reference,
        },
      ];
    }
    if (text.startsWith("UPDATE souvenirs_quote_requests")) {
      const quote = this.quotes.get(params[0]);
      if (!quote) return [];
      quote.data = { ...quote.data, ...JSON.parse(params[1]) };
      return [{ id: params[0] }];
    }
    if (text.startsWith("DELETE FROM souvenirs_quote_requests")) {
      this.quotes.delete(params[0]);
      return [];
    }
    if (text.startsWith("INSERT INTO souvenirs_orders")) {
      const data = JSON.parse(params[1]),
        previous = this.orders.get(params[0]);
      const merged = previous
        ? { ...data, createdAt: previous.createdAt, updatedAt: params[2] }
        : data;
      this.orders.set(params[0], merged);
      return [{ data: merged }];
    }
    if (text.startsWith("SELECT data FROM souvenirs_orders WHERE id=$1")) {
      const order = this.orders.get(params[0]);
      return order ? [{ data: order }] : [];
    }
    if (text.startsWith("SELECT data FROM souvenirs_orders WHERE data->>'stripeSessionId'")) {
      const order = [...this.orders.values()].find(
        (item) => item.stripeSessionId === params[0],
      );
      return order ? [{ data: order }] : [];
    }
    if (text.startsWith("SELECT data FROM souvenirs_orders ORDER BY")) {
      return [...this.orders.values()]
        .map((data) => ({ data }))
        .sort((a, b) => b.data.createdAt.localeCompare(a.data.createdAt))
        .slice(0, 200);
    }
    if (text.startsWith("SELECT 1 FROM souvenirs_stripe_events")) {
      return this.stripeEvents.has(params[0]) ? [{ "?column?": 1 }] : [];
    }
    if (text.startsWith("INSERT INTO souvenirs_stripe_events")) {
      if (this.stripeEvents.has(params[0])) return [];
      this.stripeEvents.set(params[0], JSON.parse(params[1]));
      return [{ id: params[0] }];
    }
    if (text.startsWith("DELETE FROM souvenirs_orders")) {
      for (const [id, order] of [...this.orders])
        if (order.stripeSessionId?.startsWith("cs_pg_")) this.orders.delete(id);
      return [];
    }
    if (text.startsWith("DELETE FROM souvenirs_stripe_events")) {
      for (const id of [...this.stripeEvents.keys()])
        if (id.startsWith("evt_pg_")) this.stripeEvents.delete(id);
      return [];
    }
    if (text.startsWith("INSERT INTO souvenirs_product_images")) {
      this.productImages.set(params[0], {
        id: params[0],
        productId: params[1],
        data: Buffer.from(params[2]),
        contentType: params[3],
        filename: params[4],
        createdAt: params[5],
      });
      return [];
    }
    if (text.startsWith("SELECT id,product_id AS")) {
      const image = this.productImages.get(params[0]);
      if (!image) return [];
      return [
        {
          id: image.id,
          productId: image.productId,
          data: this.encodeBytea(image.data),
          contentType: image.contentType,
          filename: image.filename,
          createdAt: image.createdAt,
        },
      ];
    }
    throw new Error("FakeNeonSql: sentencia no soportada: " + text.slice(0, 80));
  }
}

class FakeNeonQuery {
  constructor(fake, text, params) {
    this.fake = fake;
    this.text = text;
    this.params = params;
  }
  then(onFulfilled, onRejected) {
    return this.fake.runQuery(this.text, this.params).then(onFulfilled, onRejected);
  }
  catch(onRejected) {
    return this.then(undefined, onRejected);
  }
  finally(onFinally) {
    return this.then(
      (value) => {
        onFinally?.();
        return value;
      },
      (error) => {
        onFinally?.();
        throw error;
      },
    );
  }
}
