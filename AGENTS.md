# Konnexa — guía para agentes de código (OpenCode, Claude Code…)

Lee esto antes de tocar el código. Resume cómo está hecho Konnexa y cómo trabajamos con el dueño.

## Cómo trabajar con el dueño (Willington)

- **Responde siempre en español**, en palabras simples: es el dueño del negocio, no un programador. Primero el resultado, después los detalles.
- **Nunca le pidas que pegue tokens, llaves o contraseñas en el chat.** Los secretos van solo en Vercel → Settings → Environment Variables (o en el formulario de Integraciones del panel). Si hace falta uno, dile dónde ponerlo.
- **Pregunta antes de fusionar un PR.** Cuando responde "si" o "fusione" a un PR, ya puedes fusionarlo.
- No inventes resultados: si no pudiste probar algo con el servicio real (WhatsApp, Dropi, Meta, Claude), dilo.
- Cada cambio: rama → commit → PR con descripción en español → preguntar → fusionar.
- No pongas nombres de modelos de IA en commits, PRs ni comentarios.

## Qué es

SaaS multi-tienda para tiendas de **pago contraentrega** (Colombia principalmente): landings con IA, pedidos, bandeja de WhatsApp / Messenger / Instagram con asistente IA, llamadas IA (Vapi), Meta Ads (Creativos), Dropi, agenda de citas, flujos, equipo y cobro de planes con Wompi. Dominio: konnexa.lat.

## Stack

- **Next.js 14** (App Router) + TypeScript + Tailwind. Desplegado en **Vercel**.
- **Supabase** (Postgres + Storage, bucket público `landing-images`). Esquema en `supabase/schema.sql` y `supabase/migrations/`.
- IA: **Anthropic** (`@anthropic-ai/sdk`) para el asistente y las landings; **Whisper en Groq** (`GROQ_API_KEY`, `lib/server/transcribe.ts`) para transcribir notas de voz, con **Gemini** de respaldo; Gemini también para imágenes.
- `ffmpeg-static` convierte audios a nota de voz de WhatsApp (OGG/Opus). `next.config.js` incluye el binario en las rutas que lo usan (`outputFileTracingIncludes`).

## Cómo está organizado

- `app/` páginas del panel y `app/api/` rutas del servidor. `middleware.ts` protege todo salvo las rutas públicas.
- `lib/` código compartido (tipos en `lib/types.ts`, reglas de negocio puras). `lib/server/` solo servidor.
- `components/` interfaz por sección (`crm/` = Mensajes, `orders/`, `ads/` = Creativos, `products/`, `integrations/`, `automations/`, `stores/` = Mis tiendas, `account/`, `layout/`).

### Multi-tienda (importante)

- Cada tienda es una `organization`; las personas entran por `memberships` con rol `owner` | `admin` | `member`.
- `db()` (en `lib/server/db.ts`) ya filtra por la tienda de la sesión. `rawDb()` ve todo: úsalo solo cuando de verdad necesites otra tienda.
- `currentOrgId()`, `currentRole()`, `runWithOrg()` en `lib/server/tenant.ts`. `requireManager()` (owner/admin) en `lib/server/integrations-api.ts`.
- Mucha configuración se guarda como JSON en la tabla `settings` (una fila por tienda e `id`), por ejemplo: `integrations` (llaves cifradas), `wa_bot` (asistente), `wa_bot_state` (estado por chat), `wa_agents` (asesores), `wa_conv_assign`, `wa_products` (productos de WhatsApp), `wa_product_media` (fotos y nota de voz por producto), `store_logo`.

### Piezas principales

