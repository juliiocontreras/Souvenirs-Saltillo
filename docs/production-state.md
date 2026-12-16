# Estado de producción — 15 de diciembre de 2026

## Migración de Neon a Cloudflare D1 (tienda caída y restaurada)

- El 2026-12-15 la tienda quedó sin catálogo: `/api/products` respondía 503
  porque Neon devolvió error 402 (cuota gratuita superada). Decisión de
  Julio: migrar directo a D1 gratis aunque pedidos y cotizaciones
  históricos quedaran inaccesibles en Neon suspendido.
- Persistencia ahora en Cloudflare D1 (binding `DB`, repositorios en
  `packages/core/d1-repository.mjs`; selección en `lib/store-backend.mjs`:
  D1 manda si existe el binding, `DATABASE_URL`/archivo quedan como
  fallback local). `DATABASE_URL` sigue configurado pero ya no se usa.
- La cuenta ya tenía 10/10 bases D1 del plan gratuito, así que las tablas
  `souvenirs_*` viven por ahora en la D1 `mailflare`
  (86d7909b-10ec-43d4-b974-280dda158f78), prácticamente vacía. Pendiente:
  mover a una base dedicada cuando se libere un slot o se pague plan.
- Catálogo reconstruido desde los JSON locales de importación masiva:
  4,596 registros (4,301 publicados de Promocionales API, 295 borradores:
  292 de Enlace sin precios + 3 de API). Pedidos, cotizaciones, sesiones y
  fotos manuales de Neon NO se migraron (inaccesibles); las tablas nuevas
  arrancaron vacías, sin datos inventados. El borrador previo sin status
  tampoco existe ya.
- Neon quedó suspendido por cuota con los datos históricos inaccesibles
  hasta que la cuota se renueve o se pague plan; si eso pasa, se puede
  exportar y reconciliar pedidos/cotizaciones.

# Estado de producción — 14 de noviembre de 2026

## Migración a Cloudflare (en curso, sin corte todavía)

- Código adaptado a Cloudflare Workers con OpenNext 1.20.x en `main` (commit
  local, sin push): driver HTTP de Neon, auth WebCrypto, webhook con
  `constructEventAsync`, scraper JSON-LD por regex + `cheerio/slim` para OG,
  sin `output: "standalone"` ni `maxDuration`. Suite 141 tests (137 pass,
  4 skipped sin base Neon), `npm run build` y `npm run cf:build` en verde;
  bundle del Worker 1,73 MB gzip.
- **Pendiente antes del corte:** desplegar la preview con los secretos
  reales y hacer el smoke test contra la base Neon real (byte a byte de
  logos/fotos, checkout + webhook real, login admin, importación por link y
  por lotes, monitor con el Worker existente). Sin `DATABASE_URL` real no se
  pudo verificar en local.
- Render Free sigue sirviendo `suvenirssaltillo.shop` hasta el corte
  verificado; no se tocó el DNS.

# Estado de producción — 25 de octubre de 2026

- Tienda: https://suvenirssaltillo.shop; panel: https://suvenirssaltillo.shop/login.
- Render Free: servicio `suvenirssaltillo`, en la cuenta `contacto@suvenirssaltillo.shop`.
- Base persistente: Neon, organización `sourvenirs`. No se volvió a migrar al publicar en Render.
- DNS autoritativo: Cloudflare. GoDaddy conserva el registro del dominio.
- HTTPS y redirección de `www` al dominio raíz comprobados. `APP_ORIGIN` usa el raíz.
- Correo: `contacto@suvenirssaltillo.shop` reenvía a `juliiocontreras@gmail.com`.
- Tavily configurado con límite local de 900 búsquedas por mes UTC.
- El 25 de octubre se guardó una vista previa real del termo de Temu compartido por
  el propietario. Extrajo título y descripción; imagen, costo, moneda y entrega
  quedaron pendientes. No se publicó el producto.
- El monitor nuevo de Cloudflare está **preparado, no activado**. El propietario
  confirmó Workers Free, pero las conexiones de proveedores dejaron de estar
  disponibles antes del despliegue. Aún falta retirar el scheduler de BasicDeploy,
  que estaba activo en la última inspección, y verificar el nuevo recorrido.
- GitHub Actions sigue como alternativa sin secrets disponibles para activarlo.
- WhatsApp público del negocio: 2291437041, configurado el 9 de noviembre de
  2026 como `WHATSAPP_NUMBER=522291437041` en Render; el enlace wa.me ya se
  ve en el catálogo y en el pie.

## Checkout con Stripe (código listo, sin configurar en producción)

- Carrito + Stripe Checkout alojado + webhook + panel de pedidos, construido
  el 9 de noviembre de 2026 (ver [checkout.md](checkout.md)). Cuenta tapmkt,
  pago único, productos físicos, MXN. Sin push a producción todavía.
