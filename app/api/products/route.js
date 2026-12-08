import { NextResponse } from "next/server";
import { catalogRepository } from "../../../lib/catalog-store.mjs";
import { requireAdmin, jsonBody, ApiError } from "../../../lib/admin-auth.mjs";
import { createManualProduct } from "../../../lib/catalog-service.mjs";
import { apiError } from "../../../lib/api-response.mjs";
import { readStoreFilters } from "../../../packages/core/storefront.mjs";
import { publicProductsPage } from "../../../lib/catalog-page.mjs";
export const dynamic = "force-dynamic";
export async function GET(request) {
  try {
    if (new URL(request.url).searchParams.get("scope") === "admin") {
      await requireAdmin(request);
      return NextResponse.json({
        products: await catalogRepository.listProducts(),
      });
    }
    const params = new URL(request.url).searchParams;
    const ids = (params.get("ids") || "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean)
      .slice(0, 100);
    if (ids.length) {
      const wanted = new Set(ids);
      const products = (await catalogRepository.listPublicProducts()).filter(
        (product) => wanted.has(product.id),
      );
      return NextResponse.json({ products, total: products.length });
    }
    return NextResponse.json(
      await publicProductsPage(catalogRepository, readStoreFilters(params), {
        limit: Number(params.get("limit")),
        offset: Number(params.get("offset")),
      }),
    );
  } catch (error) {
    return apiError(error);
  }
}
export async function POST(request) {
  try {
    await requireAdmin(request, { write: true });
    const body = await jsonBody(request);
    if (!body.id) {
      // Sin id: creación manual desde el panel (sin enlace de proveedor).
      const product = await createManualProduct(catalogRepository, body);
      return NextResponse.json({ product }, { status: 201 });
    }
    const product = await catalogRepository.getProduct(body.id);
    if (!product)
      throw new ApiError(
        "Para crear un producto utiliza la vista previa de importación.",
        400,
      );
    if (body.status !== "draft")
      throw new ApiError(
        "Solo se puede retirar un producto desde esta acción. Reimporta y revisa sus datos para publicarlo.",
      );
    return NextResponse.json({
      product: await catalogRepository.saveProduct({
        id: body.id,
        status: "draft",
      }),
    });
  } catch (error) {
    return apiError(error);
  }
}
