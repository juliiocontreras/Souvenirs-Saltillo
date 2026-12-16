import { neon } from "@neondatabase/serverless";
import {
  FileCatalogRepository,
  PostgresCatalogRepository,
} from "../packages/core/repository.mjs";
import { D1CatalogRepository } from "../packages/core/d1-repository.mjs";
import { lazyRepository } from "./store-backend.mjs";

const key = Symbol.for("souvenirs.catalog.repository");
if (!globalThis[key]) {
  globalThis[key] = lazyRepository(
    (db) => new D1CatalogRepository(db),
    () => {
      if (process.env.DATABASE_URL) {
        // Driver HTTP de Neon (sin TCP ni pool). Solo fallback: en
        // producción manda el binding DB de D1 (ver store-backend.mjs).
        return new PostgresCatalogRepository(neon(process.env.DATABASE_URL));
      }
      if (
        process.env.NODE_ENV !== "production" ||
        process.env.CATALOG_DATA_FILE
      ) {
        return new FileCatalogRepository(
          process.env.CATALOG_DATA_FILE || ".data/catalog.json",
        );
      }
      const fail = async () => {
        throw new Error(
          "Configura el binding DB de D1, DATABASE_URL o CATALOG_DATA_FILE en un volumen persistente antes de operar el catálogo.",
        );
      };
      return new Proxy({}, { get: () => fail });
    },
  );
}
export const catalogRepository = globalThis[key];
