import { dirname, join } from "node:path";
import { neon } from "@neondatabase/serverless";
import { FileCatalogRepository } from "../packages/core/repository.mjs";
import {
  PostgresOrderRepository,
  StateOrderRepository,
} from "../packages/core/order-repository.mjs";
import { D1OrderRepository } from "../packages/core/d1-repository.mjs";
import { lazyRepository } from "./store-backend.mjs";

const key = Symbol.for("souvenirs.orders.repository");
if (!globalThis[key]) {
  globalThis[key] = lazyRepository(
    (db) => new D1OrderRepository(db),
    () => {
      if (process.env.DATABASE_URL)
        return new PostgresOrderRepository(neon(process.env.DATABASE_URL));
      if (
        process.env.NODE_ENV !== "production" ||
        process.env.CATALOG_DATA_FILE
      ) {
        const file = process.env.CATALOG_DATA_FILE
          ? join(dirname(process.env.CATALOG_DATA_FILE), "orders.json")
          : ".data/orders.json";
        return new StateOrderRepository(new FileCatalogRepository(file));
      }
      const fail = async () => {
        throw new Error("Persistent order storage required");
      };
      return new Proxy({}, { get: () => fail });
    },
  );
}
export const orderRepository = globalThis[key];