- Supuestos pendientes de confirmación: precios del catálogo ya incluyen IVA
  (`TAX_INCLUDED = true`); envío a todo México con tarifa plana de $150 MXN
  (`SHIPPING_FLAT_RATE_MXN_CENTS=15000` por defecto), recoger en Saltillo
  gratis.
- Falta para el pase a producción: publicar el primer producto, poner
  `STRIPE_SECRET_KEY` y `STRIPE_WEBHOOK_SECRET` en Render, crear el webhook
  en Stripe para `https://suvenirssaltillo.shop/api/stripe/webhook` con el
  evento `checkout.session.completed`, y hacer una compra de prueba con
  reembolso.

Ver [cloudflare-monitor.md](cloudflare-monitor.md) para la activación sin duplicar
programadores y [render-free.md](render-free.md) para los límites del hosting.
La bandeja de importaciones conserva consultas pendientes, no cambios de formulario
sin guardar. El asistente de cotización es guiado y no garantiza atención inmediata
cuando Render Free está dormido.

## Registro histórico (no describe el hosting actual)

### Primer despliegue — 13 de octubre de 2026

- Tienda: https://r1q3g0ao.basicdeploy.com
- Panel: https://r1q3g0ao.basicdeploy.com/login
- Hosting: BasicDeploy, contenedor `r1q3g0ao`, plan gratuito de 256 MB.
- Base: PostgreSQL del hosting; catálogo, sesiones e historial persistentes.
- Acceso: contraseña aleatoria entregada por archivo privado al propietario; no hay
  contraseña predeterminada, cuenta de demostración ni credenciales en este repositorio.
- Monitor: scheduler del hosting instalado. Primera ejecución completada y estado
  conservado tras reiniciar; no había enlaces de productos guardados para revisar.
- Horarios de Saltillo: 02:17, 06:17, 10:17, 14:17, 18:17 y 22:17.
- GitHub `Supplier monitor`: desactivado para evitar dos schedulers. La conexión de
  GitHub no permite escribir secrets de Actions; el worker usa el secreto privado
  del hosting y registra resultados en la misma base.
- Búsqueda automática: **Tavily activado el 14 de octubre de 2026**. Plan gratuito
  y clave verificados; búsqueda real con tres resultados y contador persistente
  comprobado en el panel (1 de 900 consultas al realizar la prueba).

Verificación sobre HTTPS real: login, cookie Secure/HttpOnly/SameSite, APIs privadas,
rechazo de URL privada, importación de ficha sintética sin publicarla, catálogo
público vacío, autorización del monitor, origen externo rechazado, logout y replay,
vista móvil a 390 px sin desbordamiento. Sin errores JavaScript tras adaptar la
transformación HTML del hosting. El aviso del proveedor queda visible en el pie.

No se han importado productos comerciales ni se verificó un proveedor real del
negocio. Algunas fuentes requerirán un adaptador o API. No hay checkout ni pedidos.

## Configurar o rotar Tavily

La cuenta ya está conectada. Estos pasos se conservan para rotar la clave o para
configurar otra instalación; el rediseño de tienda conserva la configuración privada.

1. Crear cuenta y generar una clave en https://www.tavily.com/pricing.
2. Abrir BasicDeploy, contenedor `r1q3g0ao`, terminal.
3. Ejecutar `python3 /workspace/saltillo/current/ops/configure-search.py`.
4. Introducir la clave en el prompt privado. El script verifica el plan gratuito y la clave,
   guarda la clave con permisos 600 y reinicia únicamente esta aplicación.
5. Abrir el panel, comprobar que desaparece el aviso de búsqueda pendiente y
   ejecutar **Revisar proveedores** después de guardar productos reales.

El plan de Tavily y sus cuotas se eligen en la cuenta del propietario. No se ha
contratado ningún servicio o complemento de pago. El contenedor gratuito puede
suspenderse; el hook reinicia la tienda y recupera la revisión pendiente al despertar.
Una ejecución estricta sin tráfico exige un hosting sin suspensión.

## Operación

Los releases están separados de `/workspace/saltillo-private.env` y del estado del
monitor. `/workspace/.bd_boot.sh` inicia la versión señalada por
`/workspace/saltillo/current`. El archivo privado no forma parte de los paquetes.
Rotar `ADMIN_PASSWORD` o `AUTH_SECRET` invalida sesiones anteriores.

CI verifica código y PostgreSQL. **Package production** publica un paquete standalone
del mismo commit verificado; no actualiza el contenedor automáticamente. Instalar
cada versión comprobando su checksum y conservar la anterior para revertir.
Ver [deployment.md](deployment.md) para configuración, límites y recuperación.

Tavily opera con un tope de 900 consultas locales por mes UTC. El panel muestra
el contador; se pausa búsqueda al agotarlo y continúa el monitor. La clave del
propietario se transfirió cifrada y se guardó únicamente en el archivo privado
del hosting, con permisos 600. No forma parte de los releases ni del repositorio.
