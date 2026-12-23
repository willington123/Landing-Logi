import { NextRequest, NextResponse } from 'next/server';
import { cloudEnabled } from '@/lib/server/db';
import { countVisit } from '@/lib/server/landing-public';
import { maybeRunScheduled } from '@/lib/server/scheduled';
import { VSL_EVENTS, type VslEvent } from '@/lib/vsl';

export const dynamic = 'force-dynamic';

// Public: counts one visit to a landing (the page sends it once per browser session).
// With { vsl: 'view' | 'shown' | 'click' } it counts the sales video stats instead.
export async function POST(req: NextRequest) {
  if (!cloudEnabled()) return NextResponse.json({ success: false }, { status: 503 });
  try {
    const { landingId, vsl } = await req.json();
    const id = String(landingId || '').slice(0, 120);
    if (vsl !== undefined) {
      const field = Object.prototype.hasOwnProperty.call(VSL_EVENTS, vsl) ? VSL_EVENTS[vsl as VslEvent] : null;
      if (!field) return NextResponse.json({ success: false }, { status: 400 });
      await countVisit(id, field);
      return NextResponse.json({ success: true });
    }
    await countVisit(id, 'visit');
    // Backup for the scheduled task: visits also check pending work (at most every few minutes).
    // The landing doesn't wait for this response, so the visitor never notices.
    await maybeRunScheduled(req.nextUrl.origin, 'visita');
    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ success: false }, { status: 500 });
  }
}
