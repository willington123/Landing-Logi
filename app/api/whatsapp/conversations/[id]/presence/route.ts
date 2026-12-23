import { NextRequest, NextResponse } from 'next/server';
import { cloudEnabled } from '@/lib/server/db';
import { assertCanSeeChat, touchPresence } from '@/lib/server/crm-store';
import { chatName } from '@/lib/server/who';
import { CHAT_ID_RE } from '@/lib/social';

export const dynamic = 'force-dynamic';

// "I have this chat open / I'm writing". Body: { typing }. Returns who else is on it.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  if (!cloudEnabled()) return NextResponse.json({ success: true, others: [] });
  if (!CHAT_ID_RE.test(params.id)) return NextResponse.json({ success: false, error: 'Conversación no válida.' }, { status: 400 });
  try {
    const { typing } = await req.json().catch(() => ({}));
    const allowed = assertCanSeeChat(params.id);
    const [others] = await Promise.all([touchPresence(params.id, Boolean(typing), chatName, allowed), allowed]);
    return NextResponse.json({ success: true, others });
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message }, { status: [401, 402, 403].includes(e?.status) ? e.status : 500 });
  }
}
