import { validateClassification } from "../packages/core/categories.mjs";
import { identityKey, nullableNumber } from "../packages/core/supplier.mjs";
import { assertPublicSupplierUrl } from "../packages/core/url-safety.mjs";
import { ApiError } from "./admin-auth.mjs";

export const MAX_BULK_PRODUCTS = 250;

const clean = (value, max) =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";

export function bulkPublicPrice(cost, { taxPercent = 16, markupPercent = 10 } = {}) {
  const value = nullableNumber(cost);
  if (value === null || value <= 0) return null;
  return Math.round(value * (1 + taxPercent / 100) * (1 + markupPercent / 100) * 100) / 100;
}

function pricingFrom(input = {}) {
  const pricing = {
    taxPercent: Number(input.taxPercent ?? 16),
    markupPercent: Number(input.markupPercent ?? 10),
    minQuantity: Number(input.minQuantity ?? 50),
    maxQuantity: Number(input.maxQuantity ?? 149),
    supplierPriceTier: clean(input.supplierPriceTier || "50-149", 40),
    supplierPriceExcludesTax: input.supplierPriceExcludesTax !== false,
    supplierPriceExcludesPrinting: input.supplierPriceExcludesPrinting !== false,
  };
  if (
    !Number.isFinite(pricing.taxPercent) ||
    pricing.taxPercent < 0 ||
    pricing.taxPercent > 100 ||
    !Number.isFinite(pricing.markupPercent) ||
    pricing.markupPercent < 0 ||
    pricing.markupPercent > 1000 ||
    !Number.isInteger(pricing.minQuantity) ||
    pricing.minQuantity < 1 ||
    !Number.isInteger(pricing.maxQuantity) ||
    pricing.maxQuantity < pricing.minQuantity ||
    pricing.maxQuantity > 100000
  )
    throw new ApiError("Política de precio masivo inválida.");
  return pricing;
}

function slugFor(title, id) {
  const base = title
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 90);
  return `${base || "producto"}-${id.slice(0, 6)}`;
}

function validImages(images) {
  if (!Array.isArray(images)) return [];
  const result = [];
  for (const image of images.slice(0, 12)) {
    if (typeof image !== "string") continue;
    try {
      const url = assertPublicSupplierUrl(image).href;
      if (!result.includes(url)) result.push(url);
    } catch {}
  }
  return result;
}

function normalizeBulkProduct(raw, sourceName, pricing, now) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw new Error("Producto inválido.");
  const title = clean(raw.title, 240);
  if (!title) throw new Error("Falta el título.");
  let supplierUrl;
  try {
    supplierUrl = assertPublicSupplierUrl(raw.supplierUrl).href;
  } catch {
    throw new Error("Falta un enlace público válido del proveedor.");
  }
  const description =
    typeof raw.description === "string"
      ? raw.description.replace(/\s+/g, " ").trim().slice(0, 10000)
      : "";
  const images = validImages(raw.images);
  const supplierCost = nullableNumber(raw.supplierCost);
  const currency = /^[A-Z]{3}$/.test(raw.currency || "") ? raw.currency : null;
  let chosenClassification;
  try {
    chosenClassification = validateClassification({
      category: raw.category || "Regalos",
      subcategory: raw.subcategory || "",
    });
  } catch {
    chosenClassification = { category: "Regalos", subcategory: "" };
  }
  const sku = clean(raw.sku, 120);
  const identity = identityKey({ sku, title });
  const sourceKey = `${supplierUrl}|${identity}`;
  const publicPrice =
    supplierCost !== null && supplierCost > 0 && currency === "MXN"
      ? bulkPublicPrice(supplierCost, pricing)
      : null;
  const publishable = Boolean(
    publicPrice !== null && description && images.length && raw.status !== "draft",
  );
  const deliveryDays = nullableNumber(raw.deliveryDays);
  const deliveryMinDays = nullableNumber(raw.deliveryMinDays);
  return {
    title,
    description,
    images,
    supplierCost,
    currency,
    ...chosenClassification,
    personalizationSupported: raw.personalizationSupported !== false,
    supplierUrl,
    supplierName: sourceName,
    sourceKey,
    sourceIdentity: identity,
    sku,
    mpn: clean(raw.mpn, 120),
    gtin: clean(raw.gtin, 32),
    brand: clean(raw.brand, 120),
    variant: clean(raw.variant, 120),
    deliveryDays:
      Number.isInteger(deliveryDays) && deliveryDays >= 0 && deliveryDays <= 365
        ? deliveryDays
        : null,
    deliveryMinDays:
      Number.isInteger(deliveryMinDays) &&
      deliveryMinDays >= 0 &&
      deliveryMinDays <= 365
        ? deliveryMinDays
        : null,
    stockStatus: clean(raw.stockStatus || "unknown", 80) || "unknown",
    pricing,
    suggestedPrice: publicPrice,
    publicPrice,
    manualPublicPrice: false,
    minQuantity: publicPrice === null ? null : pricing.minQuantity,
    maxQuantity: publicPrice === null ? null : pricing.maxQuantity,
    pricingNote:
      publicPrice === null
        ? ""
        : clean(
            raw.pricingNote ||
              `Precio por pieza en pedidos de ${pricing.minQuantity} a ${pricing.maxQuantity} piezas. La impresión se cotiza aparte.`,
            240,
          ),
    conditionsConfirmed: publishable,
    status: publishable ? "published" : "draft",
    source: "bulk_catalog",
    sourceStatus: "bulk_catalog",
    monitorExcluded: true,
    lastCheckedAt: now,
    nextCheckAt: null,
    sourceOriginal: {
      title,
      description,
      images,
      supplierCost,
      currency,
      sku,
      category: chosenClassification.category,
      subcategory: chosenClassification.subcategory,
      stockStatus: clean(raw.stockStatus || "unknown", 80) || "unknown",
      supplierPriceTier: pricing.supplierPriceTier,
      supplierPriceExcludesTax: pricing.supplierPriceExcludesTax,
      supplierPriceExcludesPrinting: pricing.supplierPriceExcludesPrinting,
      method: "bulk_catalog",
      checkedAt: now,
    },
    evidence: {
      bulkImport: { method: "bulk_catalog", url: supplierUrl, checkedAt: now },
    },
    overrides: {},
  };
}

