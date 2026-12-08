import test from "node:test";
import assert from "node:assert/strict";
import { publicProductsPage } from "../lib/catalog-page.mjs";

const products = Array.from({ length: 120 }, (_, index) => ({
  id: String(index),
  title: `Producto ${index}`,
  description: "",
  category: index % 2 ? "Oficina" : "Regalos",
  subcategory: "",
  publicPrice: index + 1,
  currency: "MXN",
  images: [],
  personalizationSupported: false,
}));
const repository = { listPublicProducts: async () => products };

test("public catalog page returns only the requested slice and total", async () => {
  const page = await publicProductsPage(repository, {}, { limit: 48, offset: 48 });
  assert.equal(page.products.length, 48);
  assert.equal(page.products[0].id, "48");
  assert.equal(page.total, 120);
});

test("public catalog page filters before paginating", async () => {
  const page = await publicProductsPage(
    repository,
    { category: "Oficina" },
    { limit: 10, offset: 0 },
  );
  assert.equal(page.total, 60);
  assert.equal(page.products.every((product) => product.category === "Oficina"), true);
});
