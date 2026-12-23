import { NextRequest } from 'next/server';
import { requireManager } from '@/lib/server/integrations-api';
import { uploadPublicImage } from '@/lib/server/db';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

// The photo on top of the message. Body: { image: data URL } (the panel sends it as JPG)
export async function POST(req: NextRequest) {
  try {
    const org = await requireManager('hacer envíos masivos');
    const { image } = await req.json().catch(() => ({}));
    if (typeof image !== 'string' || !/^data:image\/(jpeg|png);/.test(image)) return fail('Elige una imagen JPG o PNG.');
    return ok({ url: await uploadPublicImage(`envios/${org}`, image) });
  } catch (e: any) {
    return e?.userFacing ? fail(e.message) : failFrom(e);
  }
}
