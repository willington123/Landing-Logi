import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { headers } from 'next/headers';
import PublicLanding from '@/components/landings/PublicLanding';
import LandingPrivacy, { type StoreContact } from '@/components/landings/LandingPrivacy';
import { cloudEnabled, getSettings } from '@/lib/server/db';
import { cachedPublicLanding } from '@/lib/server/landing-public';
import { publicPixels } from '@/lib/server/pixels';
import { runWithOrg } from '@/lib/server/tenant';
import type { LandingPageConfig } from '@/lib/types';

export const dynamic = 'force-dynamic';

async function load(slug: string): Promise<{ landing: LandingPageConfig; orgId: string } | null> {
  if (!cloudEnabled()) return null;
  try {
    const found = await cachedPublicLanding(slug);
    // On a store's own domain, only that store's landings.
    const domainOrg = headers().get('x-kx-domain-org');
    if (found && domainOrg && found.orgId !== domainOrg) return null;
    return found;
  } catch {
    return null;
  }
}

const plain = (t?: string) => (t || '').replace(/\*\*/g, '');

type Props = { params: { slug: string }; searchParams?: Record<string, string | string[] | undefined> };

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const l = (await load(params.slug))?.landing;
  if (!l) return { title: 'Oferta' };
  if (searchParams?.privacidad) return { title: 'Política de privacidad' };
  const title = plain(l.seoTitle) || l.productName;
  const description = plain(l.seoDescription) || plain(l.subheadline);
  const image = l.mainImage?.startsWith('http') ? l.mainImage : undefined;
  return {
    title,
    description,
    openGraph: { title, description, images: image ? [image] : undefined, type: 'website' },
    twitter: { card: 'summary_large_image', title, description, images: image ? [image] : undefined },
  };
}

export default async function PublicLandingPage({ params, searchParams }: Props) {
  const cloud = cloudEnabled();
  const found = await load(params.slug);
  // With the database on, a missing landing is a real 404 (better for Google and ads review).
  if (cloud && !found) notFound();
  // ?privacidad=1 and not a path of its own, so it also opens on the store's own domain (middleware).
  if (found && searchParams?.privacidad) {
    const settings = await runWithOrg(found.orgId, () => getSettings<StoreContact>()).catch(() => null);
    return <LandingPrivacy landing={found.landing} contact={settings} />;
  }
  const pixels = found ? await publicPixels(found.landing, found.orgId).catch(() => undefined) : undefined;
  return <PublicLanding initial={found?.landing || null} slug={params.slug} cloud={cloud} pixels={pixels} />;
}
