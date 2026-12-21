import { NextRequest } from 'next/server';
import { getAllMedia, removeAudio, saveAudio, saveImages, saveTranscript, saveVideos, transcribeSaved, videoUploadLink } from '@/lib/server/product-media';
import { getProducts, sellables } from '@/lib/server/products';
import { productGroups } from '@/lib/products';
import { Forbidden, requireManager } from '@/lib/server/integrations-api';
import { currentOrgId } from '@/lib/server/tenant';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const handle = (e: any) => (e instanceof Forbidden ? fail(e.message, 403) : e?.userFacing ? fail(e.message, 400) : failFrom(e));

// Every product that can be sold (landings + WhatsApp products) with its photos and voice note.
export async function GET() {
  try {
    await currentOrgId();
    const [list, media, catalog] = await Promise.all([sellables(), getAllMedia(), getProducts().catch(() => [])]);
    // "Same product" ones use their main product's material (inheritsFrom = its name) unless they have their own.
    const { mainOf } = productGroups(catalog);
    const nameOf = (id: string) => list.find((l) => l.id === id)?.productName || catalog.find((p) => p.id === id)?.name || '';
    return ok({
      products: list.map((l) => {
        const main = mainOf.get(l.id);
        const own = media[l.id];
        const inherits = Boolean(main && !own && media[main]);
        return {
          id: l.id,
          name: l.productName || l.title,
          kind: l.kind === 'product' ? 'product' : 'landing',
          image: l.mainImage || null,
          media: (inherits ? media[main!] : own) || { images: [], audio: null, videos: [] },
          ...(main ? { sameAs: main, mainName: nameOf(main) } : {}),
          ...(inherits ? { inherits: true } : {}),
        };
      }),
    });
  } catch (e) {
    return handle(e);
  }
}

// { productId, images: [{ url | dataURL, name, caption }] } · { productId, videoUpload: { mime, size } } → upload link ·
// { productId, videos: [{ url | path, name, caption }] } · { productId, audio: dataURL } · { productId, transcribe: true } · { productId, transcript }
export async function POST(req: NextRequest) {
  try {
    await requireManager();
    const b = await req.json().catch(() => ({}));
    const productId = String(b.productId || '');
    if (!(await sellables()).some((l) => l.id === productId)) return fail('Producto no encontrado.', 404);
    const org = await currentOrgId();
    if (b.videoUpload) return ok(await videoUploadLink(org, productId, String(b.videoUpload.mime || ''), Number(b.videoUpload.size) || 0));
    if (Array.isArray(b.videos)) return ok({ videos: await saveVideos(org, productId, b.videos) });
    if (Array.isArray(b.images)) return ok({ images: await saveImages(productId, b.images) });
    if (typeof b.audio === 'string') return ok({ media: await saveAudio(productId, b.audio) });
    if (b.transcribe) return ok({ transcript: await transcribeSaved(productId) });
    if (typeof b.transcript === 'string') {
      await saveTranscript(productId, b.transcript);
      return ok();
    }
    return fail('Nada que guardar.', 400);
  } catch (e) {
    return handle(e);
  }
}

// ?productId=… removes the voice note
export async function DELETE(req: NextRequest) {
  try {
    await requireManager();
    await removeAudio(String(req.nextUrl.searchParams.get('productId') || ''));
    return ok();
  } catch (e) {
    return handle(e);
  }
}