- **Asistente IA**: `lib/bot.ts` (ajustes y tipos) y `lib/server/bot.ts` (instrucciones, herramientas, `runBot`). Lo dispara `lib/server/bot-inbound.ts` al llegar un mensaje. Herramientas: `consultar_pedidos`, `crear_pedido`, `pasar_a_humano`, `enviar_medios` (fotos y nota de voz del producto, una vez por cliente). Las instrucciones están escritas para que converse corto y paso a paso: no las vuelvas "vendedoras".
- **WhatsApp Cloud API**: `lib/server/whatsapp.ts` (envío de texto, plantillas, `sendMedia`), webhook en `app/api/whatsapp/webhook`, guardado en `lib/server/wa-store.ts`. Ventana de 24 h: fuera de ella solo plantillas.
- **Mensajes (bandeja)**: `components/crm/OmnichannelInbox.tsx`; adjuntos en `components/crm/ChatAttach.tsx` (subida directa a Storage con enlace firmado, porque Vercel no acepta peticiones de más de 4,5 MB).
- **Equipo y reparto**: `lib/server/crm-store.ts` (asesores, asignaciones, `ensureAgentFor` crea el asesor al aceptar la invitación). Invitaciones por correo con Resend: `lib/server/invite-email.ts`.
- **Productos de WhatsApp** (sin landing): `lib/products.ts`, `lib/server/products.ts` (ids `prd-…`, no tienen fila en `landings`; por eso el pedido guarda `landing_id` vacío). `sellables()` = landings publicadas + productos activos.
- **Pedidos a mano**: `lib/server/manual-order.ts` y `components/orders/NewOrderModal.tsx`.
- **Dropi**: `lib/server/dropi.ts` (API, igual que el plugin oficial de WooCommerce) y Excel de carga masiva `lib/dropi-bulk.ts`.
- **Hoko**: `lib/server/hoko.ts` (API https://hoko.com.co/api/, login con correo y contraseña de la cuenta → token Bearer que se renueva solo con INVALID_TOKEN; pedidos con ID de **stock**, `city_id` buscado por nombre y transportadora de la cotización: la elegida o la más barata), `lib/server/hoko-orders.ts` (envío al confirmar o con el botón, como Dropi; webhook de cambio de guía → número de guía, Enviado/Entregado/Devuelto y novedad) y `components/integrations/HokoConnection.tsx`. El webhook (`/api/hoko/webhook/<org>?k=<clave>`) lleva una clave en la URL porque Hoko no firma sus llamadas.
- **Shopify · carritos abandonados**: `lib/server/shopify-carts.ts`. La tienda crea en Shopify (Notificaciones → Webhooks) los webhooks de pago, de pedido y —para formularios contraentrega como Releasit, que guardan el formulario sin terminar como pedido preliminar con la etiqueta `abandoned_checkout_releasit_cod_form`— de «Creación de pedido preliminar» hacia `/api/shopify/webhook/<org>` y pega la clave de firma en Integraciones. Los carritos con celular se guardan en `settings` (`shopify_carts`); `processCarts` (tareas programadas) envía la plantilla `recuperar_carrito` (marketing) tras la espera elegida, y los botones `cart_confirm:` / `cart_cancel:` crean el pedido en Konnexa (`source: 'shopify_cart'`; sin dirección completa queda en revisión y el chat pasa a una persona).
- **Shopify · pedidos**: `lib/server/shopify-orders.ts` (`importShopifyOrder`). Con «Traer los pedidos de Shopify» activo (ajustes en `settings` → `shopify`: `importOrders`, `onlyCod`, `confirmOrders`, `confirmTemplate`), el webhook «Creación de pedido» (`orders/create`, la misma URL y clave de carritos) crea el pedido en Konnexa (`source: 'shopify'`, número `SH-<número de Shopify>`, `shopifyId` para no repetirlo, sin los pagados en línea si `onlyCod`) y le manda la plantilla de confirmación con `sendOrderConfirmation(order, { template })`: la de confirmar pedidos o la que la tienda eligió en `components/integrations/ShopifyOrders.tsx`. Con otra plantilla, `sendConfirmTemplate` reparte los datos por las palabras de antes de cada `{{n}}` (`guessVars`); el primer botón confirma y el segundo cancela, como en las landings.
- **Guía de conexiones**: `app/integrations/guia/page.tsx` (enlace arriba en Integraciones). Manual en español sencillo de cada conexión: diagrama animado de qué hace, pasos en carrusel con una pantallita animada por paso (`ui`: path, tap, type, copy, code, toggle, choice, status; los valores son de ejemplo, nunca claves reales), «Lo hice» guarda el avance en el navegador (`konnexa-guide-done`), y cómo saber que funciona y problemas comunes. Si cambias el texto o los pasos de una tarjeta de Integraciones, actualiza también su sección en la guía.
- **Envíos masivos** (`/envios`): `components/broadcasts/Broadcasts.tsx`, `lib/broadcast.ts` (lectura de la lista pegada y relleno de variables, compartido con el panel) y `lib/server/broadcasts.ts` (guardado en `settings` → `wa_broadcasts`, últimos 20 envíos de hasta 500 contactos). La tienda elige una plantilla aprobada, sube el CSV de Shopify (pedidos, pedidos preliminares o abandonados: `importCsv` arma una fila por pedido con producto y unidades, total, ciudad y dirección, quita pruebas, repetidos y ya comprados) o pega una lista, revisa/corrige cada cliente en una tabla con su mensaje, y `guessVars` llena cada `{{n}}` según las palabras de la plantilla (nombre, columna o texto fijo) y envía uno por uno o todos los pendientes (de a uno con pausa, se puede pausar; se detiene tras 3 fallos seguidos). Un toque en un botón de plantilla sin pedido detrás (p. ej. «Confirmar pedido» de un envío masivo) va al asistente como un mensaje normal.
- **Rentabilidad** (`/rentabilidad`, solo dueño y administradores): cálculo puro en `lib/profit.ts` (`computeProfit`: utilidad proyectada = confirmados × % de entrega; real = entregados vs devueltos), datos en `lib/server/profit.ts` (settings `profit_config` y `profit_ledger`), pauta de Meta por día con `adDailySpend` (`lib/server/meta-ads.ts`), comprobantes por `app/api/profit/receipt` (nunca se muestra el enlace público). Pedidos tienen estado `returned` (Devuelto).
- **Avisos push** (con Konnexa cerrado): `lib/server/push.ts` (`pushToStore`; llaves VAPID creadas solas y dispositivos por persona en `platform_settings`), `lib/push-client.ts`, `components/layout/PushAlerts.tsx`, evento `push` en `public/sw.js`. Se avisa cuando la IA pasa un chat y cuando un mensaje solo lo puede contestar una persona; va al asesor asignado o, si no hay, a todos.
- **Landings con IA**: el asistente (`components/landings/LandingWizardModal.tsx`) solo ofrece la plantilla Impacto (`template: 'impact'`, contenido en `config.impact`) en 8 estilos, definidos en `lib/landing-styles.ts`: Impacto Premium, Explosivo, Lujo Noir, Clínico Limpio, Neón Futurista, Botánico Nocturno, Pop Amarillo y Violeta Nocturno (`config.impact.style`). Todos se ven con `components/landings/ImpactSections.tsx` dentro de `SalesPageRenderer`; Botánico y Pop (`DROPS_STYLES`) tienen su propio diseño en `components/landings/DropsSections.tsx`, con la mejor oferta en la portada y secciones extra (`spotlightTitle`, `routine` semana a semana y `howTo`, con sus fotos `iroutine` / `ihowto` del asistente), que conserva el formulario de pedido. Violeta Nocturno (`violet`) tiene el suyo en `components/landings/VioletSections.tsx`: menú fijo con botón de compra, portada sobre un fondo (la foto `heroImage` de ese estilo es un fondo abstracto sin producto) con la foto del pack más vendido, precio y % de ahorro, tarjetas numeradas, paquetes, una sección fija de cómo funciona el contraentrega y el envío, preguntas y cierre; no muestra ingredientes (el asistente no hace esas fotos y el editor los oculta). Cada estilo tiene una muestra en `/muestra/[style]` (producto de ejemplo en `lib/landing-demo.ts`) y una miniatura en `public/landing-styles/` (regenérala con capturas de esa ruta si cambias el diseño). Claude escribe con `app/api/landing/generate` (modo `impact` + `impactStyle`, con voz, paleta y fotos por estilo y reglas de publicidad); las fotos salen de `app/api/landing/image` (modos `pack` e `ingredient`). Precios siempre de las ofertas; reseñas solo las del vendedor. Video de ventas (VSL) de vturb arriba de cualquier landing: `config.vsl` (`lib/vsl.ts`, `components/landings/VslBlock.tsx`); del código pegado solo se lee el id del player y el `player.js` de hosts de vturb (nunca se inyecta el HTML), y el resto de la página se oculta hasta el segundo elegido con `displayHiddenElements` de vturb (cuenta el tiempo de video visto, no de la visita; solo si el video no puede cargar —script bloqueado o player viejo— la página se abre a los 25 s). En ese mismo segundo Konnexa muestra su propio botón de compra encima del video (centro por defecto, o arriba/abajo con `vsl.buttonPosition`; abre el formulario de pedido; texto en `vsl.buttonText`) y cuenta en `config.vslStats` `views` / `shown` / `clicks`, una vez por sesión del navegador, por `POST /api/public/view` con `{ vsl }` (`incrementLandingVsl`; `upsertLanding` nunca los baja). Se ven en el editor (grupo del video) y en la tarjeta de Landing pages. Los modos antiguos (Secciones de imagen y Página de marca) siguen en el código para las páginas viejas, pero el asistente ya no los ofrece.
- **Píxeles y conversiones**: Meta (`lib/meta-pixel.ts` en el navegador + API de conversiones `lib/server/meta-capi.ts`) y TikTok (`lib/tiktok-pixel.ts` + API de eventos `lib/server/tiktok-events.ts`, token en Integraciones → TikTok, `tiktokConfig()`). Cada landing guarda `metaPixelId` / `tiktokPixelId`. ViewContent al abrir, InitiateCheckout al abrir el formulario; al enviar el pedido sale `Lead` (o `Purchase` si la tienda eligió contar al enviar) con el mismo `event_id` (`order.id`) en navegador y servidor para que no se cuente doble; la venta (`Purchase`, id `<pedido>-sale`) la manda `reportSale` (`lib/server/conversions.ts`) al confirmar o entregar, con los datos del clic guardados en el pedido (`capiClient` / `tiktokClient`: ip, navegador, `_fbp`/`_fbc` o `_ttp`/`ttclid`). Chats de anuncios de TikTok a WhatsApp: TikTok no avisa el origen (Meta sí, con `referral`), así que la tienda pone en el saludo del anuncio la palabra TikTok; `recordInbound` le pone la etiqueta `tiktok` al chat (`markTiktokChat` en `lib/server/crm-store.ts`, crea la etiqueta si falta; no si el chat vino de un anuncio de Meta) y `attachAdToOrder` cambia `utmSource` del pedido del chat de `whatsapp` a `tiktok`. Mensajes de TikTok (DM) no están: requieren que TikTok apruebe la Business Messaging API.
- **Cobros**: `lib/plans.ts`, `lib/server/billing.ts`, Wompi. Las tiendas del administrador de la plataforma (`PLATFORM_ADMIN_EMAILS`) no pagan.

## Cómo probar

- `npx tsc --noEmit -p .` (tipos) y `npx next build` antes de cada PR.
- **No hay pruebas automáticas en el repositorio todavía.** Hasta ahora se probó con servicios falsos locales (Supabase, WhatsApp/Graph, Claude, Gemini, Resend, Dropi simulados) y Playwright para la interfaz. Pasar esas pruebas al repo con CI es una tarea pendiente.
- Lo que no se puede probar fuera de producción (WhatsApp real, Dropi real, la IA real): pídele al dueño que lo pruebe y te mande captura.
- `next build` / `next dev` pueden modificar `tsconfig.json`: no lo subas en el commit (`git checkout tsconfig.json`).

## Pendientes conocidos

1. **Dropi API**: la cuenta responde "Access denied". Se escribió a Dropi (marcos.amado@dropi.co, cc juan.caicedo@dropi.co) para que habiliten la API. Mientras tanto se usa el Excel "Para Dropi". Falta confirmar si Dropi acepta `SI` en la columna CON RECAUDO.
2. **Notas de voz y archivos en WhatsApp real**: confirmar que el audio llega como nota de voz y que videos y documentos se envían bien desde Mensajes.
3. **Permisos del rol Equipo (`member`)**: todavía puede cambiar el asistente, la configuración general, borrar pedidos y landings, y editar etiquetas. Cerrar esos permisos con `requireManager()` en esas rutas.
4. **Pruebas en el repo + CI** (ver arriba).
5. Fotos y nota de voz del asistente: solo WhatsApp; falta Messenger e Instagram.
6. Opciones que se le ofrecieron al dueño y no se hicieron: dominio propio por tienda (necesita `VERCEL_TOKEN`), "invitar a todas mis tiendas", que un administrador cree tiendas a nombre del dueño, pausar anuncios desde Creativos (necesita permisos de gestión de Meta).
7. Revisión de Meta (Tech Provider): incluir los permisos de comentarios y mensajería.

## Costos (para no sorprender al dueño)

- La llave de Anthropic de la app (en Vercel) paga el asistente de WhatsApp. Si usas la misma cuenta para programar, comparten saldo: recomienda una llave aparte con límite de gasto.
- Preferir el modelo más barato que sirva; avisar antes de cambios que suban el consumo de IA.
