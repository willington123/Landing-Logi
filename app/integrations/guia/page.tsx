'use client';

// Integraciones → Guía: a plain-language, animated walkthrough for every connection (WhatsApp, plantillas,
// Claude, Meta, TikTok, Shopify, Dropi, Hoko, Pregona, LogiGho, Vapi, the team's own phones, Claude MCP). Each connection has a flow diagram of what it does and
// a step-by-step carousel; every step shows a small mock screen that plays where to tap, what to copy or
// what to type. Text only: the keys are pasted in each Integraciones card, never here. Progress ("lo hice")
// stays in this browser.

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import Sidebar from '@/components/layout/Sidebar';
import Header from '@/components/layout/Header';
import LandingWizardModal from '@/components/landings/LandingWizardModal';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  ExternalLink,
  Globe,
  LayoutList,
  Lightbulb,
  Loader2,
  type LucideIcon,
  Megaphone,
  MessageCircle,
  MousePointer2,
  Package,
  PhoneCall,
  Play,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Store,
  TriangleAlert,
  Truck,
  Zap,
} from 'lucide-react';

// ---------- data ----------

type AppId = 'konnexa' | 'meta' | 'whatsapp' | 'tiktok' | 'shopify' | 'anthropic' | 'dropi' | 'hoko' | 'pregona' | 'logigho' | 'vapi' | 'phone' | 'claude';

const APPS: Record<AppId, { name: string; bar: string }> = {
  konnexa: { name: 'Konnexa', bar: 'bg-brand-navy' },
  meta: { name: 'Meta', bar: 'bg-[#0866FF]' },
  whatsapp: { name: 'Administrador de WhatsApp', bar: 'bg-[#1DA851]' },
  tiktok: { name: 'TikTok Ads Manager', bar: 'bg-slate-900' },
  shopify: { name: 'Shopify', bar: 'bg-[#008060]' },
  anthropic: { name: 'Consola de Anthropic', bar: 'bg-[#C96442]' },
  dropi: { name: 'Dropi', bar: 'bg-orange-500' },
  hoko: { name: 'Hoko', bar: 'bg-violet-600' },
  pregona: { name: 'Pregona', bar: 'bg-indigo-600' },
  logigho: { name: 'LogiGho', bar: 'bg-orange-600' },
  vapi: { name: 'Vapi', bar: 'bg-teal-600' },
  phone: { name: 'Tu celular', bar: 'bg-slate-700' },
  claude: { name: 'Claude', bar: 'bg-[#C96442]' },
};

type Visual =
  | { kind: 'path'; app: AppId; items: string[] }
  | { kind: 'tap'; app: AppId; label: string; fb?: boolean }
  | { kind: 'type'; app: AppId; fields: { label: string; value: string; secret?: boolean }[]; button?: string }
  | { kind: 'copy'; app: AppId; rows: { label: string; value: string }[] }
  | { kind: 'code'; app: AppId }
  | { kind: 'toggle'; app: AppId; items: string[] }
  | { kind: 'choice'; app: AppId; options: string[]; pick: number }
  | { kind: 'status'; app: AppId; text: string };

interface Step {
  text: React.ReactNode;
  link?: { label: string; href: string };
  ui?: Visual;
}

interface Section {
  id: string;
  title: string;
  short: string;
  what: string;
  time: string;
  flow: { icon: LucideIcon; label: string }[];
  need: string[];
  steps: Step[];
  /** A second, optional path (e.g. the manual WhatsApp setup). */
  alt?: { title: string; steps: Step[] };
  check: string[];
  problems: [string, string][];
  /** Where the button at the end goes. */
  go: { label: string; href: string };
  /** Raise it when steps are inserted or reordered: the saved «Lo hice» marks go by position. */
  rev?: number;
}

const card = (tab: string, name: string) => ({ label: `Ir a Integraciones → ${name}`, href: `/integrations?tab=${tab}` });

