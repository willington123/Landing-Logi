import type { Metadata } from 'next';
import Link from 'next/link';
import { operatorLine, platformOperator } from '@/lib/platform';

export const metadata: Metadata = { title: 'Eliminación de datos · Konnexa', robots: { index: true, follow: true } };

// "Data deletion instructions" page linked in the Meta app settings (required for App Review / Tech Provider):
// how a store, a store's customer or a Facebook / Instagram user asks Konnexa to delete their data.
export default function DataDeletionPage() {
  const op = platformOperator();
  const company = op.name || 'Konnexa';
  const opLine = operatorLine(op);
  const contact = [op.email && { label: `el correo ${op.email}`, href: `mailto:${op.email}` }, op.whatsapp && { label: `el WhatsApp +${op.whatsapp}`, href: `https://wa.me/${op.whatsapp}` }].filter(Boolean) as {
    label: string;
    href: string;
  }[];
  const h2 = 'text-lg font-semibold text-slate-900 mt-8 mb-2';
  const p = 'text-[15px] leading-relaxed text-slate-700';
  const li = 'text-[15px] leading-relaxed text-slate-700';
  const channels = contact.length ? (
    contact.map((c, i) => (
      <span key={c.href}>
        {i > 0 && ' o '}
        <a href={c.href} className="text-[#0A6CF0] underline">
          {c.label}
        </a>
      </span>
    ))
  ) : (
    <span>los canales de atención publicados en konnexa.lat</span>
  );

  return (
    <main className="min-h-screen bg-white">
      <article className="max-w-3xl mx-auto px-5 py-12">
        <Link href="/">
          <img src="/brand/konnexa-logo.png" alt="Konnexa" className="h-8 w-auto mb-10" />
        </Link>
        <h1 className="text-3xl font-bold text-slate-900">Eliminación de datos</h1>
        <p className="text-sm text-slate-500 mt-2">Konnexa · Instrucciones para eliminar tus datos · Data deletion instructions</p>

        <p className={`${p} mt-6`}>
          Konnexa es una plataforma que usan tiendas en línea para recibir pedidos y atender a sus clientes por WhatsApp, Facebook e Instagram. Aquí explicamos cómo pedir que
          eliminemos tus datos. Más detalle en nuestra{' '}
          <Link href="/privacidad" className="text-[#0A6CF0] underline">
            política de privacidad
          </Link>
          .
        </p>

        <h2 className={h2}>Si tienes una tienda en Konnexa</h2>
        <ol className="list-decimal pl-6 space-y-1">
          <li className={li}>
            Para dejar de compartir tus cuentas de Meta: en Konnexa → <strong>Integraciones</strong>, desconecta WhatsApp, Meta Ads y tus páginas de Facebook e Instagram. Konnexa
            deja de usarlas de inmediato y borra sus claves de acceso.
          </li>
          <li className={li}>
            También puedes quitar el acceso desde Facebook: <strong>Configuración → Seguridad → Apps y sitios web</strong> (o en Meta Business: Integraciones empresariales),
            busca Konnexa y elimínala.
          </li>
          <li className={li}>
            Para eliminar tu tienda y todos sus datos (pedidos, conversaciones, landings, claves conectadas), escríbenos a {channels} desde el correo de tu cuenta, con el asunto
            &quot;Eliminar mi tienda&quot;.
          </li>
        </ol>

        <h2 className={h2}>Si eres cliente de una tienda o le escribiste por WhatsApp, Facebook o Instagram</h2>
        <p className={p}>
          Escríbenos a {channels} con el asunto &quot;Eliminar mis datos&quot; e indica tu nombre, tu número de celular (o tu usuario de Facebook / Instagram) y la tienda a la que
          le compraste o escribiste. También puedes pedírselo directamente a la tienda.
        </p>

        <h2 className={h2}>Qué eliminamos y en cuánto tiempo</h2>
        <ul className="list-disc pl-6 space-y-1">
          <li className={li}>Tus datos de contacto, pedidos, mensajes y conversaciones de WhatsApp, Messenger e Instagram guardados en Konnexa, y las grabaciones de llamadas si las hay.</li>
          <li className={li}>Las claves y tokens de acceso de tus cuentas de Meta y demás integraciones.</li>
          <li className={li}>
            Te confirmamos la solicitud y la completamos en un plazo máximo de <strong>15 días hábiles</strong>, salvo los datos que debamos conservar por obligación legal (por
            ejemplo, facturación).
          </li>
        </ul>

        <h2 className={h2}>English</h2>
        <p className={p}>
          To delete your data from Konnexa: stores can disconnect WhatsApp, Meta Ads and their Facebook / Instagram pages at any time in Konnexa → Integraciones (access tokens are
          deleted right away), or remove the Konnexa app in Facebook Settings → Security → Apps and websites. To delete a store and all its data, or to delete your data as a
          customer of a store, write to {channels} with the subject &quot;Delete my data&quot;, including your name and phone number (or Facebook / Instagram username). We confirm
          the request and complete it within 15 business days, except data we must keep by law.
        </p>

        <h2 className={h2}>Responsable</h2>
        <p className={p}>{opLine ? `${opLine}.` : company}</p>
      </article>
    </main>
  );
}
