import { NextResponse } from "next/server";
import { catalogRepository } from "../../../../../lib/catalog-store.mjs";
import { requireAdmin, jsonBody } from "../../../../../lib/admin-auth.mjs";
import { importBulkCatalog } from "../../../../../lib/bulk-catalog-service.mjs";
import { apiError } from "../../../../../lib/api-response.mjs";

export const dynamic = "force-dynamic";

export async function POST(request) {
  try {
    await requireAdmin(request, { write: true });
    const body = await jsonBody(request, 2_000_000);
    return NextResponse.json(await importBulkCatalog(catalogRepository, body));
  } catch (error) {
    return apiError(error);
  }
}