const SECTIONS: Section[] = [
  {
    id: 'whatsapp',
    go: card('whatsapp', 'WhatsApp'),
    rev: 2,
    title: 'WhatsApp (API oficial de Meta)',
    short: 'WhatsApp',
    what: 'Konnexa envía los mensajes de confirmación, las plantillas y los chats desde tu número de WhatsApp, y recibe las respuestas en Mensajes.',
    time: '10 minutos con el botón · 30 minutos a mano',
    flow: [
      { icon: Smartphone, label: 'Tu cliente' },
      { icon: MessageCircle, label: 'WhatsApp' },
      { icon: Zap, label: 'Konnexa' },
    ],
    need: [
      'El número del negocio en WhatsApp Business, con el celular a la mano (lo sigues usando ahí). O un número que no esté abierto en ningún WhatsApp, solo para Konnexa.',
      'Un portafolio de Meta (Business Manager) con tu usuario de Facebook como administrador.',
      'Una tarjeta para pagar las conversaciones (Meta cobra por cada conversación que inicias con plantilla).',
    ],
    steps: [
      { text: <>En Konnexa entra a <b>Integraciones → WhatsApp</b> y elige qué número vas a conectar.</>, ui: { kind: 'choice', app: 'konnexa', options: ['El número que ya uso en WhatsApp Business', 'Un número solo para Konnexa'], pick: 0 } },
      { text: <>Toca <b>Conectar con Facebook</b>.</>, ui: { kind: 'tap', app: 'konnexa', label: 'Conectar con Facebook', fb: true } },
      { text: <>Se abre una ventana de Facebook. Elige tu <b>portafolio</b>, crea o elige tu <b>cuenta de WhatsApp</b> y escribe el <b>número</b>.</>, ui: { kind: 'path', app: 'meta', items: ['Portafolio', 'Cuenta de WhatsApp', 'Número', 'Continuar'] } },
      { text: <><b>Si ya lo usas en WhatsApp Business:</b> sigue lo que dice la ventana y escanea el <b>QR</b> con esa app; acepta compartir los chats si los quieres en Konnexa. <b>Si es un número solo para Konnexa:</b> Meta te manda un <b>código por SMS o llamada</b>; escríbelo en la ventana.</>, ui: { kind: 'code', app: 'phone' } },
      { text: <>Cierra la ventana. Konnexa queda conectado y el webhook (para recibir mensajes) se configura solo.</>, ui: { kind: 'status', app: 'konnexa', text: 'WhatsApp conectado' } },
      { text: <>Sigue <b>«Deja listo tu WhatsApp»</b>, que aparece debajo del número: te dice qué falta y se va marcando solo. Lo más importante es el método de pago, en el <b>Administrador de WhatsApp</b> → Configuración de pagos.</>, link: { label: 'Abrir Administrador de WhatsApp', href: 'https://business.facebook.com/wa/manage/home/' }, ui: { kind: 'path', app: 'whatsapp', items: ['Configuración de pagos', 'Agregar método de pago', 'Tarjeta'] } },
      { text: <>¿Tienes otra tienda en el mismo portafolio? En esa tienda usa <b>«Usar un número del mismo portafolio que otra de tus tiendas»</b>: no hay que repetir nada.</>, ui: { kind: 'tap', app: 'konnexa', label: 'Usar un número del mismo portafolio' } },
      { text: <>En la misma tarjeta, en <b>Cómo se confirman los pedidos</b>, elige: el cliente te escribe desde la landing (gratis), o Konnexa le envía la plantilla con botones a cada pedido (cada plantilla tiene un costo pequeño).</>, ui: { kind: 'choice', app: 'konnexa', options: ['El cliente me escribe (gratis)', 'Enviar la plantilla con botones'], pick: 0 } },
      { text: <>Más abajo, escribe tu celular y toca <b>1. Probar conexión</b>. Debe llegarte un mensaje «Hello World».</>, ui: { kind: 'tap', app: 'konnexa', label: '1. Probar conexión' } },
    ],
    alt: {
      title: 'Si el botón no aparece o falla: conexión a mano',
      steps: [
        { text: <>Entra a <b>Meta for Developers → Mis apps → Crear app</b>, tipo <b>Negocio</b>, y agrégale el producto <b>WhatsApp</b>.</>, link: { label: 'Meta for Developers', href: 'https://developers.facebook.com/apps' }, ui: { kind: 'path', app: 'meta', items: ['Mis apps', 'Crear app', 'Negocio', 'Agregar WhatsApp'] } },
        { text: <>En la app: <b>WhatsApp → Configuración de la API</b>. Ahí agregas tu número y ves dos datos: el <b>Identificador del número de teléfono</b> y el <b>Identificador de la cuenta de WhatsApp Business</b> (WABA ID). Cópialos.</>, ui: { kind: 'copy', app: 'meta', rows: [{ label: 'Identificador del número de teléfono', value: '1098765432…' }, { label: 'Identificador de la cuenta (WABA ID)', value: '2034567890…' }] } },
        { text: <>Token permanente: en <b>Configuración del negocio → Usuarios del sistema</b>, crea uno con rol <b>Administrador</b>. Asígnale la app y la cuenta de WhatsApp con control total. Toca <b>Generar token</b>, elige la app, caducidad <b>Nunca</b> y marca <b>whatsapp_business_messaging</b> y <b>whatsapp_business_management</b>. Copia el token (empieza por EAA…).</>, link: { label: 'Configuración del negocio', href: 'https://business.facebook.com/settings/system-users' }, ui: { kind: 'path', app: 'meta', items: ['Usuarios del sistema', 'Agregar · Administrador', 'Asignar activos', 'Generar token', 'Caducidad: Nunca'] } },
        { text: <>Clave secreta: en la app, <b>Configuración de la app → Básica → Clave secreta de la app → Mostrar</b>.</>, ui: { kind: 'path', app: 'meta', items: ['Configuración de la app', 'Básica', 'Clave secreta', 'Mostrar'] } },
        { text: <>En Konnexa → <b>Integraciones → WhatsApp</b>, toca <b>«Prefiero usar mi propia app de Meta (avanzado)»</b> y llena los 4 campos: token, identificador del número, identificador de la cuenta y clave secreta.</>, ui: { kind: 'type', app: 'konnexa', fields: [{ label: 'Token permanente', value: 'EAAGxxxxxxxx', secret: true }, { label: 'Identificador del número', value: '1098765432' }, { label: 'Identificador de la cuenta', value: '2034567890' }, { label: 'Clave secreta de la app', value: 'xxxxxxxx', secret: true }], button: 'Verificar y conectar' } },
        { text: <>Konnexa te muestra una <b>URL</b> y un <b>Token de verificación</b>. En la app de Meta: <b>WhatsApp → Configuración → Webhook → Editar</b>, pega los dos y toca <b>Verificar y guardar</b>.</>, ui: { kind: 'type', app: 'meta', fields: [{ label: 'URL de devolución de llamada', value: 'https://…/api/whatsapp/webhook' }, { label: 'Token de verificación', value: 'xxxxxxxx', secret: true }], button: 'Verificar y guardar' } },
        { text: <>En esa misma pantalla, en <b>Campos del webhook</b>, suscribe <b>messages</b>.</>, ui: { kind: 'toggle', app: 'meta', items: ['messages'] } },
        { text: <>Arriba en la app cambia el modo a <b>Publicado / En vivo</b>. En modo desarrollo los mensajes de los clientes no llegan.</>, ui: { kind: 'toggle', app: 'meta', items: ['Modo de la app: Publicado'] } },
      ],
    },
    check: [
      'La tarjeta de WhatsApp muestra «Conectado» con tu número, y más abajo su calidad.',
      'Escríbele a tu número desde otro celular: el mensaje aparece en Mensajes en segundos.',
      'En «Avisos de Meta (webhook)» dice «El webhook funciona», con la hora del último aviso.',
    ],
    problems: [
      ['«El número ya está registrado»', 'Ese número está abierto en un celular. Si es WhatsApp Business, elige «El número que ya uso en WhatsApp Business» y escanea el QR: no tienes que borrar nada. Si es WhatsApp normal, pásalo primero a WhatsApp Business.'],
      ['Envío bien pero no recibo respuestas', 'Falta el webhook o el campo messages, o la app de Meta sigue en modo desarrollo. Revisa los pasos 6 a 8 de la conexión a mano.'],
      ['«Token inválido» días después', 'Usaste el token temporal de 24 horas. Genera uno de usuario del sistema con caducidad Nunca.'],
      ['Las plantillas no salen', 'Falta el método de pago en el Administrador de WhatsApp, o la plantilla aún no está aprobada.'],
    ],
  },
  {
    id: 'plantillas',
    go: { label: 'Ir a Plantillas', href: '/plantillas' },
    rev: 2,
    title: 'Plantillas de WhatsApp',
    short: 'Plantillas',
    what: 'Son los mensajes aprobados por Meta. Son la única forma de escribirle a un cliente que no te ha escrito en las últimas 24 horas (por ejemplo, para confirmar un pedido).',
    time: '5 minutos + la revisión de Meta (de minutos a 24 horas)',
    flow: [
      { icon: Zap, label: 'Creas en Konnexa' },
      { icon: ShieldCheck, label: 'Meta la aprueba' },
      { icon: Smartphone, label: 'Llega al cliente' },
    ],
    need: ['WhatsApp conectado.'],
    steps: [
      { text: <>Entra a <b>Plantillas</b> en el menú.</>, ui: { kind: 'path', app: 'konnexa', items: ['Menú', 'Plantillas'] } },
      { text: <>Toca <b>Nueva plantilla</b>.</>, ui: { kind: 'tap', app: 'konnexa', label: 'Nueva plantilla' } },
      { text: <>Lo más fácil: en <b>Listas para usar</b>, busca <b>Confirmación de pedidos (recomendada)</b> y toca <b>Crearla</b>. Va directo a revisión de Meta. Ahí también están Aviso de guía, Recuperar carrito y otras; las que ya creaste no salen.</>, ui: { kind: 'tap', app: 'konnexa', label: 'Crearla' } },
      { text: <>¿Quieres una propia? Más abajo está <b>Crear tu propia plantilla</b>. Puedes empezar con un ejemplo y cambiarlo.</>, ui: { kind: 'path', app: 'konnexa', items: ['Nueva plantilla', 'Crear tu propia plantilla', 'Elegir un ejemplo'] } },
      { text: <>Elige el tipo: <b>Utilidad</b> (pedidos, envíos, recordatorios) o <b>Marketing</b> (ofertas, descuentos). Utilidad es más barata, pero no puede tener palabras de promoción.</>, ui: { kind: 'choice', app: 'konnexa', options: ['Utilidad', 'Marketing'], pick: 0 } },
      { text: <>Escribe el mensaje. Para poner el nombre del cliente, el producto, etc., toca los botones de <b>datos</b>: se insertan como {'{{1}}'}, {'{{2}}'}… y Konnexa los llena solo al enviar.</>, ui: { kind: 'type', app: 'konnexa', fields: [{ label: 'Mensaje', value: 'Hola {{1}}, recibimos tu pedido de {{2}}.' }] } },
      { text: <>Escribe un <b>ejemplo</b> para cada dato (Meta lo pide para revisar). Agrega hasta 3 botones si quieres.</>, ui: { kind: 'type', app: 'konnexa', fields: [{ label: 'Ejemplo de {{1}}', value: 'Laura' }, { label: 'Ejemplo de {{2}}', value: 'Crema facial' }], button: 'Agregar botón' } },
      { text: <>Mira la vista previa y los avisos en amarillo (por ejemplo, «no empieces ni termines con un dato»). Toca <b>Enviar a revisión de Meta</b>.</>, ui: { kind: 'tap', app: 'konnexa', label: 'Enviar a revisión de Meta' } },
    ],
    check: ['En Plantillas aparece con estado Aprobada.', 'En un chat cerrado, «Elegir plantilla» la muestra en la lista.'],
    problems: [
      ['Rechazada', 'Casi siempre: palabras de oferta en una de Utilidad, o datos pegados sin texto entre ellos. Corrige y crea otra con otro nombre.'],
      ['Cambió sola a Marketing', 'Meta la re-clasificó por su contenido. Funciona igual, solo cuesta más.'],
    ],
  },
  {
    id: 'claude',
    go: card('ia', 'IA (Claude)'),
    title: 'Claude (la IA que responde los chats)',
    short: 'Claude',
    what: 'Es el asistente que contesta en WhatsApp, toma pedidos y ayuda a crear landings y plantillas.',
    time: '5 minutos',
    flow: [
      { icon: Smartphone, label: 'Cliente pregunta' },
      { icon: Sparkles, label: 'Claude piensa' },
      { icon: MessageCircle, label: 'Responde solo' },
    ],
    need: ['Si la tarjeta ya dice «Incluida en tu plan», no tienes que conectar nada: pasa directo al último paso.', 'Si no, una cuenta en la consola de Anthropic con saldo (se paga por uso).'],
    steps: [
      { text: <>Entra a la consola de Anthropic y crea tu cuenta.</>, link: { label: 'console.anthropic.com', href: 'https://console.anthropic.com/settings/keys' }, ui: { kind: 'path', app: 'anthropic', items: ['console.anthropic.com', 'Crear cuenta', 'Verificar correo'] } },
      { text: <>Ve a <b>Billing</b> y carga saldo (con 5 a 10 dólares puedes empezar).</>, ui: { kind: 'path', app: 'anthropic', items: ['Billing', 'Add credits', '$10'] } },
      { text: <>Ve a <b>API Keys → Create Key</b>, ponle un nombre (por ejemplo «Konnexa») y copia la clave. Empieza por <b>sk-ant-</b> y solo se muestra una vez.</>, ui: { kind: 'copy', app: 'anthropic', rows: [{ label: 'API Key · Konnexa', value: 'sk-ant-••••••••••••' }] } },
      { text: <>En Konnexa → <b>Integraciones → IA (Claude)</b>, pégala y toca <b>Conectar</b>.</>, ui: { kind: 'type', app: 'konnexa', fields: [{ label: 'Claude (Anthropic)', value: 'sk-ant-xxxxxxxxxx', secret: true }], button: 'Conectar' } },
      { text: <>Luego, en <b>Automatizaciones → Asistente de WhatsApp con IA</b>, enciéndelo, llena la <b>Información del negocio</b> y guarda.</>, ui: { kind: 'path', app: 'konnexa', items: ['Automatizaciones', 'Asistente de WhatsApp con IA', 'Información del negocio', 'Guardar'] } },
    ],
    check: ['La tarjeta dice Conectado.', 'En Automatizaciones → «Probar el asistente», escribe como cliente: te responde sin enviar nada por WhatsApp.', 'Escribe a tu WhatsApp desde otro celular: el asistente responde.'],
    problems: [['«Saldo insuficiente» o deja de responder', 'Se acabó el saldo en la consola de Anthropic. Recarga o activa la recarga automática.'], ['Se acabaron las respuestas del plan', 'La tarjeta muestra cuántas quedan este mes. Para seguir, toca «Usar otra clave» y pega una propia.']],
  },
  {
    id: 'meta',
    go: { label: 'Ir a Píxeles', href: '/pixeles' },
    title: 'Meta: píxel, API de conversiones y anuncios',
    short: 'Meta',
    what: 'Le dice a Meta quién compró, para que tus anuncios busquen más compradores. Y trae el gasto de cada anuncio para ver cuáles venden.',
    time: '15 minutos',
    flow: [
      { icon: Globe, label: 'Pedido en la landing' },
      { icon: Zap, label: 'Konnexa avisa' },
      { icon: Megaphone, label: 'Meta optimiza' },
    ],
    need: ['Un píxel (conjunto de datos) en el Administrador de eventos.', 'Acceso a tus cuentas publicitarias.'],
    steps: [
      { text: <><b>Píxel.</b> En el Administrador de eventos copia el <b>ID del píxel</b> (solo números).</>, link: { label: 'Administrador de eventos', href: 'https://business.facebook.com/events_manager2' }, ui: { kind: 'copy', app: 'meta', rows: [{ label: 'ID del píxel', value: '1234567890123456' }] } },
      { text: <>En Konnexa abre <b>Píxeles → Agregar píxel → Facebook e Instagram</b> y pega el ID. Elige si funciona en todas tus landings o solo en algunas.</>, link: { label: 'Abrir Píxeles', href: '/pixeles' }, ui: { kind: 'type', app: 'konnexa', fields: [{ label: 'ID del píxel', value: '1234567890123456' }], button: 'Agregar píxel' } },
      { text: <><b>API de conversiones.</b> En el Administrador de eventos → tu píxel → <b>Configuración</b> → sección API de conversiones → <b>Generar token de acceso</b>. Cópialo.</>, ui: { kind: 'path', app: 'meta', items: ['Tu píxel', 'Configuración', 'API de conversiones', 'Generar token de acceso'] } },
      { text: <>Pégalo en ese mismo píxel, en <b>Token de acceso</b>. Desde ahí Konnexa avisa a Meta cada Lead (pedido en la landing) y cada Compra (pedido confirmado).</>, ui: { kind: 'type', app: 'konnexa', fields: [{ label: 'Token de acceso', value: 'EAAxxxxxxxxxxx', secret: true }], button: 'Guardar cambios' } },
      { text: <><b>Anuncios.</b> En la tarjeta <b>Meta Ads</b> toca <b>Conectar con Facebook</b> y elige las cuentas publicitarias de esta tienda. Es solo lectura: no cambia tus campañas.</>, ui: { kind: 'tap', app: 'konnexa', label: 'Conectar con Facebook', fb: true } },
    ],
    check: [
      'En el Administrador de eventos → Probar eventos, haz un pedido de prueba en tu landing: ves PageView y Lead del navegador y del servidor.',
      'En Píxeles → «¿Cuándo cuenta como venta?» aparece el registro de los últimos envíos.',
      'En Creativos ves el gasto de tus anuncios.',
    ],
    problems: [
      ['Eventos duplicados', 'Es normal ver navegador y servidor: Meta los une solo porque llevan el mismo código de evento.'],
      ['«Token inválido»', 'El token es de otro píxel. Genéralo dentro del mismo píxel que agregaste y usa «Probar» en Píxeles para confirmarlo.'],
      ['Dejó de llegar el gasto de los anuncios', 'La conexión con Facebook vence. La tarjeta Meta Ads dice cuántos días quedan: toca «Volver a conectar».'],
    ],
  },
  {
    id: 'tiktok',
    go: { label: 'Ir a Píxeles', href: '/pixeles' },
    title: 'TikTok: píxel y Events API',
    short: 'TikTok',
    what: 'Igual que Meta, pero para tus anuncios de TikTok: le avisa de los pedidos para que optimice.',
    time: '10 minutos',
    flow: [
      { icon: Globe, label: 'Pedido en la landing' },
      { icon: Zap, label: 'Konnexa avisa' },
      { icon: Megaphone, label: 'TikTok optimiza' },
    ],
    need: ['Una cuenta de TikTok Ads Manager.'],
    steps: [
      { text: <>En TikTok Ads Manager → <b>Herramientas → Eventos → Eventos web → Configurar</b>. Crea un píxel con conexión <b>manual</b>.</>, link: { label: 'TikTok Events Manager', href: 'https://ads.tiktok.com/i18n/events_manager' }, ui: { kind: 'path', app: 'tiktok', items: ['Herramientas', 'Eventos', 'Eventos web', 'Configurar', 'Manual'] } },
      { text: <>Copia el <b>ID del píxel</b> (letras y números, por ejemplo C4A1B2…). En Konnexa abre <b>Píxeles → Agregar píxel → TikTok</b> y pégalo.</>, link: { label: 'Abrir Píxeles', href: '/pixeles' }, ui: { kind: 'type', app: 'konnexa', fields: [{ label: 'ID del píxel', value: 'C4A1B2C3D4E5F6G7H8I9' }], button: 'Agregar píxel' } },
      { text: <>En TikTok, dentro del píxel → <b>Configuración</b> → <b>Events API → Generar token de acceso</b>. Cópialo.</>, ui: { kind: 'path', app: 'tiktok', items: ['Tu píxel', 'Configuración', 'Events API', 'Generar token'] } },
      { text: <>Pégalo en ese mismo píxel, en <b>Token de acceso</b>.</>, ui: { kind: 'type', app: 'konnexa', fields: [{ label: 'Token de acceso', value: 'xxxxxxxxxxxxxxxx', secret: true }], button: 'Guardar cambios' } },
      { text: <>En <b>Píxeles → Enlace para tu anuncio</b> elige tu landing y TikTok, copia el enlace y ponlo como destino del anuncio.</>, ui: { kind: 'copy', app: 'konnexa', rows: [{ label: 'Enlace para tu anuncio', value: 'https://…?utm_source=tiktok&…' }] } },
    ],
    check: ['En TikTok → tu píxel → Probar eventos, haz un pedido de prueba: ves ViewContent y SubmitForm.'],
    problems: [
      ['No aparecen eventos', 'Revisa en Píxeles que esté encendido y que funcione en la landing que estás probando, y que la landing esté publicada.'],
      ['Campañas de mensajes a WhatsApp', 'Usa el objetivo Generación de clientes potenciales → Apps de mensajería → WhatsApp. Konnexa marca esos chats con la etiqueta TikTok cuando el cliente lo menciona.'],
    ],
  },
  {
    id: 'shopify',
    go: card('tiendas', 'Shopify'),
    rev: 2,
    title: 'Shopify: pedidos y carritos abandonados',
    short: 'Shopify',
    what: 'Trae a Konnexa los pedidos de tu tienda Shopify y les envía la confirmación por WhatsApp con la plantilla que elijas. También recupera carritos abandonados.',
    time: '10 minutos',
    flow: [
      { icon: ShoppingBag, label: 'Pedido en Shopify' },
      { icon: Zap, label: 'Llega a Konnexa' },
      { icon: MessageCircle, label: 'WhatsApp al cliente' },
    ],
    need: ['Acceso de administrador a tu Shopify.', 'WhatsApp conectado y una plantilla aprobada.'],
    steps: [
      { text: <>En Konnexa → <b>Integraciones → Shopify</b>, copia la <b>URL del webhook</b> (la tarjeta tiene un botón para copiarla).</>, ui: { kind: 'copy', app: 'konnexa', rows: [{ label: 'URL del webhook', value: 'https://…/api/shopify/…' }] } },
      { text: <>En Shopify → <b>Configuración → Notificaciones → Webhooks → Crear webhook</b>. Evento <b>Creación de pedido</b>, formato <b>JSON</b>, la versión más reciente y pega la URL. Guarda.</>, ui: { kind: 'path', app: 'shopify', items: ['Configuración', 'Notificaciones', 'Webhooks', 'Crear webhook', 'Creación de pedido'] } },
      { text: <>Para carritos abandonados crea otros dos con la misma URL: <b>Creación de pago</b> y <b>Actualización de pago</b>. Si usas un formulario contraentrega como Releasit, agrega también <b>Creación de pedido preliminar</b> y <b>Actualización de pedido preliminar</b>.</>, ui: { kind: 'toggle', app: 'shopify', items: ['Creación de pago', 'Actualización de pago', 'Creación de pedido preliminar', 'Actualización de pedido preliminar'] } },
      { text: <>Debajo de la lista de webhooks Shopify dice <b>«Tus webhooks se firmarán con…»</b>. Copia esa clave, pégala en la tarjeta <b>Shopify · carritos abandonados</b> y toca <b>Guardar clave</b>. Sirve para pedidos y carritos.</>, ui: { kind: 'copy', app: 'shopify', rows: [{ label: 'Tus webhooks se firmarán con', value: 'a1b2c3d4e5••••••••' }] } },
      { text: <>En la tarjeta <b>Shopify · pedidos</b> activa <b>Traer los pedidos de Shopify a Konnexa</b>. Deja <b>Solo pedidos contraentrega</b> activo si no quieres los pedidos ya pagados. Activa también <b>Enviar el mensaje de confirmación por WhatsApp</b>.</>, ui: { kind: 'toggle', app: 'konnexa', items: ['Traer los pedidos de Shopify a Konnexa', 'Solo pedidos contraentrega', 'Enviar el mensaje de confirmación'] } },
      { text: <>En <b>Plantilla que se envía</b> elige la de confirmación. El <b>primer botón</b> de la plantilla confirma el pedido y el <b>segundo</b> lo cancela.</>, ui: { kind: 'choice', app: 'konnexa', options: ['Confirmar pedido', 'Cancelar'], pick: 0 } },
      { text: <><b>Carritos abandonados:</b> en <b>Plantillas → Nueva plantilla</b> crea <b>Recuperar carrito (Shopify)</b> y espera a que Meta la apruebe. Luego, en la tarjeta de carritos, elige cuánto esperar y toca <b>Activar</b>.</>, ui: { kind: 'path', app: 'konnexa', items: ['Crear «Recuperar carrito»', 'Meta la aprueba', 'Elegir la espera', 'Activar'] } },
    ],
    check: ['Haz un pedido de prueba en Shopify con tu número: aparece en Pedidos como SH-número y te llega el WhatsApp.', 'En la tarjeta de carritos, «Avisos recibidos de Shopify» dice qué llegó y qué hizo Konnexa.'],
    problems: [
      ['No llega nada', 'La clave de firma no está pegada o es de otra tienda. Cópiala de nuevo de Shopify.'],
      ['Llegó el pedido pero no el WhatsApp', 'El pedido no tenía un teléfono válido, la plantilla no está aprobada o está apagado «Enviar el mensaje de confirmación por WhatsApp».'],
      ['No llega un pedido ya pagado', 'Con «Solo pedidos contraentrega» activo, Konnexa no trae los que el cliente pagó en línea.'],
    ],
  },
  {
    id: 'dropi',
    go: card('envios', 'Envíos'),
    title: 'Dropi',
    short: 'Dropi',
    what: 'Pasa tus pedidos confirmados a Dropi con pago contraentrega, sin copiarlos a mano.',
    time: '5 minutos',
    flow: [
      { icon: CheckCircle2, label: 'Pedido confirmado' },
      { icon: Package, label: 'Pasa a Dropi' },
      { icon: Truck, label: 'Dropi despacha' },
    ],
    need: ['Una cuenta de Dropi.'],
    steps: [
      { text: <>En Dropi → menú <b>Mis Integraciones</b> → crea una tienda. En <b>Nombre de tienda</b> escribe exactamente el dominio que te muestra Konnexa.</>, ui: { kind: 'type', app: 'dropi', fields: [{ label: 'Nombre de tienda', value: 'mitienda.com' }], button: 'Crear tienda' } },
      { text: <>Abre esa tienda en la lista y copia el <b>token de integración</b> completo.</>, ui: { kind: 'copy', app: 'dropi', rows: [{ label: 'Token de integración', value: 'eyJ0eXAi••••••••••' }] } },
      { text: <>En Konnexa → <b>Integraciones → Envíos → Dropi</b>, escribe el dominio, pega el token y toca <b>Conectar</b>.</>, ui: { kind: 'type', app: 'konnexa', fields: [{ label: 'Dominio', value: 'mitienda.com' }, { label: 'Token de integración de Dropi', value: 'xxxxxxxxxxxx', secret: true }], button: 'Conectar' } },
      { text: <>En cada producto toca <b>Vincular producto</b> y elige el de Dropi, con su variante si tiene tallas o colores.</>, ui: { kind: 'type', app: 'konnexa', fields: [{ label: 'Nombre del producto o su ID en Dropi', value: 'Crema facial' }], button: 'Vincular' } },
      { text: <>Deja activo <b>Enviar a Dropi apenas el pedido se confirme</b>. Si lo apagas, envías cada uno con el botón <b>Enviar a Dropi</b> del pedido.</>, ui: { kind: 'toggle', app: 'konnexa', items: ['Enviar a Dropi apenas el pedido se confirme'] } },
      { text: <>Cuando Dropi genere la guía, escríbela en el pedido, en la parte <b>Guía</b>: desde ahí se la envías al cliente por WhatsApp. Dropi no se la manda sola a Konnexa.</>, ui: { kind: 'type', app: 'konnexa', fields: [{ label: 'Número de guía', value: '240012345678' }] } },
    ],
    check: ['Confirma un pedido de prueba: aparece en Dropi como pendiente de confirmación. Luego cancélalo allá también.'],
    problems: [
      ['«El producto no está vinculado»', 'Falta vincular ese producto con el de Dropi en la tarjeta. Después toca «Reintentar» en el pedido.'],
      ['Dropi todavía no me habilita la API', 'Usa el Excel: vincula cada producto con su ID de Dropi, descarga el archivo en Pedidos → Para Dropi y súbelo en Dropi → Mis Pedidos → Carga masiva de órdenes.'],
    ],
  },
  {
    id: 'hoko',
    go: card('envios', 'Envíos'),
    title: 'Hoko',
    short: 'Hoko',
    what: 'Pasa tus pedidos confirmados a Hoko con pago contraentrega, y trae la guía y su estado.',
    time: '5 minutos',
    flow: [
      { icon: CheckCircle2, label: 'Pedido confirmado' },
      { icon: Store, label: 'Hoko despacha' },
      { icon: Truck, label: 'La guía vuelve' },
    ],
    need: ['El correo y la contraseña de tu cuenta de Hoko.'],
    steps: [
      { text: <>En Konnexa → <b>Integraciones → Envíos → Hoko</b>, escribe tu correo y contraseña de Hoko. Se guardan cifrados.</>, ui: { kind: 'type', app: 'konnexa', fields: [{ label: 'Correo de Hoko', value: 'tu@correo.com' }, { label: 'Contraseña de Hoko', value: 'xxxxxxxx', secret: true }], button: 'Conectar' } },
      { text: <>En cada producto toca <b>Vincular</b>, busca y elige su stock en Hoko. El mismo producto puede estar en varias bodegas.</>, ui: { kind: 'type', app: 'konnexa', fields: [{ label: 'Nombre del producto en Hoko o ID del stock', value: 'Crema facial' }], button: 'Buscar' } },
      { text: <>Copia la <b>dirección del webhook</b> que muestra la tarjeta. En Hoko → <b>Tienda</b> → abajo, <b>WebHooks → Crear webhook</b> (cambio de estado de la guía) y pégala.</>, ui: { kind: 'path', app: 'hoko', items: ['Tienda', 'WebHooks', 'Crear webhook', 'Pegar dirección'] } },
      { text: <>Activa <b>Enviar solos a Hoko</b> y elige la <b>transportadora</b>. Si la elegida no llega a ese destino, se usa la más barata.</>, ui: { kind: 'toggle', app: 'konnexa', items: ['Enviar solos a Hoko'] } },
    ],
    check: ['Los pedidos enviados reciben su número de guía y cambian de estado solos.'],
    problems: [['No cambian de estado', 'Falta el webhook en Hoko, o se pegó incompleto (debe terminar con ?k=…).']],
  },
  {
    id: 'pregona',
    go: card('envios', 'Envíos'),
    title: 'Pregona',
    short: 'Pregona',
    what: 'Pasa a Pregona los pedidos creados en Konnexa como una venta digitada a mano. Pregona la aprueba, sale con guía y le avisa a Konnexa cómo va el envío.',
    time: '10 minutos',
    flow: [
      { icon: CheckCircle2, label: 'Pedido en Konnexa' },
      { icon: Store, label: 'Pregona lo aprueba' },
      { icon: Truck, label: 'Sale con guía' },
    ],
    need: ['La llave que te da Pregona por un medio privado (nunca por chat).', 'El Excel de Pregona «Tiendas y productos».'],
    steps: [
      { text: <>En Konnexa → <b>Integraciones → Envíos → Pregona</b>, pega la <b>llave</b> y revisa la <b>fuente</b> (el nombre de tu página en el manual de Pregona). Toca <b>Conectar</b>.</>, ui: { kind: 'type', app: 'konnexa', fields: [{ label: 'Llave de Pregona', value: 'xxxxxxxxxxxx', secret: true }, { label: 'Fuente', value: 'SECRET_PREGONA_ALL' }], button: 'Conectar' } },
      { text: <>Elige cuándo pasa cada pedido: <b>cuando queda confirmado</b> (recomendado), apenas entra, o con el botón.</>, ui: { kind: 'choice', app: 'konnexa', options: ['Cuando el pedido queda confirmado', 'Apenas entra el pedido', 'Yo los envío con el botón'], pick: 0 } },
      { text: <>Toca <b>Subir Excel</b> y elige el Excel de tiendas y productos que te mandó Pregona.</>, ui: { kind: 'tap', app: 'konnexa', label: 'Subir Excel' } },
      { text: <>En cada producto toca <b>Vincular</b>, busca su nombre y elige la talla y la tienda correctas.</>, ui: { kind: 'type', app: 'konnexa', fields: [{ label: 'Busca por producto, talla, tienda o ID', value: 'Horse Boost' }], button: 'Vincular' } },
      { text: <>Avisa a Pregona y haz uno o dos <b>pedidos de prueba</b> con ellos; luego cancélalos en Konnexa (también se cancelan en Pregona).</>, ui: { kind: 'status', app: 'pregona', text: 'SEC-… · APROBADA' } },
      { text: <><b>Estados del envío.</b> En la misma tarjeta toca <b>Copiar instrucciones para Pregona</b> y mándaselas a su desarrollador. La <b>llave</b> va aparte, por un canal privado.</>, ui: { kind: 'tap', app: 'konnexa', label: 'Copiar instrucciones para Pregona' } },
      { text: <>En <b>Automatizaciones → Mis flujos</b> abre las ideas <b>Guía generada</b>, <b>Tu pedido sale hoy a entrega</b> y <b>Novedad en el envío</b>, elige la plantilla de cada una y guárdalas: así el cliente recibe los avisos.</>, ui: { kind: 'toggle', app: 'konnexa', items: ['Guía generada', 'Pedido en reparto', 'Novedad en el envío'] } },
    ],
    check: ['En el pedido aparece «En Pregona · SEC-… · aprobada».', 'En «Estados del envío», la tarjeta muestra los últimos avisos recibidos de Pregona.'],
    problems: [
      ['FRENADA', 'Pregona dice el motivo en el pedido (ciudad, dirección, celular repetido…). Toca «Editar pedido», corrige el dato y luego «Reenviar corregido».'],
      ['«Decir qué producto de Pregona es…»', 'El producto del pedido no está vinculado. Vincúlalo, o crea una regla por nombre en la tarjeta: «si dice horse boost → este producto».'],
      ['Un pedido de Shopify no pasa a Pregona', 'Es normal: Konnexa solo envía los pedidos creados en Konnexa. Los de Shopify los manda Shopify directo a Pregona.'],
      ['No llegan los estados del envío', 'Mira en la tarjeta cuándo revisó Pregona tus pedidos por última vez. Si nunca lo ha hecho, su desarrollador aún no usa las instrucciones o la llave.'],
      ['La llave no es válida', 'Desconecta y pega la llave otra vez; si sigue, pide una nueva a Pregona.'],
    ],
  },
  {
    id: 'logigho',
    title: 'LogiGho: estados de las guías',
    short: 'LogiGho',
    what: 'LogiGho le avisa a Konnexa cada cambio de la guía: creada, admitida, en tránsito, novedad, entregada o devuelta. Konnexa guarda la guía, mueve el pedido y le escribe al cliente. No crea guías: solo recibe sus estados. Si algún aviso se perdió, «Actualizar con LogiGho» pone al día todos los pedidos juntos.',
    time: '10 minutos',
    flow: [
      { icon: Truck, label: 'La guía cambia' },
      { icon: Zap, label: 'LogiGho avisa' },
      { icon: MessageCircle, label: 'WhatsApp al cliente' },
    ],
    need: ['Una cuenta de LogiGho con acceso a Logi Connect.', 'Ser dueño o administrador de la tienda en Konnexa.'],
    steps: [
      { text: <>En Konnexa → <b>Integraciones → LogiGho</b> toca <b>Activar LogiGho</b> y copia la <b>Dirección para LogiGho (URL)</b>.</>, ui: { kind: 'copy', app: 'konnexa', rows: [{ label: 'Dirección para LogiGho (URL)', value: 'https://…/api/logigho/webhook/…' }] } },
      { text: <>En LogiGho entra a <b>Logi Connect → Mis conexiones → Avisos automáticos → Abrir</b> y toca <b>Crear un aviso</b>.</>, ui: { kind: 'path', app: 'logigho', items: ['Logi Connect', 'Mis conexiones', 'Avisos automáticos', 'Abrir', 'Crear un aviso'] } },
      { text: <>Elige <b>Tu sistema</b>, ponle de nombre <b>Konnexa</b> y pega la dirección. Toca <b>Siguiente</b>.</>, ui: { kind: 'type', app: 'logigho', fields: [{ label: 'Nombre', value: 'Konnexa' }, { label: 'Dirección (URL)', value: 'https://…/api/logigho/webhook/…' }], button: 'Siguiente' } },
      { text: <>Marca <b>Avisarme todo</b> y <b>Todas tus tiendas</b>. Activa <b>Incluir datos del destinatario</b> (con el celular, Konnexa encuentra el pedido) y <b>Enviar la descripción de la novedad</b>. Toca <b>Siguiente</b>.</>, ui: { kind: 'toggle', app: 'logigho', items: ['Avisarme todo', 'Todas tus tiendas', 'Incluir datos del destinatario', 'Enviar la descripción de la novedad'] } },
      { text: <>Toca <b>Enviar prueba</b>: debe decir «¡Llegó!». Luego toca <b>Terminar</b>.</>, ui: { kind: 'tap', app: 'logigho', label: 'Enviar prueba' } },
      { text: <>LogiGho muestra <b>una sola vez</b> una clave que empieza por <b>whsec_</b>. Cópiala, pégala en la tarjeta de Konnexa y toca <b>Guardar clave</b>.</>, ui: { kind: 'type', app: 'konnexa', fields: [{ label: 'Clave whsec_…', value: 'whsec_xxxxxxxx', secret: true }], button: 'Guardar clave' } },
      { text: <>En <b>Automatizaciones → Mis flujos</b> abre las ideas <b>Guía generada</b>, <b>Tu pedido sale hoy a entrega</b> y <b>Novedad en el envío</b>, elige la plantilla de cada una y guárdalas. Dicen «Pregona», pero también funcionan con LogiGho.</>, ui: { kind: 'toggle', app: 'konnexa', items: ['Guía generada', 'Pedido en reparto', 'Novedad en el envío'] } },
      { text: <>Opcional, para corregir pedidos atrasados: en <b>Logi Connect</b> crea una aplicación con el permiso de <b>consultar</b> y descarga su archivo de llaves. En la tarjeta de Konnexa, en <b>Ponerse al día con LogiGho</b>, elige ese archivo y toca <b>Guardar y probar</b>.</>, ui: { kind: 'tap', app: 'konnexa', label: 'Elegir archivo de llaves' } },
      { text: <>Toca <b>Actualizar con LogiGho</b>, revisa qué cambiaría y toca <b>Aplicar</b>. No le escribe a los clientes. Desde ahí, Konnexa lo revisa sola cada 12 horas.</>, ui: { kind: 'tap', app: 'konnexa', label: 'Actualizar con LogiGho' } },
    ],
    check: ['En la tarjeta, «Últimos avisos recibidos» muestra cada aviso y qué pedido cambió.', 'El pedido recibe su número de guía y pasa solo a Enviado (con guía, aún en tu bodega), Admitido (la transportadora ya lo recibió), Entregado o Devuelto.'],
    problems: [
      ['Un pedido sigue «En tu bodega» y ya lo entregaste', 'LogiGho puede tardar unas 4 horas en avisar que la transportadora lo admitió. Si pasa más tiempo, pregunta por el paquete o márcalo Admitido a mano.'],
      ['Muchos pedidos siguen en «Enviado» y ya se entregaron', 'Usa «Actualizar con LogiGho» en la tarjeta: los corrige todos juntos, sin escribirles a los clientes.'],
      ['Llegan los avisos pero no cambia nada', 'Falta guardar la clave whsec_. Sin ella, Konnexa recibe los avisos pero no toca los pedidos.'],
      ['«No encontré el pedido en Konnexa»', 'Activa «Incluir datos del destinatario» en el aviso de LogiGho y revisa que el celular del pedido sea el mismo de la guía.'],
      ['Perdí la clave whsec_', 'LogiGho no la vuelve a mostrar. Genera una nueva en ese aviso (o crea otro aviso) y pégala en Konnexa.'],
      ['El estado llega tarde', 'LogiGho actualiza los estados cada pocas horas: un aviso puede tardar hasta unas 4 horas.'],
    ],
    go: card('logigho', 'LogiGho'),
  },
  {
    id: 'vapi',
    go: card('voz', 'Llamadas'),
    title: 'Llamadas con IA (Vapi)',
    short: 'Llamadas IA',
    what: 'Una voz con IA llama a los clientes para confirmar pedidos.',
    time: '15 minutos',
    flow: [
      { icon: Zap, label: 'Pedido nuevo' },
      { icon: Bot, label: 'Voz con IA' },
      { icon: PhoneCall, label: 'Llama al cliente' },
    ],
    need: ['Una cuenta en vapi.ai con saldo y un número de teléfono comprado o importado allí.'],
    steps: [
      { text: <>En Vapi → <b>API Keys</b>, copia la <b>Private API Key</b>.</>, link: { label: 'vapi.ai', href: 'https://dashboard.vapi.ai' }, ui: { kind: 'copy', app: 'vapi', rows: [{ label: 'Private API Key', value: '••••••••-••••-••••' }] } },
      { text: <>En Vapi → <b>Phone Numbers</b>, abre tu número y copia su <b>ID</b>.</>, ui: { kind: 'copy', app: 'vapi', rows: [{ label: 'ID del número', value: 'a1b2c3d4-…' }] } },
      { text: <>En Konnexa → <b>Integraciones → Llamadas</b>, en la tarjeta <b>Vapi AI</b>, pega los dos y toca <b>Conectar</b>.</>, ui: { kind: 'type', app: 'konnexa', fields: [{ label: 'Private API Key', value: 'xxxxxxxxxxxx', secret: true }, { label: 'ID del número', value: 'a1b2c3d4' }], button: 'Conectar' } },
      { text: <>En <b>Llamadas IA</b> revisa el horario y decide si activas <b>Llamar automáticamente a cada pedido nuevo</b>. Guarda.</>, ui: { kind: 'toggle', app: 'konnexa', items: ['Llamar automáticamente a cada pedido nuevo'] } },
    ],
    check: ['En Llamadas IA → «Llamada de prueba», escribe tu celular y toca «Llamarme ahora». No cambia ningún pedido.'],
    problems: [['No llama', 'Falta saldo en Vapi o el número no permite llamar a tu país.']],
  },
  {
    id: 'celular',
    rev: 2,
    title: 'Llamadas desde tu celular',
    short: 'Tu celular',
    what: 'El botón «Llamar» de los chats y pedidos usa tu propio celular y tu SIM. Es una llamada normal: no hay que conectar ninguna cuenta ni tiene costo extra en Konnexa.',
    time: '5 minutos',
    flow: [
      { icon: Zap, label: 'Tocas «Llamar»' },
      { icon: Smartphone, label: 'Tu celular marca' },
      { icon: PhoneCall, label: 'Anotas cómo te fue' },
    ],
    need: ['Un celular Android con minutos en la SIM e internet.'],
    steps: [
      { text: <><b>Desde el celular:</b> abre el chat o el pedido y toca <b>Llamar</b>. Se abre el marcador con el número listo.</>, ui: { kind: 'tap', app: 'konnexa', label: 'Llamar' } },
      { text: <>Si tienes dos SIM, elige la del trabajo o déjala como SIM para llamadas en los ajustes del celular.</>, ui: { kind: 'choice', app: 'phone', options: ['SIM del trabajo', 'SIM personal'], pick: 0 } },
      { text: <><b>Instala la app en tu Android:</b> en el celular, abre Konnexa en Chrome, entra a <b>Llamadas</b>, toca <b>Conectar mi Android</b> y luego <b>Descargar para Android</b>. Abre el archivo e instálala.</>, ui: { kind: 'tap', app: 'konnexa', label: 'Conectar mi Android' } },
      { text: <><b>Conéctala:</b> en el computador, en Llamadas, toca <b>Conectar mi Android</b> → <b>Ver código</b> y escríbelo en la app. Acepta los permisos hasta que diga <b>Listo para llamar</b>.</>, ui: { kind: 'status', app: 'phone', text: 'Listo para llamar' } },
      { text: <><b>Llama desde el computador:</b> toca <b>Llamar</b> en un pedido o chat y tu celular marca solo con tu SIM, aunque tenga la pantalla apagada. La voz va por el celular.</>, ui: { kind: 'status', app: 'konnexa', text: 'Tu celular está marcando' } },
      { text: <><b>Para confirmar varios seguidos:</b> en <b>Llamadas</b> están los pedidos sin confirmar, uno tras otro, con el producto, el total y la dirección a la vista. Si activas <b>marcar el siguiente solo</b>, al anotar el resultado se llama al próximo.</>, ui: { kind: 'path', app: 'konnexa', items: ['Llamadas', 'Llamar', 'Cómo te fue', 'Sigue el próximo'] } },
      { text: <>Al colgar, elige en Konnexa <b>cómo te fue</b>. Queda en las notas del chat. En la pantalla Llamadas, «Confirmó» y «Canceló» también cambian el estado del pedido.</>, ui: { kind: 'status', app: 'konnexa', text: 'Llamada anotada' } },
    ],
    check: ['En el computador, Llamadas dice que tu celular está listo.', 'Al tocar «Llamar» en el computador, el celular marca sin tocarlo.'],
    problems: [
      ['Quiero oír y hablar por el computador', 'En Llamadas, en «Hablar por», elige «El computador» y sigue los pasos una sola vez. Usa la app gratuita Enlace Móvil de Windows, con Bluetooth y tu misma SIM.'],
      ['Dice que el celular no responde', 'Abre en el celular la app Konnexa Llamadas: debe decir «Listo para llamar». Si no, revisa el internet y toca «Permitir pantalla apagada».'],
      ['Android pregunta con cuál SIM llamar', 'En la app Konnexa Llamadas, elige la SIM en «Llamar con».'],
      ['Tengo iPhone', 'Apple no deja que una app marque sola. Agrega Konnexa a la pantalla de inicio, activa los avisos en Llamadas y el número te llega para que toques «Llamar».'],
      ['¿Konnexa graba la llamada?', 'No. Es una llamada normal de tu celular.'],
    ],
    go: { label: 'Ir a Llamadas', href: '/llamadas' },
  },
  {
    id: 'mcp',
    title: 'Claude MCP: pregúntale a Claude por tus pedidos',
    short: 'Claude MCP',
    what: 'Conecta tu cuenta de Claude con Konnexa para preguntarle cuántos pedidos hay, cuántos se confirmaron o qué se cancela más. Solo lee: no cambia nada. Es distinto de la IA que responde los chats.',
    time: '5 minutos',
    flow: [
      { icon: Sparkles, label: 'Preguntas en Claude' },
      { icon: Zap, label: 'Lee Konnexa' },
      { icon: LayoutList, label: 'Te da las cifras' },
    ],
    need: ['Una cuenta de Claude (claude.ai o Claude Desktop) que permita agregar conectores.', 'Ser dueño o administrador de la tienda en Konnexa.'],
    steps: [
      { text: <>En Konnexa → <b>Integraciones → Claude MCP</b> toca <b>Activar conector</b>.</>, ui: { kind: 'tap', app: 'konnexa', label: 'Activar conector' } },
      { text: <>Copia la <b>dirección del conector</b>. Es privada, porque lleva la llave adentro: no la compartas.</>, ui: { kind: 'copy', app: 'konnexa', rows: [{ label: 'Dirección del conector', value: 'https://…/api/mcp/…?k=••••••••' }] } },
      { text: <>En Claude entra a <b>Configuración → Conectores</b> y toca <b>Agregar conector personalizado</b>.</>, ui: { kind: 'path', app: 'claude', items: ['Configuración', 'Conectores', 'Agregar conector personalizado'] } },
      { text: <>Nombre: <b>Konnexa</b>. En URL pega la dirección. Toca <b>Agregar</b>.</>, ui: { kind: 'type', app: 'claude', fields: [{ label: 'Nombre', value: 'Konnexa' }, { label: 'URL', value: 'https://…/api/mcp/…', secret: true }], button: 'Agregar' } },
      { text: <>Abre un chat nuevo, activa <b>Konnexa</b> en el menú de herramientas y pregunta, por ejemplo: «¿Cuántos pedidos entraron hoy y cuántos se confirmaron?».</>, ui: { kind: 'toggle', app: 'claude', items: ['Konnexa'] } },
    ],
    check: ['En la tarjeta de Konnexa aparece la fecha de la «Última consulta de Claude».'],
    problems: [
      ['Compartí la dirección por error', 'Toca «Nueva» en la tarjeta: la anterior deja de funcionar. Luego vuelve a conectar Claude con la nueva.'],
      ['Claude no usa los datos de la tienda', 'Revisa que Konnexa esté activado en el menú de herramientas de ese chat.'],
      ['Tengo varias tiendas', 'Cada tienda tiene su propia dirección. Agrega un conector por tienda, con nombres distintos.'],
    ],
    go: card('mcp', 'Claude MCP'),
  },
];

