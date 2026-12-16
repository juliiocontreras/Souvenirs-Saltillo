// Selección de backend de persistencia (2026-12-15, migración a D1).
// Prioridad: binding DB de Cloudflare D1 si existe; si no, el
// comportamiento anterior (Postgres/Neon con DATABASE_URL, archivo en
// desarrollo). El binding solo existe dentro de una petición del Worker,
// así que se resuelve por llamada con getCloudflareContext() de OpenNext
// en vez de al importar el módulo.
let cloudflareModule = null;

export async function d1Binding() {
  try {
    cloudflareModule ||= await import("@opennextjs/cloudflare");
    const { env } = await cloudflareModule.getCloudflareContext({
      async: true,
    });
    return env?.DB || null;
  } catch {
    return null;
  }
}

// Envuelve un repositorio D1 y su fallback tras la misma interfaz: cada
// método resuelve el backend vigente y delega. El fallback se instancia
// una sola vez, bajo demanda.
export function lazyRepository(createD1, createFallback) {
  let fallback = null;
  return new Proxy(
    {},
    {
      get(_target, prop) {
        if (typeof prop !== "string") return undefined;
        return async (...args) => {
          const db = await d1Binding();
          const repository = db
            ? createD1(db)
            : (fallback ||= createFallback());
          // close() es opcional en los repositorios (solo Postgres lo
          // define); el proxy no debe inventarlo como función que falla.
          if (typeof repository[prop] !== "function") {
            if (prop === "close") return undefined;
            throw new TypeError(`repository.${prop} is not a function`);
          }
          return repository[prop](...args);
        };
      },
    },
  );
}
