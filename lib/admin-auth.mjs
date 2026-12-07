import {
  authConfigured,
  validSessionToken,
  sessionHash,
  credentialVersion,
  SESSION_COOKIE,
  SESSION_MS,
  sessionToken,
} from "../packages/core/auth.mjs";
import { catalogRepository } from "./catalog-store.mjs";

export class ApiError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
export async function requestSession(request) {
  if (!authConfigured()) return null;
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!(await validSessionToken(token, process.env.AUTH_SECRET))) return null;
  const hash = await sessionHash(token);
  const session = await catalogRepository.getSession(hash);
  if (
    !session ||
    session.expiresAt <= Date.now() ||
    session.credentialVersion !== (await credentialVersion())
  )
    return null;
  return { ...session, hash };
}
export async function tokenSession(token) {
  return requestSession({ cookies: { get: () => ({ value: token }) } });
}
export async function requireAdmin(request, { write = false } = {}) {
  if (!authConfigured())
    throw new ApiError(
      "El acceso administrativo aún no está configurado en el servidor.",
      503,
    );
  const session = await requestSession(request);
  if (!session) throw new ApiError("Inicia sesión para acceder al panel.", 401);
  if (write) assertOrigin(request);
  return session;
}
export function assertOrigin(request) {
  const expected = process.env.APP_ORIGIN || new URL(request.url).origin;
  if (request.headers.get("origin") !== expected)
    throw new ApiError("La solicitud no proviene del panel autorizado.", 403);
}
export async function newSession() {
  const expiresAt = Date.now() + SESSION_MS;
  const token = await sessionToken(process.env.AUTH_SECRET, expiresAt);
  await catalogRepository.saveSession(await sessionHash(token), {
    expiresAt,
    credentialVersion: await credentialVersion(),
    createdAt: new Date().toISOString(),
  });
  return token;
}
export function loginNonce() {
  return [...crypto.getRandomValues(new Uint8Array(24))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
export async function jsonBody(request, maxBytes = 100000) {
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError("Faltan datos.");
  let size = 0;
  const chunks = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maxBytes) {
        await reader.cancel();
        throw new ApiError("La solicitud es demasiado grande.", 413);
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    const result = JSON.parse(new TextDecoder().decode(bytes));
    if (!result || Array.isArray(result) || typeof result !== "object")
      throw new Error();
    return result;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError("Datos inválidos.");
  }
}
export function cookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: SESSION_MS / 1000,
  };
}