// ---------- animation helpers ----------

const STYLES = `
@keyframes kxTravel { 0% { left: 0; opacity: 0 } 15% { opacity: 1 } 85% { opacity: 1 } 100% { left: calc(100% - 10px); opacity: 0 } }
@keyframes kxRing { 0% { box-shadow: 0 0 0 0 rgba(37, 99, 235, .45) } 100% { box-shadow: 0 0 0 14px rgba(37, 99, 235, 0) } }
@keyframes kxTap { 0%, 100% { transform: translate(10px, 10px) } 45% { transform: translate(0, 0) } 55% { transform: translate(0, 0) scale(.85) } }
@keyframes kxIn { from { opacity: 0; transform: translateY(8px) } to { opacity: 1; transform: none } }
@keyframes kxPop { 0% { transform: scale(.6); opacity: 0 } 70% { transform: scale(1.08) } 100% { transform: scale(1); opacity: 1 } }
@keyframes kxBlink { 50% { opacity: 0 } }
.kx-travel { animation: kxTravel 2.4s ease-in-out infinite }
.kx-ring { animation: kxRing 1.4s ease-out infinite }
.kx-tap { animation: kxTap 1.6s ease-in-out infinite }
.kx-in { animation: kxIn .35s ease-out both }
.kx-pop { animation: kxPop .35s ease-out both }
.kx-caret { animation: kxBlink 1s step-end infinite }
@media (prefers-reduced-motion: reduce) { .kx-travel, .kx-ring, .kx-tap, .kx-in, .kx-pop, .kx-caret { animation: none !important } }
`;

function useReducedMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    const m = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!m) return;
    setReduce(m.matches);
    const on = () => setReduce(m.matches);
    m.addEventListener?.('change', on);
    return () => m.removeEventListener?.('change', on);
  }, []);
  return reduce;
}

/** Counts 0..len in a loop (holding the end for `rest` ticks), so a mock screen replays its action. */
function useStepper(len: number, ms = 800, rest = 4) {
  const reduce = useReducedMotion();
  const [i, setI] = useState(0);
  useEffect(() => {
    if (reduce) return;
    setI(0);
    const t = setInterval(() => setI((x) => (x + 1) % (len + 1 + rest)), ms);
    return () => clearInterval(t);
  }, [len, ms, rest, reduce]);
  return reduce ? len : Math.min(i, len);
}

function Cursor({ className = '' }: { className?: string }) {
  return <MousePointer2 className={`kx-tap w-5 h-5 fill-white text-slate-900 drop-shadow ${className}`} aria-hidden />;
}

// ---------- mock screens ----------

function Frame({ app, children }: { app: AppId; children: React.ReactNode }) {
  const a = APPS[app];
  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden" aria-hidden>
      <div className={`${a.bar} flex items-center gap-1.5 px-3 py-1.5`}>
        <span className="w-2 h-2 rounded-full bg-white/50" />
        <span className="w-2 h-2 rounded-full bg-white/50" />
        <span className="w-2 h-2 rounded-full bg-white/50" />
        <span className="ml-2 text-[11px] font-semibold text-white/95 truncate">{a.name}</span>
      </div>
      <div className="p-4 min-h-[120px] flex flex-col justify-center bg-gradient-to-b from-white to-slate-50">{children}</div>
    </div>
  );
}

