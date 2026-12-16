// Normalización de columnas `bytea` en un solo punto. El driver HTTP de
// Neon devuelve `bytea` como Buffer (igual que `pg`), pero el endpoint
// podría devolver el valor como texto en algún caso borde; aceptar los tres
// formatos y convertir siempre a bytes antes de servir el logo o la foto.
// Ver spikes R1: plan B `decode($n,'base64')` si el smoke test en vivo
// contradice el round-trip Buffer.
export function toBytes(value) {
  if (value == null) return null;
  if (value instanceof Uint8Array) return value;
  // Cloudflare D1 devuelve las columnas BLOB como ArrayBuffer.
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (typeof value === "string") {
    if (value.startsWith("\\x")) {
      const hex = value.slice(2);
      const bytes = new Uint8Array(hex.length / 2);
      for (let i = 0; i < bytes.length; i++)
        bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
      return bytes;
    }
    const bin = atob(value);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  throw new Error("Valor binario no reconocido.");
}

export function bytesEqual(a, b) {
  const left = toBytes(a),
    right = toBytes(b);
  if (!left || !right || left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
  return diff === 0;
}
