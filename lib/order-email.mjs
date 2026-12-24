// Aviso de pedido pagado: correo a la tienda y confirmación al cliente,
// vía Resend. El remitente sale de un dominio ya verificado en Resend
// (suvenirssaltillo.shop aún no lo está ahí) y el reply-to es el correo de
// la tienda. Sin tiempos de entrega inventados: la entrega se coordina
// con el cliente. La clave va en el secreto RESEND_API_KEY del Worker.
import { formatMxnCents } from "../packages/core/cart.mjs";

export const ORDER_EMAIL_TO = "contacto@suvenirssaltillo.shop";
const DEFAULT_FROM = "Souvenirs Saltillo <pedidos@tapmarketing.site>";

function orderLines(order) {
  return (order.items || [])
    .map(
      (item) =>
        `- ${item.title} × ${item.quantity} — ${formatMxnCents(item.lineTotalCents)}`,
    )
    .join("\n");
}

function deliveryText(order) {
  return order.deliveryMethod === "shipping"
    ? "Envío a todo México"
    : "Recoger en Saltillo";
}

// Mensajes puros, testeables sin red.
export function buildOrderEmails(order) {
  const total = formatMxnCents(order.totalCents);
  const folio = String(order.id || "").slice(0, 8).toUpperCase();
  const items = orderLines(order);
  const admin = {
    to: ORDER_EMAIL_TO,
    subject: `Pedido nuevo pagado ${folio} — ${total}`,
    text: [
      `Pedido nuevo pagado en Souvenirs Saltillo (folio ${folio}).`,
      "",
      items,
      "",
      `Total pagado: ${total} ${order.currency || "MXN"}`,
      `Entrega: ${deliveryText(order)}`,
      `Cliente: ${order.customer?.name || "Sin nombre"}`,
      `Correo: ${order.customer?.email || "Sin correo"}`,
      `Teléfono: ${order.customer?.phone || "Sin teléfono"}`,
      order.shipping?.address
        ? `Dirección: ${[
            order.shipping.address.line1,
            order.shipping.address.line2,
            order.shipping.address.city,
            order.shipping.address.state,
            order.shipping.address.postal_code,
          ]
            .filter(Boolean)
            .join(", ")}`
        : null,
      "",
      "El pedido ya quedó registrado en el panel, en Pedidos.",
    ]
      .filter((line) => line !== null)
      .join("\n"),
  };
  const customer = order.customer?.email
    ? {
        to: order.customer.email,
        subject: `Tu pedido en Souvenirs Saltillo quedó pagado (${folio})`,
        text: [
          `Hola${order.customer?.name ? " " + order.customer.name : ""},`,
          "",
          "Tu pedido en Souvenirs Saltillo quedó pagado. Este es el resumen:",
          "",
          items,
          "",
          `Total pagado: ${total} ${order.currency || "MXN"}`,
          `Entrega: ${deliveryText(order)}`,
          "",
          "Te contactaremos para coordinar la entrega. Si necesitas algo, responde a este correo o escríbenos por WhatsApp al 229 143 7041.",
          "",
          "Gracias por tu compra.",
          "Souvenirs Saltillo",
        ].join("\n"),
      }
    : null;
  return { admin, customer };
}

async function sendResendEmail({ apiKey, from, message, fetchImpl }) {
  const response = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: message.to,
      reply_to: ORDER_EMAIL_TO,
      subject: message.subject,
      text: message.text,
    }),
  });
  if (!response.ok)
    throw new Error(`Resend respondió ${response.status} al enviar el aviso.`);
  return response.json().catch(() => ({}));
}

// Envía aviso a la tienda y confirmación al cliente. Sin clave configurada
// se omite sin romper el webhook (skipped); con clave, un fallo lanza para
// que Stripe reintente y el aviso no se pierda.
export async function sendOrderEmails(
  order,
  {
    apiKey = process.env.RESEND_API_KEY,
    from = process.env.ORDER_EMAIL_FROM || DEFAULT_FROM,
    fetchImpl = fetch,
  } = {},
) {
  if (!apiKey) return { skipped: true, sent: [] };
  const { admin, customer } = buildOrderEmails(order);
  const sent = [];
  await sendResendEmail({ apiKey, from, message: admin, fetchImpl });
  sent.push("admin");
  if (customer) {
    await sendResendEmail({ apiKey, from, message: customer, fetchImpl });
    sent.push("customer");
  }
  return { skipped: false, sent };
}
