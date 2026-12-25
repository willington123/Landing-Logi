import type { Metadata } from 'next';
import { cache } from 'react';
import BookingPage from '@/components/agenda/BookingPage';
import { cloudEnabled } from '@/lib/server/db';
import { bookingPageInfo, findBookingPage } from '@/lib/server/agenda';

export const dynamic = 'force-dynamic';

const load = cache(async (slug: string) => {
  if (!cloudEnabled()) return null;
  const page = await findBookingPage(slug);
  return page ? bookingPageInfo(page) : null;
});

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const b = (await load(params.slug).catch(() => null))?.business;
  if (!b) return { title: 'Reserva tu cita' };
  const title = `Reserva tu cita · ${b.name}`;
  const description = b.intro || 'Elige el servicio, el día y la hora. Te confirmamos por WhatsApp.';
  const image = b.cover || b.logo;
  return { title, description, openGraph: { title, description, type: 'website', ...(image ? { images: [image] } : {}) } };
}

// Public booking page of a business with appointments.
export default async function Page({ params }: { params: { slug: string } }) {
  const info = await load(params.slug).catch((e) => {
    console.error('Página de reservas', e);
    return undefined;
  });
  if (!info)
    return (
      <main className="min-h-screen flex items-center justify-center p-6 text-center text-slate-600">
        {info === null ? 'Esta página de reservas no existe o está apagada.' : 'No pudimos cargar la página. Inténtalo de nuevo en un momento.'}
      </main>
    );
  return <BookingPage slug={params.slug} info={info} />;
}
