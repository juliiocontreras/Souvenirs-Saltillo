import {
  PRODUCT_CATEGORY_NAMES,
  subcategoriesFor,
} from "../packages/core/categories.mjs";

export const SITE_URL = "https://suvenirssaltillo.shop";
export const SITE_NAME = "Souvenirs Saltillo";
export const SITE_DESCRIPTION =
  "Souvenirs, regalos personalizados y artículos promocionales en Saltillo, Coahuila: tazas, termos, agendas, textiles y sets de regalo para empresas, eventos y ocasiones especiales. Cotiza por WhatsApp.";
export const OG_IMAGE = {
  url: "/images/gifts-hero.webp",
  width: 1681,
  height: 936,
  alt: "Regalos y souvenirs personalizados de Souvenirs Saltillo",
};

export const siteMetadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default:
      "Souvenirs Saltillo | Regalos personalizados y promocionales en Saltillo",
    template: "%s | Souvenirs Saltillo",
  },
  description: SITE_DESCRIPTION,
  keywords: [
    "souvenirs Saltillo",
    "regalos personalizados Saltillo",
    "artículos promocionales Saltillo",
    "promocionales para empresas",
    "tazas y termos personalizados",
    "agendas personalizadas",
    "sets de regalo empresariales",
    "recuerdos de Saltillo",
  ],
  openGraph: {
    type: "website",
    locale: "es_MX",
    url: "/",
    siteName: SITE_NAME,
    title:
      "Souvenirs Saltillo | Regalos personalizados y promocionales en Saltillo",
    description: SITE_DESCRIPTION,
    images: [OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title:
      "Souvenirs Saltillo | Regalos personalizados y promocionales en Saltillo",
    description: SITE_DESCRIPTION,
    images: [OG_IMAGE.url],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-image-preview": "large" },
  },
  icons: {
    icon: "/images/brand-mark.png",
    apple: "/images/brand-mark.png",
  },
  manifest: "/manifest.webmanifest",
  category: "shopping",
};

export function storefrontMetadata({ category, subcategory, query }) {
  if (query) {
    return {
      title: `Resultados para “${query}”`,
      robots: { index: false, follow: true },
      alternates: { canonical: "/" },
    };
  }
  if (!category || category === "Todos")
    return { alternates: { canonical: "/" } };
  const label = subcategory ? `${subcategory} · ${category}` : category;
  const subs = subcategoriesFor(category);
  const description = subcategory
    ? `${subcategory} personalizados en Saltillo, Coahuila. Explora el catálogo de ${category.toLocaleLowerCase("es-MX")} de Souvenirs Saltillo y cotiza por WhatsApp para empresas, eventos y regalos.`
    : `${category} personalizados en Saltillo, Coahuila${subs.length ? `: ${subs.join(", ").toLocaleLowerCase("es-MX")}` : ""}. Explora el catálogo de Souvenirs Saltillo y cotiza por WhatsApp para empresas, eventos y regalos.`;
  const params = new URLSearchParams({ categoria: category });
  if (subcategory) params.set("subcategoria", subcategory);
  const canonical = `${SITE_URL}/?${params.toString()}`;
  return {
    title: `${label} en Saltillo | Souvenirs Saltillo`,
    description,
    openGraph: {
      type: "website",
      locale: "es_MX",
      url: canonical,
      siteName: SITE_NAME,
      title: `${label} en Saltillo | Souvenirs Saltillo`,
      description,
      images: [OG_IMAGE],
    },
    twitter: {
      card: "summary_large_image",
      title: `${label} en Saltillo | Souvenirs Saltillo`,
      description,
      images: [OG_IMAGE.url],
    },
  };
}

export function robotsConfig() {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/admin", "/login", "/checkout", "/api/"],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}

export function sitemapEntries() {
  return [
    { url: `${SITE_URL}/`, changeFrequency: "weekly", priority: 1 },
    ...PRODUCT_CATEGORY_NAMES.map((name) => ({
      url: `${SITE_URL}/?categoria=${encodeURIComponent(name)}`,
      changeFrequency: "weekly",
      priority: 0.8,
    })),
  ];
}

export function siteJsonLd() {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Store",
        "@id": `${SITE_URL}/#tienda`,
        name: SITE_NAME,
        url: `${SITE_URL}/`,
        description: SITE_DESCRIPTION,
        logo: `${SITE_URL}/images/souvenirs-saltillo-logo.webp`,
        image: `${SITE_URL}${OG_IMAGE.url}`,
        email: "contacto@suvenirssaltillo.shop",
        telephone: "+52 229 143 7041",
        address: {
          "@type": "PostalAddress",
          addressLocality: "Saltillo",
          addressRegion: "Coahuila",
          addressCountry: "MX",
        },
        areaServed: { "@type": "City", name: "Saltillo" },
        contactPoint: {
          "@type": "ContactPoint",
          telephone: "+52 229 143 7041",
          email: "contacto@suvenirssaltillo.shop",
          contactType: "sales",
          availableLanguage: "es",
        },
      },
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#sitio`,
        url: `${SITE_URL}/`,
        name: SITE_NAME,
        description: SITE_DESCRIPTION,
        inLanguage: "es-MX",
        publisher: { "@id": `${SITE_URL}/#tienda` },
      },
    ],
  };
}
