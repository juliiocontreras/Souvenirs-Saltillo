import { ApiError } from "./admin-auth.mjs";
import { importBulkCatalog } from "./bulk-catalog-service.mjs";
import { checkRobots, publicFetch, fetchSupplierPage } from "./public-fetch.mjs";

export const CATALOG_SOURCES = {
  "promocionales-api": {
    name: "Promocionales API",
    sitemapUrl: "https://promocionalesapi.com/sitemap.xml",
    productPath: /^\/catalogo\/[^/]+\/[^/]+\/?$/,
  },
  "enlace-publicidad": {
    name: "Enlace Publicidad",
    sitemapUrl: "https://enlacepublicidad.com/product-sitemap.xml",
    productPath: /^\/product\/[^/]+\/?$/,
  },
};

const decodeEntities = (value = "") =>
  String(value)
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) =>
      String.fromCodePoint(parseInt(code, 16)),
    )
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");

const cleanText = (value = "", max = 10000) =>
  decodeEntities(String(value).replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

function metaContent(html, key) {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(
      `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']*)["']`,
      "i",
    ),
    new RegExp(
      `<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${escaped}["']`,
      "i",
    ),
  ];
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match) return cleanText(match[1], 10000);
  }
  return "";
}

function tagText(html, tag) {
  const match = html.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, "i"));
  return match ? cleanText(match[1], 500) : "";
}

function allTagText(html, tag) {
  return [...html.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, "gi"))]
    .map((match) => cleanText(match[1], 500))
    .filter(Boolean);
}

export function parseSitemap(xml, sourceKey) {
  const source = CATALOG_SOURCES[sourceKey];
  if (!source) throw new ApiError("Fuente de catálogo no válida.");
  const entries = [];
  const seen = new Set();
  const seenSlugs = new Set();
  for (const block of String(xml).matchAll(/<url>([\s\S]*?)<\/url>/gi)) {
    const body = block[1];
    const loc = body.match(/<loc>([^<]+)<\/loc>/i)?.[1];
    if (!loc) continue;
    const url = decodeEntities(loc.trim());
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      continue;
    }
    if (!source.productPath.test(parsed.pathname) || seen.has(parsed.href))
      continue;
    const slug = parsed.pathname.split("/").filter(Boolean).at(-1);
    if (sourceKey === "promocionales-api" && seenSlugs.has(slug)) continue;
    seen.add(parsed.href);
    seenSlugs.add(slug);
    const images = [
      ...body.matchAll(/<image:loc>([^<]+)<\/image:loc>/gi),
    ].map((match) => decodeEntities(match[1].trim()));
    entries.push({ url: parsed.href, images: [...new Set(images)].slice(0, 12) });
  }
  return entries;
}

const CATEGORY_RULES = [
  [/mochila|bolsa|bolso|maleta|maletin|portafolio|equipaje/, "Equipaje", ""],
  [/boligrafo|pluma|agenda|libreta|carpeta|escritura/, "Oficina", ""],
  [/usb|tecnologia|celular|audifono|bocina|cargador|cable|power|reloj|lampara|linterna/, "Electrónica", ""],
  [/deporte|soccer|futbol|fitness/, "Deportes", ""],
  [/belleza|salud|cuidado|cosmetiquera|espejo/, "Cuidado personal", ""],
  [/llavero/, "Llaveros", ""],
  [/taza|termo|cilindro|vaso|tarro|anfora/, "Tazas y termos", ""],
  [/playera|polo|sudadera|gorra|sombrero|camisa|uniforme|textil|chamarra|chaleco/, "Textiles y gorras", ""],
  [/hogar|cocina|mandil|utensilio|tabla|portavaso/, "Hogar y cocina", ""],
  [/ecolog|bambu|reciclado|reutilizable/, "Ecológicos", ""],
  [/herramienta|automotriz|flexometro|desarmador|navaja|multiherramienta/, "Herramientas y automotriz", ""],
  [/paraguas|sombrilla|impermeable/, "Paraguas e impermeables", ""],
  [/nino|infantil|juguete|peluche|juego|escolar/, "Infantiles y juegos", ""],
  [/hielera|lonchera|portavianda/, "Hieleras y loncheras", ""],
  [/bar|vino|sacacorchos|destapador/, "Bar y vinos", ""],
  [/mascota|collar|correa/, "Mascotas", ""],
  [/oficina/, "Oficina", ""],
  [/set|kit|caja de regalo|ejecutivo/, "Sets de regalo", ""],
];

function classify(text) {
  const normalized = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  for (const [pattern, category, subcategory] of CATEGORY_RULES)
    if (pattern.test(normalized)) return { category, subcategory };
  return { category: "Regalos", subcategory: "" };
}