export async function importBulkCatalog(repository, input = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new ApiError("Datos de importación inválidos.");
  if (!Array.isArray(input.products) || !input.products.length)
    throw new ApiError("Agrega al menos un producto para importar.");
  if (input.products.length > MAX_BULK_PRODUCTS)
    throw new ApiError(
      `La importación masiva admite hasta ${MAX_BULK_PRODUCTS} productos por lote.`,
    );
  const sourceName = clean(input.sourceName || "Proveedor", 120) || "Proveedor";
  const pricing = pricingFrom(input.pricing || {});
  const now = new Date().toISOString();
  const normalized = [];
  const errors = [];
  input.products.forEach((raw, index) => {
    try {
      normalized.push(normalizeBulkProduct(raw, sourceName, pricing, now));
    } catch (error) {
      if (errors.length < 20)
        errors.push({ index, title: clean(raw?.title, 120), reason: error.message });
    }
  });

  const merge = (existingProducts) => {
    const bySourceKey = new Map(
      existingProducts
        .filter((product) => product.sourceKey)
        .map((product) => [product.sourceKey, product]),
    );
    const seen = new Set();
    const products = [];
    let created = 0,
      updated = 0,
      published = 0,
      drafts = 0,
      duplicates = 0;
    for (const fields of normalized) {
      if (seen.has(fields.sourceKey)) {
        duplicates++;
        continue;
      }
      seen.add(fields.sourceKey);
      const previous = bySourceKey.get(fields.sourceKey);
      const id = previous?.id || crypto.randomUUID();
      const product = {
        ...previous,
        ...fields,
        id,
        slug: previous?.slug || slugFor(fields.title, id),
        createdAt: previous?.createdAt || now,
        updatedAt: now,
      };
      products.push(product);
      bySourceKey.set(fields.sourceKey, product);
      if (previous) updated++;
      else created++;
      if (product.status === "published") published++;
      else drafts++;
    }
    return {
      products,
      summary: {
        sourceName,
        received: input.products.length,
        imported: created + updated,
        created,
        updated,
        published,
        drafts,
        duplicates,
        skipped: input.products.length - normalized.length,
        errors,
      },
    };
  };

  if (
    typeof repository.findProductsBySourceKeys === "function" &&
    typeof repository.saveProductsBulk === "function"
  ) {
    const existing = await repository.findProductsBySourceKeys([
      ...new Set(normalized.map((product) => product.sourceKey)),
    ]);
    const { products, summary } = merge(existing);
    if (products.length) await repository.saveProductsBulk(products);
    return summary;
  }

  return repository.mutate((state) => {
    const { products, summary } = merge(Object.values(state.products));
    for (const product of products) state.products[product.id] = product;
    return summary;
  });
}
