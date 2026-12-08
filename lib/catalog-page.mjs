import { selectStoreProducts } from "../packages/core/storefront.mjs";

export const CATALOG_PAGE_SIZE = 48;

export async function publicProductsPage(
  repository,
  filters = {},
  { limit = CATALOG_PAGE_SIZE, offset = 0 } = {},
) {
  const safeLimit = Math.min(96, Math.max(1, Math.trunc(limit) || CATALOG_PAGE_SIZE));
  const safeOffset = Math.max(0, Math.trunc(offset) || 0);
  const all = selectStoreProducts(await repository.listPublicProducts(), filters);
  return {
    products: all.slice(safeOffset, safeOffset + safeLimit),
    total: all.length,
    limit: safeLimit,
    offset: safeOffset,
  };
}