function PathVisual({ v }: { v: Extract<Visual, { kind: 'path' }> }) {
  const shown = useStepper(v.items.length);
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {v.items.map((it, k) =>
        k < shown ? (
          <React.Fragment key={k}>
            {k > 0 && <ArrowRight className="kx-in w-3.5 h-3.5 text-slate-400" />}
            <span className={`kx-in relative rounded-lg border px-2.5 py-1.5 text-[12.5px] font-medium ${k === shown - 1 ? 'kx-ring border-blue-500 bg-blue-50 text-blue-800' : 'border-slate-200 bg-white text-slate-600'}`}>
              {it}
              {k === shown - 1 && <Cursor className="absolute -right-3 -bottom-3" />}
            </span>
          </React.Fragment>
        ) : null,
      )}
      {shown === 0 && <span className="text-[12px] text-slate-400">…</span>}
    </div>
  );
}

function TapVisual({ v }: { v: Extract<Visual, { kind: 'tap' }> }) {
  return (
    <div className="flex justify-center py-2">
      <span className={`kx-ring relative inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-[13.5px] font-semibold text-white ${v.fb ? 'bg-[#0866FF]' : 'bg-brand-navy'}`}>
        {v.label}
        <Cursor className="absolute -right-4 -bottom-4" />
      </span>
    </div>
  );
}