function subcategoryFor(category, text) {
  const normalized = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  const options = {
    Oficina: [
      [/boligrafo|pluma/, "Plumas"],
      [/agenda/, "Agendas"],
      [/libreta/, "Libretas"],
    ],
    Equipaje: [
      [/mochila/, "Mochilas"],
      [/bolsa|bolso/, "Bolsas"],
      [/maleta/, "Maletas"],
      [/maletin|portafolio/, "Maletines"],
      [/funda/, "Fundas"],
    ],
    Electrónica: [
      [/cable/, "Cables"],
      [/usb/, "USB"],
      [/cargador|power/, "Cargadores"],
      [/reloj/, "Relojes"],
      [/lampara|linterna/, "Linternas"],
    ],
    "Tazas y termos": [
      [/taza/, "Tazas"],
      [/termo/, "Termos"],
      [/vaso/, "Vasos"],
      [/cilindro|anfora/, "Cilindros"],
      [/tarro/, "Tarros"],
    ],
    "Textiles y gorras": [
      [/playera(?! polo)/, "Playeras"],
      [/polo/, "Polos"],
      [/sudadera|chamarra/, "Sudaderas"],
      [/gorra/, "Gorras"],
      [/sombrero/, "Sombreros"],
    ],
    "Hogar y cocina": [
      [/mandil/, "Mandiles"],
      [/utensilio/, "Utensilios"],
      [/tabla/, "Tablas"],
      [/portavaso/, "Portavasos"],
    ],
    Ecológicos: [
      [/bambu/, "Bambú"],
      [/reciclado/, "Materiales reciclados"],
      [/reutilizable/, "Reutilizables"],
    ],
    "Herramientas y automotriz": [
      [/multiherramienta|navaja/, "Multiherramientas"],
      [/flexometro/, "Flexómetros"],
      [/desarmador/, "Desarmadores"],
      [/auto/, "Accesorios para auto"],
    ],
    "Paraguas e impermeables": [
      [/paraguas/, "Paraguas"],
      [/sombrilla/, "Sombrillas"],
      [/impermeable/, "Impermeables"],
    ],
    "Infantiles y juegos": [
      [/juguete/, "Juguetes"],
      [/peluche/, "Peluches"],
      [/juego/, "Juegos"],
      [/escolar/, "Escolares"],
    ],
    "Hieleras y loncheras": [
      [/hielera/, "Hieleras"],
      [/lonchera/, "Loncheras"],
      [/portavianda/, "Portaviandas"],
    ],
    "Bar y vinos": [
      [/sacacorchos/, "Sacacorchos"],
      [/destapador/, "Destapadores"],
      [/vino/, "Accesorios para vino"],
    ],
    Mascotas: [
      [/collar/, "Collares"],
      [/correa/, "Correas"],
      [/plato/, "Platos"],
    ],
    "Sets de regalo": [
      [/bienvenida/, "Kits de bienvenida"],
      [/ejecutivo/, "Sets ejecutivos"],
      [/caja/, "Cajas de regalo"],
    ],
  }[category] || [];
  return options.find(([pattern]) => pattern.test(normalized))?.[1] || "";
}

function classificationFor(url, title, description, sourceCategory = "") {
  const text = `${url} ${sourceCategory} ${title} ${description}`;
  const { category } = classify(text);
  return { category, subcategory: subcategoryFor(category, text) };
}

export function parsePromocionalesApiProduct(html, entry) {
  const text = cleanText(html, 200000);
  const ogTitle = metaContent(html, "og:title") || tagText(html, "title");
  const title = ogTitle
    .replace(/\s+personalizable con tu logo.*$/i, "")
    .trim();
  const skuMatch = text.match(
    /\b([A-Z]{1,6}(?:[- ]?[A-Z0-9]{1,8}){0,3})\s+·\s+([^$]{2,80}?)\s+Desde\s+\$/,
  );
  const sku = skuMatch?.[1]?.trim() || "";
  const sourceCategory = skuMatch?.[2]?.trim() || "";
  let description =
    metaContent(html, "og:description") || metaContent(html, "description");
  description = description
    .replace(new RegExp(`\\s+${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} es un artículo promocional[\\s\\S]*$`, "i"), "")
    .trim();
  if (!description) {
    const afterPrice = text.match(/con IVA incluido\s+(.+?)\s+(?:Medida|Área de impresión|Técnica sugerida|Colores)\b/i);
    description = afterPrice?.[1]?.trim() || title;
  }
  const priceMatch = text.match(
    /De\s+50\s+a\s+(\d+)\s+\$([\d,]+(?:\.\d{1,2})?)/i,
  );
  const supplierCost = priceMatch
    ? Number(priceMatch[2].replace(/,/g, ""))
    : null;
  const images = entry.images?.length
    ? entry.images
    : [metaContent(html, "og:image")].filter(Boolean);
  return {
    title,
    description,
    ...classificationFor(entry.url, title, description, sourceCategory),
    images,
    supplierUrl: entry.url,
    sku,
    supplierCost,
    currency: supplierCost === null ? null : "MXN",
    personalizationSupported: true,
    stockStatus: /in stock|in_stock/i.test(text) ? "in_stock" : "unknown",
    supplierPriceTier: priceMatch ? `50-${priceMatch[1]}` : "",
  };
}

