import { dirname, join } from "node:path";
import { neon } from "@neondatabase/serverless";
import { FileCatalogRepository } from "../packages/core/repository.mjs";
import {
  PostgresQuoteRepository,
  StateQuoteRepository,
} from "../packages/core/quote-repository.mjs";
import { D1QuoteRepository } from "../packages/core/d1-repository.mjs";
import { lazyRepository } from "./store-backend.mjs";

const key = Symbol.for("souvenirs.quotes.repository");
if (!globalThis[key]) {
  globalThis[key] = lazyRepository(
    (db) => new D1QuoteRepository(db),
    () => {
      if (process.env.DATABASE_URL)
        return new PostgresQuoteRepository(neon(process.env.DATABASE_URL));
      if (
        process.env.NODE_ENV !== "production" ||
        process.env.CATALOG_DATA_FILE
      ) {
        const file = process.env.CATALOG_DATA_FILE
          ? join(dirname(process.env.CATALOG_DATA_FILE), "quote-requests.json")
          : ".data/quote-requests.json";
        return new StateQuoteRepository(new FileCatalogRepository(file));
      }
      const fail = async () => {
        throw new Error("Persistent quote storage required");
      };
      return new Proxy({}, { get: () => fail });
    },
  );
}
export const quoteRepository = globalThis[key];