function TypeVisual({ v }: { v: Extract<Visual, { kind: 'type' }> }) {
  const total = v.fields.reduce((n, f) => n + f.value.length, 0);
  const typed = useStepper(total + (v.button ? 2 : 0), 70, 30);
  let left = typed;
  const done = typed >= total;
  return (
    <div className="space-y-2">
      {v.fields.map((f) => {
        const n = Math.max(0, Math.min(f.value.length, left));
        left -= f.value.length;
        const active = n > 0 && n < f.value.length;
        const text = f.secret ? '•'.repeat(n) : f.value.slice(0, n);
        return (
          <div key={f.label}>
            <p className="text-[11px] font-medium text-slate-500 mb-0.5">{f.label}</p>
            <div className={`h-8 rounded-lg border bg-white px-2.5 flex items-center font-mono text-[12px] text-slate-800 overflow-hidden whitespace-nowrap ${active ? 'border-blue-500 ring-2 ring-blue-100' : 'border-slate-200'}`}>
              {text}
              {active && <span className="kx-caret ml-px inline-block w-px h-4 bg-slate-800" />}
            </div>
          </div>
        );
      })}
      {v.button && (
        <div className="pt-1 flex justify-end">
          <span className={`relative rounded-lg px-3 py-1.5 text-[12.5px] font-semibold text-white transition ${done ? 'bg-brand-navy kx-ring' : 'bg-slate-300'}`}>
            {v.button}
            {done && <Cursor className="absolute -right-3 -bottom-3" />}
          </span>
        </div>
      )}
    </div>
  );
}

