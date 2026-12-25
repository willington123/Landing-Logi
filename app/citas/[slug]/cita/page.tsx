import type { Metadata } from 'next';
import ManageBooking from '@/components/agenda/ManageBooking';

export const dynamic = 'force-dynamic';
// A private link: never in search engines, and the address isn't passed on to other sites.
export const metadata: Metadata = { title: 'Tu cita', robots: { index: false, follow: false }, referrer: 'no-referrer' };

// The customer's own appointment.
export default function Page({ params, searchParams }: { params: { slug: string }; searchParams: { c?: string } }) {
  return <ManageBooking slug={params.slug} token={String(searchParams.c || '')} />;
}
