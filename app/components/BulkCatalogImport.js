"use client";
import { useState } from "react";

const CHUNK_SIZE = 200;

async function postChunk(payload) {
  let lastError;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const response = await fetch("/api/supplier/import/bulk", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const text = await response.text();
      let result = null;
      try {
        result = JSON.parse(text);
      } catch {}
      if (response.ok && result) return result;
      lastError = new Error(
        result?.error ||
          `El servidor respondió HTTP ${response.status} sin un resultado válido.`,
      );
      if (response.status < 500 && result) throw lastError;
    } catch (error) {
      lastError = error;
      if (error.message && !/HTTP 5|fetch|network/i.test(error.message))
        throw error;
    }
    if (attempt < 3)
      await new Promise((resolve) =>
        setTimeout(resolve, 1000 * 2 ** attempt),
      );
  }
  throw lastError || new Error("No se pudo importar el lote.");
}

async function postCatalog(payload) {
  let lastError;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const response = await fetch("/api/supplier/import/catalog", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const text = await response.text();
      let result = null;
      try {
        result = JSON.parse(text);
      } catch {}
      if (response.ok && result) return result;
      lastError = new Error(
        result?.error ||
          `El servidor respondió HTTP ${response.status} sin un resultado válido.`,
      );
      if (response.status < 500 && result) {
        lastError.nonRetryable = true;
        throw lastError;
      }
    } catch (error) {
      lastError = error;
      if (error.nonRetryable) throw error;
    }
    if (attempt < 3)
      await new Promise((resolve) =>
        setTimeout(resolve, 1000 * 2 ** attempt),
      );
  }
  throw lastError || new Error("No se pudo importar el catálogo.");
}

export default function BulkCatalogImport({ onImported }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function importSource(source, label) {
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const plan = await postCatalog({ action: "plan", source });
      const totals = {
        imported: 0,
        created: 0,
        updated: 0,
        published: 0,
        drafts: 0,
        skipped: 0,
      };
      let failedBatches = 0;
      for (let start = 0; start < plan.entries.length; start += 10) {
        const entries = plan.entries.slice(start, start + 10);
        setMessage(
          `Importando ${label}: ${Math.min(start + entries.length, plan.total)} de ${plan.total}…`,
        );
        let result;
        try {
          result = await postCatalog({
            action: "import",
            source,
            entries,
            pricing: {
              taxPercent: 16,
              markupPercent: 10,
              minQuantity: 50,
              maxQuantity: 149,
              supplierPriceTier: "50-99",
              supplierPriceExcludesTax: true,
              supplierPriceExcludesPrinting: true,
            },
          });
        } catch {
          failedBatches++;
          totals.skipped += entries.length;
          continue;
        }
        for (const key of Object.keys(totals)) totals[key] += result[key] || 0;
      }
      setMessage(
        `${label} importado: ${totals.imported} productos (${totals.published} publicados, ${totals.drafts} borradores, ${totals.skipped} omitidos${failedBatches ? `, ${failedBatches} lotes fallidos` : ""}).`,
      );
      await onImported?.().catch(() => {});
    } catch (failure) {
      setError(failure.message || "No se pudo importar el catálogo.");
    } finally {
      setBusy(false);
    }
  }

  async function importFile(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      if (file.size > 20_000_000)
        throw new Error("El archivo supera el máximo de 20 MB.");
      const data = JSON.parse(await file.text());
      const products = Array.isArray(data) ? data : data.products;
      if (!Array.isArray(products) || !products.length)
        throw new Error("El archivo no contiene una lista de productos.");
      const totals = {
        imported: 0,
        created: 0,
        updated: 0,
        published: 0,
        drafts: 0,
        skipped: 0,
      };
      let failedChunks = 0;
      for (let start = 0; start < products.length; start += CHUNK_SIZE) {
        const chunk = products.slice(start, start + CHUNK_SIZE);
        setMessage(
          `Importando ${Math.min(start + chunk.length, products.length)} de ${products.length}…`,
        );
        let result;
        try {
          result = await postChunk({
            sourceName: data.sourceName || "Proveedor",
            pricing: data.pricing || {},
            products: chunk,
          });
        } catch {
          failedChunks++;
          totals.skipped += chunk.length;
          continue;
        }
        for (const key of Object.keys(totals)) totals[key] += result[key] || 0;
      }
      setMessage(
        `Importación terminada: ${totals.imported} productos (${totals.published} publicados, ${totals.drafts} borradores, ${totals.skipped} omitidos${failedChunks ? `, ${failedChunks} lotes fallidos` : ""}).`,
      );
      await onImported?.().catch(() => {});
    } catch (failure) {
      setError(failure.message || "No se pudo importar el archivo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" id="importacion-masiva">
      <h2>Importación masiva de catálogo</h2>
      <p className="muted">
        Importa el catálogo completo de un proveedor o sube un archivo JSON.
        Promocionales API se publica con el costo del rango que inicia en 50
        piezas + IVA + 10%; Enlace queda en borrador porque no publica precios.
      </p>
      <div className="actions">
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => importSource("promocionales-api", "Promocionales API")}
        >
          Importar Promocionales API
        </button>
        <button
          type="button"
          className="btn ghost"
          disabled={busy}
          onClick={() => importSource("enlace-publicidad", "Enlace Publicidad")}
        >
          Importar Enlace Publicidad
        </button>
      </div>
      <label className="btn ghost bulk-import-button">
        {busy ? "Importando…" : "Seleccionar archivo JSON"}
        <input
          type="file"
          accept="application/json,.json"
          disabled={busy}
          onChange={importFile}
        />
      </label>
      {message && <p className="notice message">{message}</p>}
      {error && <p className="notice error">{error}</p>}
    </section>
  );
}
