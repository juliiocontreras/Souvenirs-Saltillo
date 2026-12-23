import test from "node:test";
import assert from "node:assert/strict";
import {
  SITE_URL,
  siteMetadata,
  storefrontMetadata,
  robotsConfig,
  sitemapEntries,
  siteJsonLd,
} from "../lib/seo.mjs";
import { PRODUCT_CATEGORY_NAMES } from "../packages/core/categories.mjs";

test("metadata base trae canonical, Open Graph es-MX y Twitter", () => {
  assert.equal(siteMetadata.metadataBase.href, `${SITE_URL}/`);
  assert.equal(siteMetadata.alternates, undefined);
  assert.equal(siteMetadata.openGraph.locale, "es_MX");
  assert.equal(siteMetadata.twitter.card, "summary_large_image");
  assert.match(siteMetadata.title.default, /Souvenirs Saltillo/);
  assert.match(siteMetadata.description, /Saltillo, Coahuila/);
});

test("categoría genera título, descripción y canonical propios", () => {
  const meta = storefrontMetadata({
    category: "Tazas y termos",
    subcategory: "Termos",
    query: "",
  });
  assert.match(meta.title, /Termos/);
  // Sin canonical: Next recorta el query string y apuntaría al home.
  assert.equal(meta.alternates, undefined);
  assert.match(meta.description, /Saltillo/);
});

test("búsqueda interna no se indexa y home no duplica metadata", () => {
  const search = storefrontMetadata({
    category: "Todos",
    subcategory: "",
    query: "termo",
  });
  assert.equal(search.robots.index, false);
  assert.deepEqual(
    storefrontMetadata({ category: "Todos", subcategory: "", query: "" }),
    { alternates: { canonical: "/" } },
  );
});

test("robots bloquea panel, login, checkout y API, y declara sitemap", () => {
  const robots = robotsConfig();
  assert.equal(robots.sitemap, `${SITE_URL}/sitemap.xml`);
  const disallow = robots.rules[0].disallow;
  for (const path of ["/admin", "/login", "/checkout", "/api/"]) {
    assert.ok(disallow.includes(path), path);
  }
});

test("sitemap lista home y las 18 categorías reales, sin productos", () => {
  const entries = sitemapEntries();
  assert.equal(entries.length, 1 + PRODUCT_CATEGORY_NAMES.length);
  assert.equal(entries[0].url, `${SITE_URL}/`);
  assert.ok(
    entries.some((e) => e.url === `${SITE_URL}/?categoria=Oficina`),
  );
});

test("JSON-LD declara tienda y sitio sin horarios ni reseñas inventadas", () => {
  const ld = siteJsonLd();
  const store = ld["@graph"].find((n) => n["@type"] === "Store");
  assert.equal(store.name, "Souvenirs Saltillo");
  assert.equal(store.address.addressLocality, "Saltillo");
  assert.equal(store.telephone, "+52 229 143 7041");
  assert.equal(store.openingHours, undefined);
  assert.equal(store.aggregateRating, undefined);
  assert.equal(store.address.streetAddress, undefined);
});
