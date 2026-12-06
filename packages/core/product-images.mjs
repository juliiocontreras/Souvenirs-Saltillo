// Fotos de producto subidas desde el dispositivo. Almacenamiento duradero
// en Postgres (bytea), con el mismo patrón que los logos de cotización
// (packages/core/quote-repository.mjs): una tabla propia, fuera de las
// lecturas del catálogo, y una ruta pública que sirve los bytes. En local
// sin base de datos se guardan en un archivo propio (product-images.json),
// nunca en el disco efímero del despliegue.
// Sin `node:crypto` ni `Buffer`: `Uint8Array` y `crypto.randomUUID()` global
// funcionan en Workers y en Node.
import { toBytes } from "./bytes.mjs";

export const PRODUCT_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
export const PRODUCT_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];

export function productImageUrl(id) {
  return "/api/product-images/" + id;
}

const PNG_MAGIC = [137, 80, 78, 71, 13, 10, 26, 10];
function startsWith(bytes, magic) {
  return magic.every((byte, index) => bytes[index] === byte);
}
function ascii(bytes, start, length) {
  return new TextDecoder().decode(bytes.subarray(start, start + length));
}

export function validateProductImage(bytes, name = "foto") {
  if (!bytes || bytes.length === 0 || bytes.length > PRODUCT_IMAGE_MAX_BYTES)
    throw new Error("Cada foto debe pesar hasta 2 MB.");
  const head = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let type;
  if (startsWith(head, PNG_MAGIC)) type = "image/png";
  else if (head[0] === 255 && head[1] === 216 && head[2] === 255)
    type = "image/jpeg";
  else if (ascii(head, 0, 4) === "RIFF" && ascii(head, 8, 4) === "WEBP")
    type = "image/webp";
  else throw new Error("Sube fotos PNG, JPG o WebP.");
  return {
    name:
      String(name)
        .replace(/[\x00-\x1f\x7f/\\]/g, "")
        .slice(0, 120) || "foto",
    type,
    size: head.length,
  };
}

export class StateProductImageRepository {
  constructor(stateRepository) {
    this.storage = stateRepository;
  }
  async save(image) {
    return this.storage.mutate((state) => {
      state.productImages ||= {};
      state.productImages[image.id] = {
        ...image,
        data: Buffer.from(image.data).toString("base64"),
      };
      const { data, ...receipt } = state.productImages[image.id];
      return receipt;
    });
  }
  async get(id) {
    const record = (await this.storage.read()).productImages?.[id];
    return record
      ? { ...record, data: Buffer.from(record.data, "base64") }
      : null;
  }
}

export class PostgresProductImageRepository {
  // `sql` es el cliente HTTP de Neon. La foto se escribe con cast
  // explícito `$3::bytea` y se lee normalizada con `toBytes`
  // (ver packages/core/bytes.mjs).
  constructor(sql) {
    this.sql = sql;
    this.ready = null;
  }
  async initialize() {
    this.ready ||= this.sql
      .query(
        "CREATE TABLE IF NOT EXISTS souvenirs_product_images (id uuid PRIMARY KEY, product_id uuid, data bytea NOT NULL, content_type text NOT NULL, filename text NOT NULL, created_at timestamptz NOT NULL)",
      )
      .catch((error) => {
        this.ready = null;
        throw error;
      });
    await this.ready;
  }
  async save(image) {
    await this.initialize();
    await this.sql.query(
      "INSERT INTO souvenirs_product_images(id,product_id,data,content_type,filename,created_at) VALUES($1,$2,$3::bytea,$4,$5,$6)",
      [
        image.id,
        image.productId || null,
        image.data,
        image.contentType,
        image.filename,
        image.createdAt,
      ],
    );
    return {
      id: image.id,
      productId: image.productId,
      contentType: image.contentType,
      filename: image.filename,
      createdAt: image.createdAt,
    };
  }
  async get(id) {
    await this.initialize();
    const rows = await this.sql.query(
      "SELECT id,product_id AS \"productId\",data,content_type AS \"contentType\",filename,created_at AS \"createdAt\" FROM souvenirs_product_images WHERE id=$1",
      [id],
    );
    const row = rows[0];
    return row ? { ...row, data: toBytes(row.data) } : null;
  }
}

export function newProductImageId() {
  return crypto.randomUUID();
}
