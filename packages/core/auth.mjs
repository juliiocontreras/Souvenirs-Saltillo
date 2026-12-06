// Auth de admin sobre WebCrypto global (sin `node:crypto`): funciona en el
// runtime de Workers y en Node. El formato del token no cambia
// (`hex.expires.hex`), así que las sesiones existentes en Neon sobreviven
// a la migración.
export const SESSION_COOKIE = "ss_admin";
export const SESSION_MS = 8 * 60 * 60 * 1000;

const encoder = new TextEncoder();
const toHex = (bytes) =>
  [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
const fromHex = (hex) => {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++)
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
};
const digest = async (text) =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(String(text))));
const hmac = async (secret, text) => {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
  return new Uint8Array(
    await crypto.subtle.sign("HMAC", key, encoder.encode(text)),
  );
};
// Comparación en tiempo constante sobre los bytes (WebCrypto no expone
// `timingSafeEqual`): sin salida anticipada, acumula las diferencias.
function timingSafeEqualBytes(left, right) {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
  return diff === 0;
}
export const sessionHash = async (token) => toHex(await digest(token));
export async function timingSafePasswordMatch(input, expected) {
  return timingSafeEqualBytes(await digest(input), await digest(expected));
}
export function authConfigured(env = process.env) {
  return (
    typeof env.ADMIN_PASSWORD === "string" &&
    env.ADMIN_PASSWORD.length >= 12 &&
    typeof env.AUTH_SECRET === "string" &&
    env.AUTH_SECRET.length >= 32
  );
}
export async function sessionToken(secret, expiresAt = Date.now() + SESSION_MS) {
  if (!secret || secret.length < 32)
    throw new Error("Authentication secret is not configured");
  const body =
    toHex(crypto.getRandomValues(new Uint8Array(32))) + "." + expiresAt;
  return body + "." + toHex(await hmac(secret, body));
}
export async function validSessionToken(token, secret, now = Date.now()) {
  if (
    !secret ||
    secret.length < 32 ||
    typeof token !== "string" ||
    token.length > 200
  )
    return false;
  const [nonce, expires, signature, extra] = token.split(".");
  if (
    extra ||
    !/^[a-f0-9]{64}$/.test(nonce || "") ||
    !/^\d{13}$/.test(expires || "") ||
    Number(expires) <= now ||
    !/^[a-f0-9]{64}$/.test(signature || "")
  )
    return false;
  const expected = await hmac(secret, nonce + "." + expires);
  return timingSafeEqualBytes(fromHex(signature), expected);
}
export function credentialVersion(env = process.env) {
  return sessionHash(env.AUTH_SECRET + "|" + env.ADMIN_PASSWORD);
}
