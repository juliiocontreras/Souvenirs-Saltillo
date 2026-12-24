import test from "node:test";
import assert from "node:assert/strict";
import {
  buildOrderEmails,
  sendOrderEmails,
  ORDER_EMAIL_TO,
} from "../lib/order-email.mjs";

const order = {
  id: "12345678-aaaa-bbbb-cccc-dddddddddddd",
  totalCents: 74900,
  currency: "MXN",
  deliveryMethod: "pickup",
  items: [
    { title: "Taza Saltillo", quantity: 2, lineTotalCents: 59900 },
    { title: "Llavero", quantity: 1, lineTotalCents: 15000 },
  ],
  customer: {
    name: "Cliente",
    email: "cliente@example.test",
    phone: "+52 844 000 0000",
  },
  shipping: null,
};

test("aviso de pedido: tienda y cliente, con teléfono y sin tiempos inventados", () => {
  const { admin, customer } = buildOrderEmails(order);
  assert.equal(admin.to, ORDER_EMAIL_TO);
  assert.match(admin.subject, /Pedido nuevo pagado 12345678/);
  assert.match(admin.text, /Taza Saltillo × 2/);
  assert.match(admin.text, /Teléfono: \+52 844 000 0000/);
  assert.match(admin.text, /Recoger en Saltillo/);
  assert.equal(customer.to, "cliente@example.test");
  assert.match(customer.text, /quedó pagado/);
  assert.doesNotMatch(customer.text, /días|horas/);
});

test("sendOrderEmails manda por Resend y sin clave se omite", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return { ok: true, status: 200, json: async () => ({ id: "em_1" }) };
  };
  const sent = await sendOrderEmails(order, {
    apiKey: "re_test",
    fetchImpl,
  });
  assert.deepEqual(sent, { skipped: false, sent: ["admin", "customer"] });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, "https://api.resend.com/emails");
  assert.equal(calls[0].body.reply_to, ORDER_EMAIL_TO);
  const skipped = await sendOrderEmails(order, { apiKey: "", fetchImpl });
  assert.equal(skipped.skipped, true);
  assert.equal(calls.length, 2);
});
