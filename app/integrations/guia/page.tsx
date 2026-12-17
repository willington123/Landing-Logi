'use client';

// Integraciones → Guía: a plain-language, step-by-step manual for every connection (WhatsApp, plantillas,
// Claude, Meta, TikTok, Shopify, Dropi, Hoko, Vapi). Text only: the keys are pasted in each card, never here.

import React, { useState } from 'react';
import Link from 'next/link';
import Sidebar from '@/components/layout/Sidebar';
import Header from '@/components/layout/Header';
import LandingWizardModal from '@/components/landings/LandingWizardModal';
import { ArrowLeft, BookOpen, CheckCircle2, ChevronDown, ExternalLink, Lightbulb, ShieldCheck, TriangleAlert } from 'lucide-react';

interface Step {
  text: React.ReactNode;
  link?: { label: string; href: string };
}

interface Section {
  id: string;
  title: string;
  what: string;
  time: string;
  need: string[];
  steps: Step[];
  /** A second, optional path (e.g. the manual WhatsApp setup). */
  alt?: { title: string; steps: Step[] };
  check: string[];
  problems: [string, string][];
}

const SECTIONS: Section[] = [
  {
    id: 'whatsapp',
    title: 'WhatsApp (API oficial de Meta)',
    what: 'Konnexa envía los mensajes de confirmación, las plantillas y los chats desde tu número de WhatsApp, y recibe las respuestas en Chats.',
    time: '10 minutos con el botón · 30 minutos a mano',
    need: [
      'Un número de teléfono que NO esté abierto en la app de WhatsApp (ni normal ni Business). Si lo está, primero borra esa cuenta en el celular.',
      'Un portafolio de Meta (Business Manager) con tu usuario de Facebook como administrador.',
      'Una tarjeta para pagar las conversaciones (Meta cobra por cada conversación que inicias con plantilla).',
    ],
    steps: [
      { text: <>En Konnexa entra a <b>Integraciones → WhatsApp</b> y toca <b>Conectar con Facebook</b>.</> },
      { text: <>Se abre una ventana de Facebook. Elige tu <b>portafolio</b>, crea o elige tu <b>cuenta de WhatsApp</b> y escribe el <b>número</b>.</> },
      { text: <>Meta te manda un <b>código por SMS o llamada</b> a ese número. Escríbelo en la ventana.</> },
      { text: <>Cierra la ventana. Konnexa queda conectado y el webhook (para recibir mensajes) se configura solo.</> },
      { text: <>Agrega el método de pago en el <b>Administrador de WhatsApp</b> → Configuración de pagos.</>, link: { label: 'Abrir Administrador de WhatsApp', href: 'https://business.facebook.com/wa/manage/home/' } },
      { text: <>¿Tienes otra tienda en el mismo portafolio? En esa tienda usa <b>«Usar un número del mismo portafolio que otra de tus tiendas»</b>: no hay que repetir nada.</> },
    ],
    alt: {
      title: 'Si el botón no aparece o falla: conexión a mano',
      steps: [
        { text: <>Entra a <b>Meta for Developers → Mis apps → Crear app</b>, tipo <b>Empresa</b>, y agrégale el producto <b>WhatsApp</b>.</>, link: { label: 'Meta for Developers', href: 'https://developers.facebook.com/apps' } },
        { text: <>En la app: <b>WhatsApp → Configuración de la API</b>. Ahí agregas tu número y ves dos datos: el <b>Identificador del número de teléfono</b> y el <b>Identificador de la cuenta de WhatsApp Business</b> (WABA ID). Cópialos.</> },
        { text: <>Token permanente: en <b>Configuración del negocio → Usuarios del sistema</b>, crea uno con rol <b>Administrador</b>. Asígnale la app y la cuenta de WhatsApp con control total. Toca <b>Generar token</b>, elige la app, caducidad <b>Nunca</b> y marca <b>whatsapp_business_messaging</b> y <b>whatsapp_business_management</b>. Copia el token (empieza por EAA…).</>, link: { label: 'Configuración del negocio', href: 'https://business.facebook.com/settings/system-users' } },
        { text: <>Clave secreta: en la app, <b>Configuración de la app → Básica → Clave secreta de la app → Mostrar</b>.</> },
        { text: <>En Konnexa → <b>Integraciones → WhatsApp</b>, toca <b>«Prefiero usar mi propia app de Meta (avanzado)»</b> y llena los 4 campos: token, identificador del número, identificador de la cuenta y clave secreta.</> },
        { text: <>Konnexa te muestra una <b>URL</b> y un <b>Token de verificación</b>. En la app de Meta: <b>WhatsApp → Configuración → Webhook → Editar</b>, pega los dos y toca <b>Verificar y guardar</b>.</> },
        { text: <>En esa misma pantalla, en <b>Campos del webhook</b>, suscribe <b>messages</b>.</> },
        { text: <>Arriba en la app cambia el modo a <b>Publicado / En vivo</b>. En modo desarrollo los mensajes de los clientes no llegan.</> },
      ],
    },
    check: [
      'La tarjeta de WhatsApp dice Conectado y muestra tu número y su calidad.',
      'Escríbele a tu número desde otro celular: el mensaje aparece en Chats en segundos.',
      'El estado del webhook dice «Recibiendo» con la hora del último aviso.',
    ],
    problems: [
      ['«El número ya está registrado»', 'Ese número sigue abierto en la app de WhatsApp. Bórralo de la app (Ajustes → Cuenta → Eliminar cuenta) y vuelve a intentar.'],
      ['Envío bien pero no recibo respuestas', 'Falta el webhook o el campo messages, o la app de Meta sigue en modo desarrollo. Revisa los pasos 6 a 8 de la conexión a mano.'],
      ['«Token inválido» días después', 'Usaste el token temporal de 24 horas. Genera uno de usuario del sistema con caducidad Nunca.'],
      ['Las plantillas no salen', 'Falta el método de pago en el Administrador de WhatsApp, o la plantilla aún no está aprobada.'],
    ],
  },
  {
    id: 'plantillas',
    title: 'Plantillas de WhatsApp',
    what: 'Son los mensajes aprobados por Meta. Son la única forma de escribirle a un cliente que no te ha escrito en las últimas 24 horas (por ejemplo, para confirmar un pedido).',
    time: '5 minutos + la revisión de Meta (de minutos a 24 horas)',
    need: ['WhatsApp conectado.'],
    steps: [
      { text: <>Entra a <b>Plantillas</b> en el menú.</> },
      { text: <>Lo más fácil: en <b>Listas para usar</b> elige <b>Confirmación de pedidos (recomendada)</b>. Ya trae los botones Confirmar pedido y Cancelar, y va directo a revisión de Meta.</> },
      { text: <>Para una propia toca <b>Nueva plantilla</b>. Puedes partir de un ejemplo.</> },
      { text: <>Elige el tipo: <b>Utilidad</b> (pedidos, envíos, recordatorios) o <b>Marketing</b> (ofertas, descuentos). Utilidad es más barata, pero no puede tener palabras de promoción.</> },
      { text: <>Escribe el mensaje. Para poner el nombre del cliente, el producto, etc., toca los botones de <b>datos</b>: se insertan como {'{{1}}'}, {'{{2}}'}… y Konnexa los llena solo al enviar.</> },
      { text: <>Escribe un <b>ejemplo</b> para cada dato (Meta lo pide para revisar). Agrega hasta 3 botones si quieres.</> },
      { text: <>Mira la vista previa y los avisos en amarillo (por ejemplo, «no empieces ni termines con un dato»). Toca <b>Enviar a revisión</b>.</> },
    ],
    check: ['En Plantillas aparece con estado Aprobada.', 'En un chat cerrado, «Elegir plantilla» la muestra en la lista.'],
    problems: [
      ['Rechazada', 'Casi siempre: palabras de oferta en una de Utilidad, o datos pegados sin texto entre ellos. Corrige y crea otra con otro nombre.'],
      ['Cambió sola a Marketing', 'Meta la re-clasificó por su contenido. Funciona igual, solo cuesta más.'],
    ],
  },
  {
    id: 'claude',
    title: 'Claude (la IA que responde los chats)',
    what: 'Es el asistente que contesta en WhatsApp, toma pedidos y ayuda a crear landings y plantillas.',
    time: '5 minutos',
    need: ['Una cuenta en la consola de Anthropic con saldo (se paga por uso).'],
    steps: [
      { text: <>Entra a la consola de Anthropic y crea tu cuenta.</>, link: { label: 'console.anthropic.com', href: 'https://console.anthropic.com/settings/keys' } },
      { text: <>Ve a <b>Billing</b> y carga saldo (con 5 a 10 dólares puedes empezar).</> },
      { text: <>Ve a <b>API Keys → Create Key</b>, ponle un nombre (por ejemplo «Konnexa») y copia la clave. Empieza por <b>sk-ant-</b> y solo se muestra una vez.</> },
      { text: <>En Konnexa → <b>Integraciones → IA (Claude)</b>, pégala y toca <b>Conectar</b>.</> },
      { text: <>Luego en <b>Automatizaciones</b> llena la información de tu negocio para que el asistente responda bien.</> },
    ],
    check: ['La tarjeta dice Conectado.', 'Escribe a tu WhatsApp como cliente: el asistente responde.'],
    problems: [['«Saldo insuficiente» o deja de responder', 'Se acabó el saldo en la consola de Anthropic. Recarga o activa la recarga automática.']],
  },
  {
    id: 'meta',
    title: 'Meta: píxel, API de conversiones y anuncios',
    what: 'Le dice a Meta quién compró, para que tus anuncios busquen más compradores. Y trae el gasto de cada anuncio para ver cuáles venden.',
    time: '15 minutos',
    need: ['Un píxel (conjunto de datos) en el Administrador de eventos.', 'Acceso a tus cuentas publicitarias.'],
    steps: [
      { text: <><b>1. Píxel.</b> En el Administrador de eventos copia el <b>ID del píxel</b> (solo números).</>, link: { label: 'Administrador de eventos', href: 'https://business.facebook.com/events_manager2' } },
      { text: <>Pégalo en Konnexa → <b>Configuración → Píxel de Meta</b> (sirve para todas tus landings) o dentro de una landing si esa usa otro píxel.</> },
      { text: <><b>2. API de conversiones.</b> En el Administrador de eventos → tu píxel → <b>Configuración</b> → sección API de conversiones → <b>Generar token de acceso</b>. Cópialo.</> },
      { text: <>En Konnexa → <b>Integraciones → Meta</b>, pégalo en la tarjeta de la API de conversiones y toca <b>Conectar</b>. Desde ahí Konnexa avisa a Meta cada Lead (pedido en la landing) y cada Compra (pedido confirmado).</> },
      { text: <><b>3. Anuncios.</b> En la tarjeta <b>Meta Ads</b> toca <b>Conectar con Facebook</b> y elige las cuentas publicitarias de esta tienda. Es solo lectura: no cambia tus campañas.</> },
    ],
    check: [
      'En el Administrador de eventos → Probar eventos, haz un pedido de prueba en tu landing: ves PageView y Lead del navegador y del servidor.',
      'En la tarjeta Conversiones aparece el registro de los últimos envíos.',
      'En Creativos ves el gasto de tus anuncios.',
    ],
    problems: [
      ['Eventos duplicados', 'Es normal ver navegador y servidor: Meta los une solo porque llevan el mismo código de evento.'],
      ['«Token inválido»', 'El token es de otro píxel. Genéralo dentro del mismo píxel que pusiste en la landing.'],
    ],
  },
  {
    id: 'tiktok',
    title: 'TikTok: píxel y Events API',
    what: 'Igual que Meta, pero para tus anuncios de TikTok: le avisa de los pedidos para que optimice.',
    time: '10 minutos',
    need: ['Una cuenta de TikTok Ads Manager.'],
    steps: [
      { text: <>En TikTok Ads Manager → <b>Herramientas → Eventos → Eventos web → Configurar</b>. Crea un píxel con conexión <b>manual</b>.</>, link: { label: 'TikTok Events Manager', href: 'https://ads.tiktok.com/i18n/events_manager' } },
      { text: <>Copia el <b>ID del píxel</b> (letras y números, por ejemplo C4A1B2…). En Konnexa abre tu landing → pestaña <b>SEO</b> → <b>Píxel de TikTok</b> y pégalo.</> },
      { text: <>En TikTok, dentro del píxel → <b>Configuración</b> → <b>Events API → Generar token de acceso</b>. Cópialo.</> },
      { text: <>En Konnexa → <b>Integraciones → TikTok</b>, pégalo y toca <b>Conectar</b>.</> },
    ],
    check: ['En TikTok → tu píxel → Probar eventos, haz un pedido de prueba: ves ViewContent y Lead.'],
    problems: [
      ['No aparecen eventos', 'Revisa que el ID del píxel esté en la landing que estás probando y que la landing esté publicada.'],
      ['Campañas de mensajes a WhatsApp', 'Usa el objetivo Generación de clientes potenciales → Apps de mensajería → WhatsApp. Konnexa marca esos chats con la etiqueta TikTok cuando el cliente lo menciona.'],
    ],
  },
  {
    id: 'shopify',
    title: 'Shopify: pedidos y carritos abandonados',
    what: 'Trae a Konnexa los pedidos de tu tienda Shopify y les envía la confirmación por WhatsApp con la plantilla que elijas. También recupera carritos abandonados.',
    time: '10 minutos',
    need: ['Acceso de administrador a tu Shopify.', 'WhatsApp conectado y una plantilla aprobada.'],
    steps: [
      { text: <>En Konnexa → <b>Integraciones → Shopify</b>, copia la <b>URL del webhook</b> (la tarjeta tiene un botón para copiarla).</> },
      { text: <>En Shopify → <b>Configuración → Notificaciones → Webhooks → Crear webhook</b>. Evento <b>Creación de pedido</b>, formato <b>JSON</b>, la versión más reciente y pega la URL. Guarda.</> },
      { text: <>Para carritos abandonados crea otros dos con la misma URL: <b>Creación de pago</b> y <b>Actualización de pago</b>. Si usas un formulario contraentrega como Releasit, agrega también <b>Creación de pedido preliminar</b> y <b>Actualización de pedido preliminar</b>.</> },
      { text: <>Debajo de la lista de webhooks Shopify dice <b>«Tus webhooks se firmarán con…»</b>. Copia esa clave y pégala en la tarjeta <b>Shopify · carritos abandonados</b>.</> },
      { text: <>En la tarjeta <b>Shopify · pedidos</b> activa <b>Traer los pedidos de Shopify a Konnexa</b>. Deja <b>Solo pedidos contraentrega</b> activo si no quieres los pedidos ya pagados.</> },
      { text: <>Elige la <b>plantilla de confirmación</b>. El botón que dice «Confirmar» confirma el pedido y el de «Cancelar» lo cancela.</> },
    ],
    check: ['Haz un pedido de prueba en Shopify con tu número: aparece en Pedidos como SH-número y te llega el WhatsApp.'],
    problems: [
      ['No llega nada', 'La clave de firma no está pegada o es de otra tienda. Cópiala de nuevo de Shopify.'],
      ['Llegó el pedido pero no el WhatsApp', 'El pedido no tenía un teléfono válido o la plantilla no está aprobada.'],
    ],
  },
  {
    id: 'dropi',
    title: 'Dropi',
    what: 'Pasa tus pedidos confirmados a Dropi para el despacho, y trae la guía y su estado.',
    time: '5 minutos',
    need: ['Una cuenta de Dropi.'],
    steps: [
      { text: <>En Dropi → menú <b>Mis Integraciones</b> → crea una tienda. En <b>Nombre de tienda</b> escribe exactamente el dominio que te muestra Konnexa.</> },
      { text: <>Abre esa tienda en la lista y copia el <b>token de integración</b> completo.</> },
      { text: <>En Konnexa → <b>Integraciones → Envíos → Dropi</b>, escribe el dominio, pega el token y toca <b>Conectar</b>.</> },
      { text: <>Une cada producto de Konnexa con su producto en Dropi (buscador de la tarjeta), con su variante si tiene tallas o colores.</> },
    ],
    check: ['Confirma un pedido de prueba: aparece en Dropi y luego vuelve con número de guía.'],
    problems: [['«Producto no vinculado»', 'Falta unir ese producto con el de Dropi en la tarjeta.']],
  },
  {
    id: 'hoko',
    title: 'Hoko',
    what: 'Pasa tus pedidos confirmados a Hoko con pago contraentrega, y trae la guía y su estado.',
    time: '5 minutos',
    need: ['El correo y la contraseña de tu cuenta de Hoko.'],
    steps: [
      { text: <>En Konnexa → <b>Integraciones → Envíos → Hoko</b>, escribe tu correo y contraseña de Hoko. Se guardan cifrados.</> },
      { text: <>Une cada producto con su stock en Hoko (buscador de la tarjeta).</> },
      { text: <>Copia la <b>dirección del webhook</b> que muestra la tarjeta. En Hoko → <b>Tienda</b> → abajo, <b>WebHooks → Crear webhook</b> (cambio de estado de la guía) y pégala.</> },
    ],
    check: ['Los pedidos enviados reciben su número de guía y cambian de estado solos.'],
    problems: [['No cambian de estado', 'Falta el webhook en Hoko, o se pegó incompleto (debe terminar con ?k=…).']],
  },
  {
    id: 'vapi',
    title: 'Llamadas con IA (Vapi)',
    what: 'Una voz con IA llama a los clientes para confirmar pedidos.',
    time: '15 minutos',
    need: ['Una cuenta en vapi.ai con saldo y un número de teléfono comprado o importado allí.'],
    steps: [
      { text: <>En Vapi → <b>API Keys</b>, copia la <b>Private API Key</b>.</>, link: { label: 'vapi.ai', href: 'https://dashboard.vapi.ai' } },
      { text: <>En Vapi → <b>Phone Numbers</b>, abre tu número y copia su <b>ID</b>.</> },
      { text: <>En Konnexa → <b>Integraciones → Llamadas IA</b>, pega los dos y toca <b>Conectar</b>.</> },
    ],
    check: ['Desde un pedido, lanza una llamada de prueba a tu propio número.'],
    problems: [['No llama', 'Falta saldo en Vapi o el número no permite llamar a tu país.']],
  },
];

