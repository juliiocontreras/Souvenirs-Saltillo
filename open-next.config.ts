// Adaptador de Cloudflare Pages (OpenNext). Sin caché incremental (la app
// no usa ISR/SSG: las páginas son force-dynamic) y sin R2/D1/KV: la
// persistencia sigue en Neon y las imágenes en bytea.
import { defineCloudflareConfig } from "@opennextjs/cloudflare";

export default defineCloudflareConfig();
