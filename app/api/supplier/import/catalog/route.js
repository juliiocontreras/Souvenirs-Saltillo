import { NextResponse } from "next/server";
import { catalogRepository } from "../../../../../lib/catalog-store.mjs";
import { requireAdmin, jsonBody, ApiError } from "../../../../../lib/admin-auth.mjs";
import {
  catalogPlan,
  importCatalogEntries,
} from "../../../../../lib/catalog-import-service.mjs";
import { apiError } from "../../../../../lib/api-response.mjs";

export const dynamic = "force-dynamic";

export async function POST(request) {
  try {
    await requireAdmin(request, { write: true });
    const body = await jsonBody(request, 500_000);
    if (body.action === "plan")
      return NextResponse.json(await catalogPlan(body.source));
    if (body.action === "import")
      return NextResponse.json(
        await importCatalogEntries(catalogRepository, body),
      );
    throw new ApiError("Acción de importación no válida.");
  } catch (error) {
    return apiError(error);
  }
}