function Steps({ steps }: { steps: Step[] }) {
  return (
    <ol className="space-y-2">
      {steps.map((s, i) => (
        <li key={i} className="flex gap-3">
          <span className="shrink-0 w-6 h-6 rounded-full bg-brand-navy text-white text-[12px] font-bold flex items-center justify-center">{i + 1}</span>
          <div className="text-[13.5px] text-slate-700 leading-relaxed pt-0.5">
            {s.text}
            {s.link && (
              <a href={s.link.href} target="_blank" rel="noopener noreferrer" className="ml-1.5 inline-flex items-center gap-1 text-[12.5px] font-semibold text-brand-navy hover:underline">
                {s.link.label} <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

function GuideSection({ s, open, onToggle }: { s: Section; open: boolean; onToggle: () => void }) {
  return (
    <section id={s.id} className="scroll-mt-20 bg-white rounded-2xl border border-slate-200 shadow-sm">
      <button type="button" onClick={onToggle} aria-expanded={open} className="w-full flex items-start justify-between gap-3 p-5 text-left">
        <div>
          <h2 className="text-[16px] font-semibold text-slate-900">{s.title}</h2>
          <p className="text-[13px] text-slate-500 mt-1">{s.what}</p>
          <p className="text-[12px] text-slate-400 mt-1">Tiempo: {s.time}</p>
        </div>
        <ChevronDown className={`w-5 h-5 shrink-0 text-slate-400 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="px-5 pb-5 space-y-5">
          <div className="rounded-xl bg-slate-50 p-4">
            <p className="text-[12px] font-bold uppercase tracking-wide text-slate-500 mb-2">Antes de empezar necesitas</p>
            <ul className="list-disc pl-5 space-y-1 text-[13px] text-slate-700">
              {s.need.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </div>
          <div>
            <p className="text-[12px] font-bold uppercase tracking-wide text-slate-500 mb-3">Paso a paso</p>
            <Steps steps={s.steps} />
          </div>
          {s.alt && (
            <details className="rounded-xl border border-slate-200 p-4">
              <summary className="cursor-pointer text-[13.5px] font-semibold text-slate-800">{s.alt.title}</summary>
              <div className="mt-3">
                <Steps steps={s.alt.steps} />
              </div>
            </details>
          )}
          <div className="rounded-xl bg-emerald-50 p-4">
            <p className="flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wide text-emerald-700 mb-2">
              <CheckCircle2 className="w-4 h-4" /> Cómo saber que funciona
            </p>
            <ul className="list-disc pl-5 space-y-1 text-[13px] text-emerald-900">
              {s.check.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </div>
          <div className="rounded-xl bg-amber-50 p-4">
            <p className="flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wide text-amber-700 mb-2">
              <TriangleAlert className="w-4 h-4" /> Problemas comunes
            </p>
            <dl className="space-y-2 text-[13px]">
              {s.problems.map(([q, a]) => (
                <div key={q}>
                  <dt className="font-semibold text-amber-900">{q}</dt>
                  <dd className="text-amber-900/80">{a}</dd>
                </div>
              ))}
            </dl>
          </div>
          <Link href="/integrations" className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-brand-navy hover:underline">
            Ir a Integraciones para conectar
          </Link>
        </div>
      )}
    </section>
  );
}

export default function IntegrationsGuidePage() {
  const [isWizardOpen, setIsWizardOpen] = useState(false);
  const [open, setOpen] = useState<string>('whatsapp');
  const go = (id: string) => {
    setOpen(id);
    requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  return (
    <div className="flex min-h-screen bg-slate-50">
      <Sidebar onOpenWizard={() => setIsWizardOpen(true)} />
      <div className="flex-1 flex flex-col min-w-0">
        <Header onOpenWizard={() => setIsWizardOpen(true)} title="Guía de conexiones" />
        <main className="px-4 sm:px-6 lg:px-8 py-6 lg:py-8 space-y-5 max-w-[900px] mx-auto w-full">
          <Link href="/integrations" className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-slate-600 hover:text-slate-900">
            <ArrowLeft className="w-4 h-4" /> Volver a Integraciones
          </Link>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
            <h1 className="flex items-center gap-2 text-[18px] font-bold text-slate-900">
              <BookOpen className="w-5 h-5 text-brand-navy" /> Cómo conectar todo, paso a paso
            </h1>
            <p className="text-[13.5px] text-slate-600">Toca una conexión para ver qué necesitas, los pasos, cómo saber que quedó bien y qué hacer si algo falla.</p>
            <div className="rounded-xl bg-sky-50 p-3 text-[13px] text-sky-900 flex gap-2">
              <Lightbulb className="w-4 h-4 shrink-0 mt-0.5" />
              <p>
                <b>Orden recomendado:</b> 1) WhatsApp → 2) Plantillas → 3) Claude → 4) Meta o TikTok → 5) Shopify, Dropi o Hoko si los usas → 6) Llamadas IA (opcional).
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 text-[13px] text-slate-700 flex gap-2">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              <p>Las claves y tokens se pegan solo en las tarjetas de Integraciones, donde se guardan cifradas. No las envíes por chat ni por correo a nadie.</p>
            </div>
            <nav className="flex flex-wrap gap-1.5 pt-1">
              {SECTIONS.map((s, i) => (
                <button key={s.id} type="button" onClick={() => go(s.id)} className={`rounded-full border px-3 py-1 text-[12.5px] font-medium transition ${open === s.id ? 'border-brand-navy bg-brand-navy text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'}`}>
                  {i + 1}. {s.title.split(' (')[0].split(':')[0]}
                </button>
              ))}
            </nav>
          </div>

          {SECTIONS.map((s) => (
            <GuideSection key={s.id} s={s} open={open === s.id} onToggle={() => setOpen((o) => (o === s.id ? '' : s.id))} />
          ))}
        </main>
      </div>
      <LandingWizardModal isOpen={isWizardOpen} onClose={() => setIsWizardOpen(false)} />
    </div>
  );
}
