import { NextResponse } from "next/server";
import { ApiError } from "./admin-auth.mjs";
export function apiError(error) {
  if (error instanceof ApiError)
    return NextResponse.json(
      { error: error.message },
      { status: error.status },
    );
  if (error?.code?.startsWith("SUPPLIER_"))
    return NextResponse.json(
      { error: error.message, status: error.code },
      { status: 422 },
    );
  // Se registra también el mensaje: solo el código/nombre no basta para
  // diagnosticar errores del driver sin código (p. ej. NeonDbError sin
  // `.code`), que antes se veían todos iguales en el tail.
  console.error(
    "Catalog request failed:",
    error?.code || error?.name || "Error",
    error?.message || "",
  );
  return NextResponse.json(
    {
      error:
        "No fue posible completar la operación. Revisa la configuración del servidor e inténtalo de nuevo.",
    },
    { status: 503 },
  );
}
