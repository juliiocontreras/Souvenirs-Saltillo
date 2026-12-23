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
    <Storefront
      products={products}
      total={total}
      unavailable={unavailable}
      whatsappNumber={whatsappNumber}
      initialFilters={initialFilters}
    />
  );
}
