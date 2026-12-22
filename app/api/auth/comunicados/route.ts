import { NextRequest, NextResponse } from 'next/server';
import { setNoMail, validStop } from '@/lib/server/platform-mail';

export const dynamic = 'force-dynamic';

const page = (body: string, status = 200) =>
  new NextResponse(
    `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Comunicados de Konnexa</title></head><body style="margin:0;background:#f5f7fa;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#0f172a"><main style="max-width:420px;margin:12vh auto 0;padding:28px;background:#fff;border:1px solid #e2e8f0;border-radius:16px">${body}</main></body></html>`,
    { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Referrer-Policy': 'no-referrer' } },
  );
const h = (t: string) => `<h1 style="font-size:20px;margin:0 0 10px">${t}</h1>`;
const p = (t: string) => `<p style="font-size:15px;line-height:1.6;color:#334155;margin:0 0 16px">${t}</p>`;
const button = (t: string) => `<form method="post"><button style="font:600 15px inherit;font-family:inherit;padding:12px 20px;border:0;border-radius:10px;background:#0A6CF0;color:#fff;cursor:pointer">${t}</button></form>`;
const read = (req: NextRequest) => {
  const uid = req.nextUrl.searchParams.get('u') || '';
  return validStop(uid, req.nextUrl.searchParams.get('s') || '') ? uid : null;
};
const invalid = () => page(h('Este enlace no es válido') + p('Ábrelo de nuevo desde el correo.'), 400);

// The link at the foot of an announcement. Opening it only asks: mail scanners open links by themselves.
export async function GET(req: NextRequest) {
  if (!read(req)) return invalid();
  return page(h('¿Dejar de recibir comunicados?') + p('Seguirás recibiendo los correos de tu cuenta, como los de contraseña y pagos.') + button('No recibir comunicados'));
}

// The button above, or the "unsubscribe" of Gmail and Outlook.
export async function POST(req: NextRequest) {
  const uid = read(req);
  if (!uid) return invalid();
  try {
    await setNoMail(uid, true);
    return page(h('Listo') + p('No te enviaremos más comunicados de Konnexa.'));
  } catch {
    return page(h('No se pudo guardar') + p('Intenta de nuevo en un minuto.') + button('Intentar de nuevo'), 500);
  }
}
