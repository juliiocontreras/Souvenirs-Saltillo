import test from "node:test";
import assert from "node:assert/strict";
import { neon } from "@neondatabase/serverless";
import { PostgresCatalogRepository } from "../packages/core/repository.mjs";
// El driver HTTP de Neon solo habla con el endpoint HTTP de Neon: no sirve
// la base postgres:17 local del CI. Estos tests corren con
// TEST_NEON_DATABASE_URL (rama temporal de Neon o la base real en el smoke
// test de preview) y se omiten sin ella.
test(
  "Postgres persists across instances and serializes concurrent updates",
  { skip: !process.env.TEST_NEON_DATABASE_URL },
  async () => {
    const sql = neon(process.env.TEST_NEON_DATABASE_URL),
      first = new PostgresCatalogRepository(sql),
      second = new PostgresCatalogRepository(sql);
    await Promise.all([first.initialize(), second.initialize()]);
    await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        (index % 2 ? first : second).saveProduct({
          id: "postgres-test-" + index,
          title: "Prueba " + index,
          status: index === 0 ? "published" : "draft",
          supplierCost: 100,
          publicPrice: 200,
        }),
      ),
    );
    const products = await new PostgresCatalogRepository(sql).listProducts();
    assert.equal(
      products.filter((p) => p.id.startsWith("postgres-test-")).length,
      12,
    );
    const visible = await first.listPublicProducts();
    assert.equal(visible.length, 1);
    assert.equal(visible[0].supplierCost, undefined);
    await first.saveSession("session-test", { expiresAt: Date.now() + 1000 });
    assert.ok(await second.getSession("session-test"));
    await second.deleteSession("session-test");
    assert.equal(await first.getSession("session-test"), null);
    assert.equal(await first.acquireLease("test", "first"), true);
    assert.equal(await second.acquireLease("test", "second"), false);
    await first.releaseLease("test", "first");
    await first.mutate(state => { delete state.searchUsage['tavily:2026-10']; });
    const results = await Promise.all(Array.from({length:8}, (_value, index) =>
      (index % 2 ? first : second).reserveSearch('tavily', 3, Date.parse('2026-10-13T00:00:00Z'))));
    assert.equal(results.filter(Boolean).length,3);
    assert.equal((await new PostgresCatalogRepository(sql).searchUsage('tavily',Date.parse('2026-10-13T12:00:00Z'))).used,3);
    await first.saveContactSettings({ whatsappNumber: "+1 (202) 555-0123" });
    assert.equal((await new PostgresCatalogRepository(sql).getContactSettings()).whatsappNumber, "12025550123");
    await second.saveContactSettings({ whatsappNumber: "" });
    assert.equal((await first.getContactSettings()).whatsappNumber, "");
    await sql.query("DELETE FROM souvenirs_catalog_records WHERE namespace='products' AND key LIKE 'postgres-test-%'");
    await sql.query("DELETE FROM souvenirs_catalog_records WHERE namespace='sessions' AND key='session-test'");
    await sql.query("DELETE FROM souvenirs_catalog_records WHERE namespace='leases' AND key='test'");
    await sql.query("DELETE FROM souvenirs_catalog_records WHERE namespace='searchUsage' AND key='tavily:2026-10'");
    await sql.query("DELETE FROM souvenirs_catalog_records WHERE namespace='settings' AND key='publicContact'");
  },
);
