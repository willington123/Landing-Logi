import { platformOperator } from '@/lib/platform';
import type { LandingPageConfig } from '@/lib/types';

export interface StoreContact {
  storeName?: string;
  supportPhone?: string;
  supportEmail?: string;
}

// Privacy policy of a store, linked at the foot of its landings (?privacidad=1). Facebook and TikTok ask for one when a
// page takes personal data. It describes what the order form really does.
export default function LandingPrivacy({ landing, contact }: { landing: LandingPageConfig; contact: StoreContact | null }) {
  const store = contact?.storeName?.trim() || landing.sales?.brandName?.trim() || landing.productName;
  const operator = platformOperator().name;
  const phone = (landing.whatsappNumber || contact?.supportPhone || '').trim();
  const digits = phone.replace(/\D/g, '');
  const email = contact?.supportEmail?.trim();
  const colombia = !landing.country || landing.country === 'Colombia';
  const h2 = 'text-lg font-semibold text-slate-900 mt-7 mb-2';
  const p = 'text-[15px] leading-relaxed text-slate-700';
  const list = `list-disc pl-6 space-y-1 ${p}`;
  return (
    <main className="min-h-screen bg-white">
      <article className="max-w-2xl mx-auto px-5 py-10">
        <a href="?" className="text-sm font-semibold text-slate-600 underline underline-offset-2">
          Volver a la oferta
        </a>
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 mt-6">Política de privacidad</h1>
        <p className={`${p} mt-3`}>
          {store} es responsable de los datos que escribes en esta página. Aquí te contamos qué datos pedimos, para qué los usamos y cómo puedes pedir que los corrijamos o
          los borremos.
        </p>

        <h2 className={h2}>Qué datos recibimos</h2>
        <ul className={list}>
          <li>Los que escribes al pedir: nombre, celular, departamento o estado, ciudad, dirección de entrega y notas.</li>
          <li>El producto, la cantidad y el valor de tu pedido.</li>
          <li>Datos técnicos de la visita: dirección IP, navegador, cookies y el anuncio que te trajo.</li>
          <li>Los mensajes o llamadas que tengas con nosotros sobre tu pedido.</li>
        </ul>

        <h2 className={h2}>Para qué los usamos</h2>
        <ul className={list}>
          <li>Confirmar tu pedido por WhatsApp o por llamada, enviarlo y cobrarlo al entregarlo.</li>
          <li>Atender cambios, garantías y reclamos.</li>
          <li>Medir nuestros anuncios y mostrarlos a personas que puedan estar interesadas.</li>
        </ul>

        <h2 className={h2}>Con quién los compartimos</h2>
        <ul className={list}>
          <li>Con la transportadora y las empresas que preparan y despachan tu pedido.</li>
          <li>Con Konnexa{operator && operator !== 'Konnexa' ? ` (${operator})` : ''}, la plataforma de esta tienda, y con los proveedores que usa para guardar la información, enviar mensajes y hacer llamadas.</li>
          <li>Con Meta (Facebook, Instagram y WhatsApp) y TikTok, para medir los anuncios. Tu nombre, celular y ciudad se les envían cifrados, no como texto legible.</li>
        </ul>
        <p className={`${p} mt-2`}>No vendemos tus datos. Algunas de estas empresas pueden guardarlos en otros países.</p>

        <h2 className={h2}>Tus derechos</h2>
        <p className={p}>
          Puedes pedir en cualquier momento que te digamos qué datos tuyos tenemos, que los corrijamos o que los borremos, y retirar tu autorización.
          {colombia && ' En Colombia estos derechos están en la Ley 1581 de 2012, y puedes presentar una queja ante la Superintendencia de Industria y Comercio.'} Al enviar el
          formulario autorizas que usemos tus datos para lo que dice esta página.
        </p>

        <h2 id="contacto" className={h2}>
          Contacto
        </h2>
        <p className={p}>{store}</p>
        {digits && (
          <p className={p}>
            WhatsApp:{' '}
            <a href={`https://wa.me/${digits}`} className="underline underline-offset-2">
              {phone}
            </a>
          </p>
        )}
        {email && (
          <p className={p}>
            Correo:{' '}
            <a href={`mailto:${email}`} className="underline underline-offset-2">
              {email}
            </a>
          </p>
        )}
      </article>
    </main>
  );
}
