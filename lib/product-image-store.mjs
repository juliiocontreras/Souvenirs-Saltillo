import { dirname, join } from "node:path";
import { neon } from "@neondatabase/serverless";
import { FileCatalogRepository } from "../packages/core/repository.mjs";
import {
  PostgresProductImageRepository,
  StateProductImageRepository,
} from "../packages/core/product-images.mjs";
import { D1ProductImageRepository } from "../packages/core/d1-repository.mjs";
import { lazyRepository } from "./store-backend.mjs";

const key = Symbol.for("souvenirs.product-images.repository");
if (!globalThis[key]) {
  globalThis[key] = lazyRepository(
    (db) => new D1ProductImageRepository(db),
    () => {
      if (process.env.DATABASE_URL)
        return new PostgresProductImageRepository(neon(process.env.DATABASE_URL));
      if (
        process.env.NODE_ENV !== "production" ||
        process.env.CATALOG_DATA_FILE
      ) {
        const file = process.env.CATALOG_DATA_FILE
          ? join(dirname(process.env.CATALOG_DATA_FILE), "product-images.json")
          : ".data/product-images.json";
        return new StateProductImageRepository(new FileCatalogRepository(file));
      }
      const fail = async () => {
        throw new Error("Persistent product image storage required");
      };
      return new Proxy({}, { get: () => fail });
    },
  );
}
export const productImageRepository = globalThis[key];