function CopyVisual({ v }: { v: Extract<Visual, { kind: 'copy' }> }) {
  const at = useStepper(v.rows.length * 2, 900, 3);
  return (
    <div className="space-y-2">
      {v.rows.map((r, k) => {
        const pointing = at === k * 2 + 1;
        const copied = at >= k * 2 + 2;
        return (
          <div key={r.label}>
            <p className="text-[11px] font-medium text-slate-500 mb-0.5">{r.label}</p>
            <div className={`relative flex items-center gap-2 h-9 rounded-lg border px-2.5 ${pointing ? 'border-blue-500 bg-blue-50' : 'border-slate-200 bg-white'}`}>
              <span className="flex-1 font-mono text-[12px] text-slate-700 truncate">{r.value}</span>
              {copied ? (
                <span className="kx-pop inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600">
                  <Check className="w-3.5 h-3.5" /> Copiado
                </span>
              ) : (
                <Copy className="w-4 h-4 text-slate-400" />
              )}
              {pointing && <Cursor className="absolute -right-2 -bottom-3" />}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function CodeVisual() {
  const digits = '482913';
  const n = useStepper(digits.length + 1, 450, 6);
  return (
    <div className="flex flex-col sm:flex-row items-center gap-4 justify-center">
      <div className="kx-pop rounded-2xl rounded-bl-sm bg-slate-100 px-3 py-2 text-[12.5px] text-slate-700 max-w-[220px]">
        <span className="font-semibold">WhatsApp:</span> tu código es <b className="font-mono">482-913</b>
      </div>
      <div className="flex gap-1.5">
        {digits.split('').map((d, k) => (
          <span key={k} className={`w-7 h-9 rounded-md border flex items-center justify-center font-mono text-[15px] font-bold ${k < n - 1 ? 'border-blue-500 bg-blue-50 text-blue-800 kx-pop' : 'border-slate-200 bg-white text-transparent'}`}>
            {k < n - 1 ? d : '0'}
          </span>
        ))}
      </div>
    </div>
  );
}

function ToggleVisual({ v }: { v: Extract<Visual, { kind: 'toggle' }> }) {
  const on = useStepper(v.items.length, 900, 3);
  return (
    <div className="space-y-2">
      {v.items.map((it, k) => {
        const isOn = k < on;
        return (
          <div key={it} className="relative flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2">
            <span className="text-[12.5px] text-slate-700">{it}</span>
            <span className={`relative w-9 h-5 shrink-0 rounded-full transition-colors duration-300 ${isOn ? 'bg-emerald-500' : 'bg-slate-300'}`}>
              <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all duration-300 ${isOn ? 'left-[18px]' : 'left-0.5'}`} />
            </span>
            {k === on - 1 && <Cursor className="absolute right-0 -bottom-3" />}
          </div>
        );
      })}
    </div>
  );
}

function ChoiceVisual({ v }: { v: Extract<Visual, { kind: 'choice' }> }) {
  const at = useStepper(1, 1000, 3);
  return (
    <div className="grid grid-cols-2 gap-2">
      {v.options.map((o, k) => {
        const picked = at === 1 && k === v.pick;
        return (
          <div key={o} className={`relative rounded-xl border-2 px-3 py-3 text-center text-[12.5px] font-semibold transition ${picked ? 'border-blue-500 bg-blue-50 text-blue-800' : 'border-slate-200 bg-white text-slate-600'}`}>
            {picked && <CheckCircle2 className="kx-pop absolute top-1.5 right-1.5 w-4 h-4 text-blue-600" />}
            {o}
            {k === v.pick && <Cursor className="absolute -right-2 -bottom-3" />}
          </div>
        );
      })}
    </div>
  );
}

function StatusVisual({ v }: { v: Extract<Visual, { kind: 'status' }> }) {
  const at = useStepper(1, 1600, 2);
  return (
    <div className="flex justify-center">
      {at === 0 ? (
        <span className="inline-flex items-center gap-2 rounded-full bg-slate-100 px-4 py-2 text-[13px] font-semibold text-slate-600">
          <Loader2 className="w-4 h-4 animate-spin" /> Conectando…
        </span>
      ) : (
        <span className="kx-pop inline-flex items-center gap-2 rounded-full bg-emerald-50 border border-emerald-200 px-4 py-2 text-[13px] font-semibold text-emerald-700">
          <CheckCircle2 className="w-4 h-4" /> {v.text}
        </span>
      )}
    </div>
  );
}

function StepVisual({ v }: { v: Visual }) {
  return (
    <Frame app={v.app}>
      {v.kind === 'path' && <PathVisual v={v} />}
      {v.kind === 'tap' && <TapVisual v={v} />}
      {v.kind === 'type' && <TypeVisual v={v} />}
      {v.kind === 'copy' && <CopyVisual v={v} />}
      {v.kind === 'code' && <CodeVisual />}
      {v.kind === 'toggle' && <ToggleVisual v={v} />}
      {v.kind === 'choice' && <ChoiceVisual v={v} />}
      {v.kind === 'status' && <StatusVisual v={v} />}
    </Frame>
  );
}

// ---------- flow diagram ----------

function Flow({ nodes }: { nodes: Section['flow'] }) {
  return (
    <div className="flex items-start" aria-hidden>
      {nodes.map((n, k) => (
        <React.Fragment key={n.label}>
          {k > 0 && (
            <div className="relative flex-1 h-0.5 mt-6 mx-0.5 rounded bg-slate-200 min-w-[16px]">
              <span className="kx-travel absolute -top-1 w-2.5 h-2.5 rounded-full bg-blue-500 shadow" style={{ animationDelay: `${(k - 1) * 1.2}s` }} />
            </div>
          )}
          <div className="flex flex-col items-center gap-1.5 w-[72px] sm:w-[100px] shrink-0">
            <span className={`w-12 h-12 rounded-2xl flex items-center justify-center ${k === 1 ? 'bg-brand-navy text-white' : 'bg-blue-50 text-brand-navy'}`}>
              <n.icon className="w-6 h-6" />
            </span>
            <span className="text-[11.5px] leading-tight text-center font-medium text-slate-600">{n.label}</span>
          </div>
        </React.Fragment>
      ))}
    </div>
  );
}

// ---------- steps ----------

function StepText({ s }: { s: Step }) {
  return (
    <div className="text-[14px] text-slate-700 leading-relaxed">
      {s.text}
      {s.link && (
        <a href={s.link.href} target="_blank" rel="noopener noreferrer" className="ml-1.5 inline-flex items-center gap-1 text-[12.5px] font-semibold text-brand-navy hover:underline">
          {s.link.label} <ExternalLink className="w-3 h-3" />
        </a>
      )}
    </div>
  );
}

interface Progress {
  done: Set<string>;
  toggle: (key: string, value?: boolean) => void;
}

function StepCarousel({ id, steps, progress }: { id: string; steps: Step[]; progress: Progress }) {
  const [i, setI] = useState(0);
  const [list, setList] = useState(false);
  const s = steps[i];
  const key = (k: number) => `${id}:${k}`;
  const last = i === steps.length - 1;

  if (list) {
    return (
      <div className="space-y-3">
        <button type="button" onClick={() => setList(false)} className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-brand-navy hover:underline">
          <Play className="w-3.5 h-3.5" /> Ver animado, paso por paso
        </button>
        <ol className="space-y-2.5">
          {steps.map((st, k) => (
            <li key={k} className="flex gap-3">
              <StepNumber n={k + 1} done={progress.done.has(key(k))} />
              <div className="pt-0.5">
                <StepText s={st} />
              </div>
            </li>
          ))}
        </ol>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
          <div className="h-full rounded-full bg-brand-navy transition-all duration-500" style={{ width: `${((i + 1) / steps.length) * 100}%` }} />
        </div>
        <span className="text-[12px] font-semibold text-slate-500 tabular-nums">
          Paso {i + 1} de {steps.length}
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {steps.map((_, k) => (
          <button
            key={k}
            type="button"
            onClick={() => setI(k)}
            aria-label={`Paso ${k + 1}`}
            className={`w-7 h-7 rounded-full text-[12px] font-bold flex items-center justify-center transition ${
              k === i ? 'bg-brand-navy text-white scale-110' : progress.done.has(key(k)) ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
            }`}
          >
            {progress.done.has(key(k)) && k !== i ? <Check className="w-3.5 h-3.5" /> : k + 1}
          </button>
        ))}
      </div>

      <div key={i} className="kx-in grid gap-3 md:grid-cols-2 md:items-center">
        <div className="flex gap-3">
          <StepNumber n={i + 1} done={progress.done.has(key(i))} big />
          <StepText s={s} />
        </div>
        {s.ui && <StepVisual v={s.ui} />}
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button type="button" disabled={i === 0} onClick={() => setI(i - 1)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[13px] font-semibold text-slate-700 disabled:opacity-40">
          <ArrowLeft className="w-4 h-4" /> Anterior
        </button>
        <button
          type="button"
          onClick={() => {
            progress.toggle(key(i), true);
            if (!last) setI(i + 1);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-brand-navy px-3.5 py-2 text-[13px] font-semibold text-white hover:opacity-90"
        >
          {last ? (
            <>
              <CheckCircle2 className="w-4 h-4" /> Lo hice, terminé
            </>
          ) : (
            <>
              Lo hice, siguiente <ArrowRight className="w-4 h-4" />
            </>
          )}
        </button>
        <button type="button" onClick={() => setList(true)} className="ml-auto inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-slate-500 hover:text-slate-800">
          <LayoutList className="w-3.5 h-3.5" /> Ver todos en lista
        </button>
      </div>
    </div>
  );
}

function StepNumber({ n, done, big }: { n: number; done: boolean; big?: boolean }) {
  const size = big ? 'w-8 h-8 text-[14px]' : 'w-6 h-6 text-[12px]';
  return (
    <span className={`shrink-0 ${size} rounded-full font-bold flex items-center justify-center ${done ? 'bg-emerald-500 text-white' : 'bg-brand-navy text-white'}`}>
      {done ? <Check className="w-4 h-4" /> : n}
    </span>
  );
}

// ---------- sections ----------

const progressId = (s: Section) => (s.rev ? `${s.id}@${s.rev}` : s.id);

function doneCount(s: Section, done: Set<string>) {
  return s.steps.filter((_, k) => done.has(`${progressId(s)}:${k}`)).length;
}

function GuideSection({ s, open, onToggle, progress }: { s: Section; open: boolean; onToggle: () => void; progress: Progress }) {
  const n = doneCount(s, progress.done);
  const complete = n === s.steps.length;
  return (
    <section id={s.id} className="scroll-mt-20 bg-white rounded-2xl border border-slate-200 shadow-sm">
      <button type="button" onClick={onToggle} aria-expanded={open} className="w-full flex items-start justify-between gap-3 p-5 text-left">
        <div>
          <h2 className="flex items-center gap-2 text-[16px] font-semibold text-slate-900">
            {complete && <CheckCircle2 className="w-5 h-5 text-emerald-500" />}
            {s.title}
          </h2>
          <p className="text-[13px] text-slate-500 mt-1">{s.what}</p>
          <p className="text-[12px] text-slate-400 mt-1">
            Tiempo: {s.time}
            {n > 0 && !complete && <span className="ml-2 font-semibold text-emerald-600">· {n} de {s.steps.length} pasos hechos</span>}
          </p>
        </div>
        <ChevronDown className={`w-5 h-5 shrink-0 text-slate-400 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="px-5 pb-5 space-y-5">
          <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-4">
            <p className="text-[12px] font-bold uppercase tracking-wide text-slate-500 mb-3 text-center">Así funciona</p>
            <Flow nodes={s.flow} />
          </div>
          <div className="rounded-xl bg-slate-50 p-4">
            <p className="text-[12px] font-bold uppercase tracking-wide text-slate-500 mb-2">Antes de empezar necesitas</p>
            <ul className="list-disc pl-5 space-y-1 text-[13px] text-slate-700">
              {s.need.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </div>
          <div>
            <p className="text-[12px] font-bold uppercase tracking-wide text-slate-500 mb-3">Paso a paso</p>
            <StepCarousel id={progressId(s)} steps={s.steps} progress={progress} />
          </div>
          {s.alt && (
            <details className="rounded-xl border border-slate-200 p-4">
              <summary className="cursor-pointer text-[13.5px] font-semibold text-slate-800">{s.alt.title}</summary>
              <div className="mt-4">
                <StepCarousel id={`${s.id}-alt`} steps={s.alt.steps} progress={progress} />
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
          <Link href={s.go.href} className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-brand-navy hover:underline">
            {s.go.label} <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      )}
    </section>
  );
}

const STORE_KEY = 'konnexa-guide-done';

function useProgress(): Progress {
  const [done, setDone] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORE_KEY);
      if (raw) setDone(new Set(JSON.parse(raw) as string[]));
    } catch {
      /* private mode: progress just isn't remembered */
    }
  }, []);
  const toggle = useCallback((key: string, value?: boolean) => {
    setDone((prev) => {
      const next = new Set(prev);
      if (value ?? !next.has(key)) next.add(key);
      else next.delete(key);
      try {
        window.localStorage.setItem(STORE_KEY, JSON.stringify(Array.from(next)));
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);
  return { done, toggle };
}

export default function IntegrationsGuidePage() {
  const [isWizardOpen, setIsWizardOpen] = useState(false);
  const [open, setOpen] = useState<string>('whatsapp');
  const progress = useProgress();
  // A link can open one connection: /integrations/guia#logigho
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (!SECTIONS.some((s) => s.id === id)) return;
    setOpen(id);
    requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }));
  }, []);
  const go = (id: string) => {
    setOpen(id);
    requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  return (
    <div className="flex min-h-screen bg-slate-50">
      <style>{STYLES}</style>
      <Sidebar onOpenWizard={() => setIsWizardOpen(true)} />
      <div className="flex-1 flex flex-col min-w-0">
        <Header onOpenWizard={() => setIsWizardOpen(true)} title="Guía de conexiones" />
        <main className="px-4 sm:px-6 lg:px-8 py-6 lg:py-8 pb-28 lg:pb-10 space-y-5 max-w-[960px] mx-auto w-full">
          <Link href="/integrations" className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-slate-600 hover:text-slate-900">
            <ArrowLeft className="w-4 h-4" /> Volver a Integraciones
          </Link>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
            <h1 className="flex items-center gap-2 text-[18px] font-bold text-slate-900">
              <BookOpen className="w-5 h-5 text-brand-navy" /> Cómo conectar todo, paso a paso
            </h1>
            <p className="text-[13.5px] text-slate-600">
              Elige una conexión. Verás cómo funciona, y cada paso trae una pantallita animada que te muestra dónde tocar, qué copiar y qué pegar. Marca <b>«Lo hice»</b> y Konnexa recuerda por dónde vas.
            </p>

            {/* Recommended order as a path the user walks */}
            <div className="rounded-xl bg-sky-50 p-3">
              <p className="flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wide text-sky-800 mb-2">
                <Lightbulb className="w-4 h-4" /> Orden recomendado
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                {SECTIONS.map((s, k) => {
                  const n = doneCount(s, progress.done);
                  const complete = n === s.steps.length;
                  return (
                    <React.Fragment key={s.id}>
                      {k > 0 && <ArrowRight className="w-3.5 h-3.5 text-sky-400" />}
                      <button
                        type="button"
                        onClick={() => go(s.id)}
                        className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-[12.5px] font-medium transition ${
                          open === s.id ? 'border-brand-navy bg-brand-navy text-white' : complete ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-sky-200 bg-white text-slate-700 hover:border-sky-300'
                        }`}
                      >
                        {complete ? <Check className="w-3.5 h-3.5" /> : <span className="font-bold">{k + 1}.</span>} {s.short}
                      </button>
                    </React.Fragment>
                  );
                })}
              </div>
              <p className="mt-2 text-[12px] text-sky-900/80">Desde Shopify en adelante, conecta solo lo que uses.</p>
            </div>

            <div className="rounded-xl bg-slate-50 p-3 text-[13px] text-slate-700 flex gap-2">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              <p>Las claves y tokens se pegan solo en las tarjetas de Integraciones, donde se guardan cifradas. Las de esta guía son de ejemplo. No envíes las tuyas por chat ni por correo a nadie.</p>
            </div>
          </div>

          {SECTIONS.map((s) => (
            <GuideSection key={s.id} s={s} open={open === s.id} onToggle={() => setOpen((o) => (o === s.id ? '' : s.id))} progress={progress} />
          ))}
        </main>
      </div>
      <LandingWizardModal isOpen={isWizardOpen} onClose={() => setIsWizardOpen(false)} />
    </div>
  );
}
