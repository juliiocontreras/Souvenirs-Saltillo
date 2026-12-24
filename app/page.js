import { catalogRepository } from "../lib/catalog-store.mjs";
import Storefront from "./components/Storefront";
import { readStoreFilters } from "../packages/core/storefront.mjs";
import { contactSettings } from "../lib/contact-settings.mjs";
import { publicProductsPage } from "../lib/catalog-page.mjs";
import "./storefront-fonts.css";
import "./storefront.css";
import { storefrontMetadata } from "../lib/seo.mjs";
export const dynamic = "force-dynamic";
export async function generateMetadata({ searchParams }) {
  return storefrontMetadata(readStoreFilters(await searchParams));
}
export default async function Home({ searchParams }) {
  const initialFilters = readStoreFilters(await searchParams);
  let products = [],
    total = 0,
    unavailable = false;
  try {
    ({ products, total } = await publicProductsPage(
      catalogRepository,
      initialFilters,
    ));
  } catch {
    unavailable = true;
  }
  let whatsappNumber = "";
  try {
    ({ whatsappNumber } = await contactSettings());
  } catch {
    // A settings outage must not publish a stale or unverified destination.
  }
  return (
    <>
      {/* Solo la primera foto del hero es crítica: precargarla con el
          mismo srcset que usa la diapositiva evita duplicar la descarga. */}
      <link
        rel="preload"
        as="image"
        imageSrcSet="/images/backpack-hero-828.webp 828w, /images/backpack-hero-1600.webp 1600w"
        imageSizes="100vw"
        fetchPriority="high"
      />
      <Storefront
      products={products}
      total={total}
      unavailable={unavailable}
      whatsappNumber={whatsappNumber}
        initialFilters={initialFilters}
      />
    </>
  );
}
