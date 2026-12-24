// Orquesta el checkout y el webhook de Stripe. Las dependencias se inyectan
// (repositorio, cliente de Stripe) para probar sin llamar a la API real.
// El navegador nunca fija precios: createCheckoutSession revalida el carrito
// contra el catálogo publicado antes de crear la sesión.
import { ApiError } from "./admin-auth.mjs";
import { catalogRepository } from "./catalog-store.mjs";
import { orderRepository } from "./order-store.mjs";
import { getStripeClient } from "./stripe-client.mjs";
import { sendOrderEmails } from "./order-email.mjs";
import {
  validateCartRequest,
  resolveCartItems,
  buildCheckoutLineItems,
  buildShippingOptions,
  shippingFlatRateCents,
  buildOrderFromSession,
  snapshotStripeLineItems,
} from "../packages/core/orders.mjs";

// Llave de idempotencia por intento de compra: el navegador genera un ID
// por apertura del carrito y aquí se mezcla con el contenido, así un doble
// clic o un reintento de red devuelve la misma sesión de Stripe en vez de
// crear otra, y cambiar cantidades genera una llave nueva.
function checkoutIdempotencyKey(attemptId, requested) {
  const seed = JSON.stringify(requested);
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  const attempt =
    typeof attemptId === "string" && /^[\w-]{8,64}$/.test(attemptId)
      ? attemptId
      : crypto.randomUUID();
  return `checkout-${attempt}-${hash.toString(16)}`;
}

export async function createCheckoutSession({
  items,
  origin,
  attemptId = null,
  repository = catalogRepository,
  stripe = null,
} = {}) {
  let requested;
  try {
    requested = validateCartRequest(items);
  } catch (error) {
    throw new ApiError(error.message, 422);
  }
  let lines;
  try {
    lines = resolveCartItems(requested, await repository.listPublicProducts());
  } catch (error) {
    throw new ApiError(error.message, 422);
  }
  const session = await (stripe || getStripeClient()).checkout.sessions.create(
    {
      mode: "payment",
      line_items: buildCheckoutLineItems(lines),
      shipping_options: buildShippingOptions(shippingFlatRateCents()),
      shipping_address_collection: { allowed_countries: ["MX"] },
      // Teléfono del cliente para coordinar recogida/entrega; se guarda
      // en el pedido desde customer_details.phone.
      phone_number_collection: { enabled: true },
      success_url: origin + "/checkout/success?session_id={CHECKOUT_SESSION_ID}",
      cancel_url: origin + "/checkout/cancel",
      metadata: { source: "souvenirs-saltillo" },
    },
    { idempotencyKey: checkoutIdempotencyKey(attemptId, requested) },
  );
  if (!session?.url)
    throw new ApiError("Stripe no devolvió una página de pago.", 503);
  return { url: session.url, sessionId: session.id };
}

// Idempotencia en dos niveles: el ID de evento de Stripe se registra una
// sola vez (recordStripeEvent), y el pedido se busca por stripeSessionId
// antes de crearse, así que un reintento del webhook actualiza el mismo
// pedido en lugar de duplicarlo. El evento se registra después de procesar:
// si el proceso falla, Stripe reintentará y el evento se procesará entonces.
export async function handleStripeWebhook({
  rawBody,
  signature,
  stripe = null,
  orders = orderRepository,
  webhookSecret = process.env.STRIPE_WEBHOOK_SECRET,
  notifyOrder = sendOrderEmails,
} = {}) {
  if (!webhookSecret)
    throw new ApiError(
      "El webhook de Stripe aún no está configurado en el servidor.",
      503,
    );
  // El cliente se construye después de validar el secreto: sin
  // STRIPE_SECRET_KEY el error debe decir que falta la clave, no que la
  // firma es inválida.
  const client = stripe || getStripeClient();
  let event;
  try {
    // En Workers el SDK usa SubtleCryptoProvider y la verificación síncrona
    // no funciona ("cannot be used in a synchronous context"): la API
    // asíncrona es la salida oficial (spike R2).
    event = await client.webhooks.constructEventAsync(
      rawBody,
      signature,
      webhookSecret,
    );
  } catch {
    throw new ApiError("Firma del webhook inválida.", 400);
  }
  if (await orders.hasStripeEvent(event.id))
    return { eventId: event.id, type: event.type, duplicate: true };
  let order = null;
  // Solo se marca Pagado con payment_status pagado: una sesión completada
  // con pago asíncrono pendiente (p. ej. OXXO) llega primero como
  // completed sin pagar y después como async_payment_succeeded.
  const paidSessionEvent =
    (event.type === "checkout.session.completed" ||
      event.type === "checkout.session.async_payment_succeeded") &&
    event.data.object?.payment_status === "paid";
  if (paidSessionEvent) {
    const session = event.data.object;
    const lineItems = await client.checkout.sessions.list(session.id, {
      expand: ["data.price.product"],
    });
    const existing = await orders.getOrderBySession(session.id);
    order = await orders.saveOrder({
      ...buildOrderFromSession(
        session,
        snapshotStripeLineItems(lineItems?.data),
        existing?.id || null,
      ),
      ...(existing?.notifiedAt ? { notifiedAt: existing.notifiedAt } : {}),
      ...(existing?.createdAt ? { createdAt: existing.createdAt } : {}),
    });
    if (!order.notifiedAt) {
      // Aviso por correo a la tienda y confirmación al cliente. Si el
      // envío falla, se lanza antes de registrar el evento: Stripe
      // reintenta y el aviso se manda entonces, sin duplicar el pedido.
      const notice = await notifyOrder(order);
      if (!notice?.skipped) {
        order = await orders.saveOrder({
          ...order,
          notifiedAt: new Date().toISOString(),
        });
      }
    }
  }
  await orders.recordStripeEvent(event.id, event.type);
  return {
    eventId: event.id,
    type: event.type,
    orderId: order?.id || null,
    duplicate: false,
  };
}