export function parseEnlaceProduct(html, entry) {
  const text = cleanText(html, 200000);
  const slug = new URL(entry.url).pathname.split("/").filter(Boolean).at(-1) || "";
  const sku = slug.toUpperCase();
  const headings = allTagText(html, "h2").filter(
    (heading) =>
      !/^(descripción|productos relacionados|información básica)$/i.test(heading),
  );
  const heading = headings[0] || "";
  const title = heading && !heading.toLowerCase().includes(sku.toLowerCase())
    ? `${heading} ${sku}`
    : heading || sku;
  let description =
    metaContent(html, "og:description") || metaContent(html, "description");
  description = description
    .replace(/•\s*El color de los artículos[\s\S]*$/i, "")
    .trim();
  if (!description) description = title;
  const categoryMatch = text.match(/Categoría\s+([A-ZÁÉÍÓÚÑ ]{3,60}?)\s+(?:Material|Medida|Color|Productos relacionados)\b/i);
  const sourceCategory = categoryMatch?.[1]?.trim() || "";
  const htmlImages = [
    ...html.matchAll(/<img[^>]+src=["']([^"']+)["']/gi),
  ]
    .map((match) => decodeEntities(match[1]))
    .filter((src) => /wp-content\/uploads\//i.test(src))
    .filter((src) => !/logo|icon|placeholder/i.test(src));
  const images = [...new Set([...(entry.images || []), ...htmlImages])].slice(0, 12);
  return {
    title,
    description,
    ...classificationFor(entry.url, title, description, sourceCategory),
    images,
    supplierUrl: entry.url,
    sku,
    supplierCost: null,
    currency: null,
    personalizationSupported: true,
    stockStatus: /in stock|instock/i.test(text) ? "in_stock" : "unknown",
    status: "draft",
  };
}

export async function catalogPlan(sourceKey, { fetchText } = {}) {
  const source = CATALOG_SOURCES[sourceKey];
  if (!source) throw new ApiError("Fuente de catálogo no válida.");
  let xml;
  if (fetchText) {
    xml = await fetchText(source.sitemapUrl);
  } else {
    await checkRobots(source.sitemapUrl);
    const result = await publicFetch(source.sitemapUrl, {
      maxBytes: 5_000_000,
      timeout: 20000,
    });
    if (result.status !== 200)
      throw new ApiError(`El sitemap del proveedor respondió HTTP ${result.status}.`, 502);
    xml = result.text;
  }
  const entries = parseSitemap(xml, sourceKey);
  return { source: sourceKey, sourceName: source.name, total: entries.length, entries };
}

export async function importCatalogEntries(
  repository,
  { source: sourceKey, entries, pricing } = {},
  { fetchPage } = {},
) {
  const source = CATALOG_SOURCES[sourceKey];
  if (!source) throw new ApiError("Fuente de catálogo no válida.");
  if (!Array.isArray(entries) || !entries.length || entries.length > 20)
    throw new ApiError("Envía entre 1 y 20 productos por lote de extracción.");
  const products = [];
  const failures = [];
  let index = 0;
  async function worker() {
    while (index < entries.length) {
      const entry = entries[index++];
      try {
        const url = new URL(entry.url);
        if (!source.productPath.test(url.pathname))
          throw new Error("URL fuera del catálogo esperado.");
        const html = fetchPage
          ? await fetchPage(url.href)
          : (await fetchSupplierPage(url.href)).text;
        products.push(
          sourceKey === "promocionales-api"
            ? parsePromocionalesApiProduct(html, { ...entry, url: url.href })
            : parseEnlaceProduct(html, { ...entry, url: url.href }),
        );
      } catch (error) {
        failures.push({ url: entry?.url || "", reason: error.message });
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, entries.length) }, worker));
  if (!products.length)
    return {
      sourceName: source.name,
      received: entries.length,
      imported: 0,
      created: 0,
      updated: 0,
      published: 0,
      drafts: 0,
      skipped: failures.length,
      failures,
    };
  const result = await importBulkCatalog(repository, {
    sourceName: source.name,
    pricing,
    products,
  });
  return { ...result, failures, skipped: result.skipped + failures.length };
}
