import { neon } from "@neondatabase/serverless";
import {
  FileCatalogRepository,
  PostgresCatalogRepository,
} from "../packages/core/repository.mjs";
const key = Symbol.for("souvenirs.catalog.repository");
if (!globalThis[key]) {
  if (process.env.DATABASE_URL) {
    // Driver HTTP de Neon (sin TCP ni pool): el mismo `DATABASE_URL` de
    // siempre; `neon()` deriva el endpoint HTTP de la connection string.
    // No se llama sin DATABASE_URL para no romper el build ni el dev.
    globalThis[key] = new PostgresCatalogRepository(
      neon(process.env.DATABASE_URL),
    );
  } else if (
    process.env.NODE_ENV !== "production" ||
    process.env.CATALOG_DATA_FILE
  ) {
    globalThis[key] = new FileCatalogRepository(
      process.env.CATALOG_DATA_FILE || ".data/catalog.json",
    );
  } else {
    const fail = async () => {
      throw new Error(
        "Configura DATABASE_URL o CATALOG_DATA_FILE en un volumen persistente antes de operar el catálogo.",
      );
    };
    globalThis[key] = new Proxy({}, { get: () => fail });
  }
}
export const catalogRepository = globalThis[key];
