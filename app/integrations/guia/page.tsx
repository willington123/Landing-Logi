'use client';

// Integraciones → Guía: a plain-language, animated walkthrough for every connection (WhatsApp, plantillas,
// Claude, Meta, TikTok, Shopify, Dropi, Hoko, Vapi). Each connection has a flow diagram of what it does and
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

type AppId = 'konnexa' | 'meta' | 'whatsapp' | 'tiktok' | 'shopify' | 'anthropic' | 'dropi' | 'hoko' | 'pregona' | 'vapi' | 'phone';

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
  vapi: { name: 'Vapi', bar: 'bg-teal-600' },
  phone: { name: 'Tu celular', bar: 'bg-slate-700' },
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
}

const SECTIONS: Section[] = [
  {
    id: 'whatsapp',
    title: 'WhatsApp (API oficial de Meta)',
    short: 'WhatsApp',
    what: 'Konnexa envía los mensajes de confirmación, las plantillas y los chats desde tu número de WhatsApp, y recibe las respuestas en Chats.',
    time: '10 minutos con el botón · 30 minutos a mano',
    flow: [
      { icon: Smartphone, label: 'Tu cliente' },
      { icon: MessageCircle, label: 'WhatsApp' },
      { icon: Zap, label: 'Konnexa' },
    ],
    need: [
      'Un número de teléfono que NO esté abierto en la app de WhatsApp (ni normal ni Business). Si lo está, primero borra esa cuenta en el celular.',
      'Un portafolio de Meta (Business Manager) con tu usuario de Facebook como administrador.',
      'Una tarjeta para pagar las conversaciones (Meta cobra por cada conversación que inicias con plantilla).',
    ],
    steps: [
      { text: <>En Konnexa entra a <b>Integraciones → WhatsApp</b> y toca <b>Conectar con Facebook</b>.</>, ui: { kind: 'tap', app: 'konnexa', label: 'Conectar con Facebook', fb: true } },
      { text: <>Se abre una ventana de Facebook. Elige tu <b>portafolio</b>, crea o elige tu <b>cuenta de WhatsApp</b> y escribe el <b>número</b>.</>, ui: { kind: 'path', app: 'meta', items: ['Portafolio', 'Cuenta de WhatsApp', 'Número', 'Continuar'] } },
      { text: <>Meta te manda un <b>código por SMS o llamada</b> a ese número. Escríbelo en la ventana.</>, ui: { kind: 'code', app: 'phone' } },
      { text: <>Cierra la ventana. Konnexa queda conectado y el webhook (para recibir mensajes) se configura solo.</>, ui: { kind: 'status', app: 'konnexa', text: 'WhatsApp conectado' } },
      { text: <>Agrega el método de pago en el <b>Administrador de WhatsApp</b> → Configuración de pagos.</>, link: { label: 'Abrir Administrador de WhatsApp', href: 'https://business.facebook.com/wa/manage/home/' }, ui: { kind: 'path', app: 'whatsapp', items: ['Configuración de pagos', 'Agregar método de pago', 'Tarjeta'] } },
      { text: <>¿Tienes otra tienda en el mismo portafolio? En esa tienda usa <b>«Usar un número del mismo portafolio que otra de tus tiendas»</b>: no hay que repetir nada.</>, ui: { kind: 'tap', app: 'konnexa', label: 'Usar un número del mismo portafolio' } },
    ],
    alt: {
      title: 'Si el botón no aparece o falla: conexión a mano',
      steps: [
        { text: <>Entra a <b>Meta for Developers → Mis apps → Crear app</b>, tipo <b>Empresa</b>, y agrégale el producto <b>WhatsApp</b>.</>, link: { label: 'Meta for Developers', href: 'https://developers.facebook.com/apps' }, ui: { kind: 'path', app: 'meta', items: ['Mis apps', 'Crear app', 'Empresa', 'Agregar WhatsApp'] } },
        { text: <>En la app: <b>WhatsApp → Configuración de la API</b>. Ahí agregas tu número y ves dos datos: el <b>Identificador del número de teléfono</b> y el <b>Identificador de la cuenta de WhatsApp Business</b> (WABA ID). Cópialos.</>, ui: { kind: 'copy', app: 'meta', rows: [{ label: 'Identificador del número de teléfono', value: '1098765432…' }, { label: 'Identificador de la cuenta (WABA ID)', value: '2034567890…' }] } },
        { text: <>Token permanente: en <b>Configuración del negocio → Usuarios del sistema</b>, crea uno con rol <b>Administrador</b>. Asígnale la app y la cuenta de WhatsApp con control total. Toca <b>Generar token</b>, elige la app, caducidad <b>Nunca</b> y marca <b>whatsapp_business_messaging</b> y <b>whatsapp_business_management</b>. Copia el token (empieza por EAA…).</>, link: { label: 'Configuración del negocio', href: 'https://business.facebook.com/settings/system-users' }, ui: { kind: 'path', app: 'meta', items: ['Usuarios del sistema', 'Agregar · Administrador', 'Asignar activos', 'Generar token', 'Caducidad: Nunca'] } },
        { text: <>Clave secreta: en la app, <b>Configuración de la app → Básica → Clave secreta de la app → Mostrar</b>.</>, ui: { kind: 'path', app: 'meta', items: ['Configuración de la app', 'Básica', 'Clave secreta', 'Mostrar'] } },
        { text: <>En Konnexa → <b>Integraciones → WhatsApp</b>, toca <b>«Prefiero usar mi propia app de Meta (avanzado)»</b> y llena los 4 campos: token, identificador del número, identificador de la cuenta y clave secreta.</>, ui: { kind: 'type', app: 'konnexa', fields: [{ label: 'Token permanente', value: 'EAAGxxxxxxxx', secret: true }, { label: 'Identificador del número', value: '1098765432' }, { label: 'Identificador de la cuenta', value: '2034567890' }, { label: 'Clave secreta de la app', value: 'xxxxxxxx', secret: true }], button: 'Conectar' } },
        { text: <>Konnexa te muestra una <b>URL</b> y un <b>Token de verificación</b>. En la app de Meta: <b>WhatsApp → Configuración → Webhook → Editar</b>, pega los dos y toca <b>Verificar y guardar</b>.</>, ui: { kind: 'type', app: 'meta', fields: [{ label: 'URL de devolución de llamada', value: 'https://…/api/whatsapp/webhook' }, { label: 'Token de verificación', value: 'xxxxxxxx', secret: true }], button: 'Verificar y guardar' } },
        { text: <>En esa misma pantalla, en <b>Campos del webhook</b>, suscribe <b>messages</b>.</>, ui: { kind: 'toggle', app: 'meta', items: ['messages'] } },
        { text: <>Arriba en la app cambia el modo a <b>Publicado / En vivo</b>. En modo desarrollo los mensajes de los clientes no llegan.</>, ui: { kind: 'toggle', app: 'meta', items: ['Modo de la app: Publicado'] } },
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
      { text: <>Lo más fácil: en <b>Listas para usar</b> elige <b>Confirmación de pedidos (recomendada)</b>. Ya trae los botones Confirmar pedido y Cancelar, y va directo a revisión de Meta.</>, ui: { kind: 'tap', app: 'konnexa', label: 'Confirmación de pedidos (recomendada)' } },
      { text: <>Para una propia toca <b>Nueva plantilla</b>. Puedes partir de un ejemplo.</>, ui: { kind: 'tap', app: 'konnexa', label: 'Nueva plantilla' } },
      { text: <>Elige el tipo: <b>Utilidad</b> (pedidos, envíos, recordatorios) o <b>Marketing</b> (ofertas, descuentos). Utilidad es más barata, pero no puede tener palabras de promoción.</>, ui: { kind: 'choice', app: 'konnexa', options: ['Utilidad', 'Marketing'], pick: 0 } },
      { text: <>Escribe el mensaje. Para poner el nombre del cliente, el producto, etc., toca los botones de <b>datos</b>: se insertan como {'{{1}}'}, {'{{2}}'}… y Konnexa los llena solo al enviar.</>, ui: { kind: 'type', app: 'konnexa', fields: [{ label: 'Mensaje', value: 'Hola {{1}}, recibimos tu pedido de {{2}}.' }] } },
      { text: <>Escribe un <b>ejemplo</b> para cada dato (Meta lo pide para revisar). Agrega hasta 3 botones si quieres.</>, ui: { kind: 'type', app: 'konnexa', fields: [{ label: 'Ejemplo de {{1}}', value: 'Laura' }, { label: 'Ejemplo de {{2}}', value: 'Crema facial' }], button: 'Agregar botón' } },
      { text: <>Mira la vista previa y los avisos en amarillo (por ejemplo, «no empieces ni termines con un dato»). Toca <b>Enviar a revisión</b>.</>, ui: { kind: 'tap', app: 'konnexa', label: 'Enviar a revisión' } },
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
    short: 'Claude',
    what: 'Es el asistente que contesta en WhatsApp, toma pedidos y ayuda a crear landings y plantillas.',
    time: '5 minutos',
    flow: [
      { icon: Smartphone, label: 'Cliente pregunta' },
      { icon: Sparkles, label: 'Claude piensa' },
      { icon: MessageCircle, label: 'Responde solo' },
    ],
    need: ['Una cuenta en la consola de Anthropic con saldo (se paga por uso).'],
    steps: [
      { text: <>Entra a la consola de Anthropic y crea tu cuenta.</>, link: { label: 'console.anthropic.com', href: 'https://console.anthropic.com/settings/keys' }, ui: { kind: 'path', app: 'anthropic', items: ['console.anthropic.com', 'Crear cuenta', 'Verificar correo'] } },
      { text: <>Ve a <b>Billing</b> y carga saldo (con 5 a 10 dólares puedes empezar).</>, ui: { kind: 'path', app: 'anthropic', items: ['Billing', 'Add credits', '$10'] } },
      { text: <>Ve a <b>API Keys → Create Key</b>, ponle un nombre (por ejemplo «Konnexa») y copia la clave. Empieza por <b>sk-ant-</b> y solo se muestra una vez.</>, ui: { kind: 'copy', app: 'anthropic', rows: [{ label: 'API Key · Konnexa', value: 'sk-ant-••••••••••••' }] } },
      { text: <>En Konnexa → <b>Integraciones → IA (Claude)</b>, pégala y toca <b>Conectar</b>.</>, ui: { kind: 'type', app: 'konnexa', fields: [{ label: 'Clave de Claude', value: 'sk-ant-xxxxxxxxxx', secret: true }], button: 'Conectar' } },
      { text: <>Luego en <b>Automatizaciones</b> llena la información de tu negocio para que el asistente responda bien.</>, ui: { kind: 'path', app: 'konnexa', items: ['Automatizaciones', 'Información del negocio', 'Guardar'] } },
    ],
    check: ['La tarjeta dice Conectado.', 'Escribe a tu WhatsApp como cliente: el asistente responde.'],
    problems: [['«Saldo insuficiente» o deja de responder', 'Se acabó el saldo en la consola de Anthropic. Recarga o activa la recarga automática.']],
  },
  {
    id: 'meta',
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
    ],
  },
  {
    id: 'tiktok',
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
      { text: <>Debajo de la lista de webhooks Shopify dice <b>«Tus webhooks se firmarán con…»</b>. Copia esa clave y pégala en la tarjeta <b>Shopify · carritos abandonados</b>.</>, ui: { kind: 'copy', app: 'shopify', rows: [{ label: 'Tus webhooks se firmarán con', value: 'a1b2c3d4e5••••••••' }] } },
      { text: <>En la tarjeta <b>Shopify · pedidos</b> activa <b>Traer los pedidos de Shopify a Konnexa</b>. Deja <b>Solo pedidos contraentrega</b> activo si no quieres los pedidos ya pagados.</>, ui: { kind: 'toggle', app: 'konnexa', items: ['Traer los pedidos de Shopify a Konnexa', 'Solo pedidos contraentrega'] } },
      { text: <>Elige la <b>plantilla de confirmación</b>. El botón que dice «Confirmar» confirma el pedido y el de «Cancelar» lo cancela.</>, ui: { kind: 'choice', app: 'konnexa', options: ['Confirmación de pedido', 'Pedido en proceso'], pick: 0 } },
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
    short: 'Dropi',
    what: 'Pasa tus pedidos confirmados a Dropi para el despacho, y trae la guía y su estado.',
    time: '5 minutos',
    flow: [
      { icon: CheckCircle2, label: 'Pedido confirmado' },
      { icon: Package, label: 'Dropi despacha' },
      { icon: Truck, label: 'La guía vuelve' },
    ],
    need: ['Una cuenta de Dropi.'],
    steps: [
      { text: <>En Dropi → menú <b>Mis Integraciones</b> → crea una tienda. En <b>Nombre de tienda</b> escribe exactamente el dominio que te muestra Konnexa.</>, ui: { kind: 'type', app: 'dropi', fields: [{ label: 'Nombre de tienda', value: 'mitienda.com' }], button: 'Crear tienda' } },
      { text: <>Abre esa tienda en la lista y copia el <b>token de integración</b> completo.</>, ui: { kind: 'copy', app: 'dropi', rows: [{ label: 'Token de integración', value: 'eyJ0eXAi••••••••••' }] } },
      { text: <>En Konnexa → <b>Integraciones → Envíos → Dropi</b>, escribe el dominio, pega el token y toca <b>Conectar</b>.</>, ui: { kind: 'type', app: 'konnexa', fields: [{ label: 'Dominio', value: 'mitienda.com' }, { label: 'Token de integración de Dropi', value: 'xxxxxxxxxxxx', secret: true }], button: 'Conectar' } },
      { text: <>Une cada producto de Konnexa con su producto en Dropi (buscador de la tarjeta), con su variante si tiene tallas o colores.</>, ui: { kind: 'type', app: 'konnexa', fields: [{ label: 'Nombre del producto o su ID en Dropi', value: 'Crema facial' }], button: 'Unir' } },
    ],
    check: ['Confirma un pedido de prueba: aparece en Dropi y luego vuelve con número de guía.'],
    problems: [['«Producto no vinculado»', 'Falta unir ese producto con el de Dropi en la tarjeta.']],
  },
  {
    id: 'hoko',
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
      { text: <>Une cada producto con su stock en Hoko (buscador de la tarjeta).</>, ui: { kind: 'type', app: 'konnexa', fields: [{ label: 'Nombre del producto en Hoko o ID del stock', value: 'Crema facial' }], button: 'Unir' } },
      { text: <>Copia la <b>dirección del webhook</b> que muestra la tarjeta. En Hoko → <b>Tienda</b> → abajo, <b>WebHooks → Crear webhook</b> (cambio de estado de la guía) y pégala.</>, ui: { kind: 'path', app: 'hoko', items: ['Tienda', 'WebHooks', 'Crear webhook', 'Pegar dirección'] } },
    ],
    check: ['Los pedidos enviados reciben su número de guía y cambian de estado solos.'],
    problems: [['No cambian de estado', 'Falta el webhook en Hoko, o se pegó incompleto (debe terminar con ?k=…).']],
  },
  {
    id: 'pregona',
    title: 'Pregona',
    short: 'Pregona',
    what: 'Pasa tus pedidos a Pregona como una venta digitada a mano: Pregona la aprueba y sale con guía.',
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
    ],
    check: ['En el pedido aparece «En Pregona · SEC-… · aprobada».'],
    problems: [
      ['FRENADA', 'Pregona dice el motivo en el pedido (ciudad, dirección, celular repetido…). Corrige el dato y toca «Reenviar corregido».'],
      ['«Decir qué producto de Pregona es…»', 'El pedido (por ejemplo de Shopify) no tiene producto vinculado. Crea una regla por nombre en la tarjeta: «si dice horse boost → este producto».'],
      ['La llave no es válida', 'Desconecta y pega la llave otra vez; si sigue, pide una nueva a Pregona.'],
    ],
  },
  {
    id: 'vapi',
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
      { text: <>En Konnexa → <b>Integraciones → Llamadas IA</b>, pega los dos y toca <b>Conectar</b>.</>, ui: { kind: 'type', app: 'konnexa', fields: [{ label: 'Private API Key', value: 'xxxxxxxxxxxx', secret: true }, { label: 'ID del número', value: 'a1b2c3d4' }], button: 'Conectar' } },
    ],
    check: ['Desde un pedido, lanza una llamada de prueba a tu propio número.'],
    problems: [['No llama', 'Falta saldo en Vapi o el número no permite llamar a tu país.']],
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

function doneCount(s: Section, done: Set<string>) {
  return s.steps.filter((_, k) => done.has(`${s.id}:${k}`)).length;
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
            <StepCarousel id={s.id} steps={s.steps} progress={progress} />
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
          <Link href="/integrations" className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-brand-navy hover:underline">
            Ir a Integraciones para conectar <ArrowRight className="w-4 h-4" />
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
              <p className="mt-2 text-[12px] text-sky-900/80">Dropi, Hoko, Shopify y Llamadas IA solo si los usas.</p>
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
