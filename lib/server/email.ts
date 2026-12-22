// Transactional emails (password reset, welcome, billing notices) through Resend. Server-only.
// Without RESEND_API_KEY nothing is sent and callers fall back (e.g. the admin shares a reset link by WhatsApp).

const env = (k: string) => (process.env[k] || '').trim();

export function emailConfigured() {
  return Boolean(env('RESEND_API_KEY'));
}

export const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export interface EmailMessage {
  to: string | string[];
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
}

// One message, or a list (up to 100, each to its own person). The idempotency key makes a repeated call safe.
export async function postEmail(p: EmailMessage | EmailMessage[], idempotencyKey?: string): Promise<{ ok: boolean; status: number; name: string; message: string }> {
  const full = (m: EmailMessage) => ({
    from: env('EMAIL_FROM') || 'Konnexa <onboarding@resend.dev>',
    ...m,
    to: Array.isArray(m.to) ? m.to : [m.to],
    ...(env('PLATFORM_SUPPORT_EMAIL') ? { reply_to: env('PLATFORM_SUPPORT_EMAIL') } : {}),
  });
  const url = env('EMAIL_API_URL') || 'https://api.resend.com/emails';
  try {
    const res = await fetch(Array.isArray(p) ? `${url}/batch` : url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env('RESEND_API_KEY')}`, ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}) },
      body: JSON.stringify(Array.isArray(p) ? p.map(full) : full(p)),
      signal: AbortSignal.timeout(Array.isArray(p) ? 25000 : 10000),
    });
    if (res.ok) return { ok: true, status: res.status, name: '', message: '' };
    const d = await res.json().catch(() => ({}));
    console.error('Email not sent', res.status, d?.name, d?.message);
    return { ok: false, status: res.status, name: String(d?.name || ''), message: String(d?.message || '') };
  } catch (e: any) {
    console.error('Email not sent', e);
    return { ok: false, status: 0, name: '', message: String(e?.message || e) };
  }
}

export async function sendEmail(p: EmailMessage): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  if (!emailConfigured()) return { ok: false, skipped: true };
  const to = (Array.isArray(p.to) ? p.to : [p.to]).filter(Boolean);
  if (!to.length) return { ok: false, skipped: true };
  const r = await postEmail({ ...p, to });
  return r.ok ? { ok: true } : { ok: false, error: `${r.status || ''} ${r.message || r.name}`.trim() };
}

// Simple branded layout; every dynamic value must already be escaped with esc().
export function emailLayout(p: { title: string; paragraphs: string[]; cta?: { label: string; url: string }; footer?: string }) {
  const btn = p.cta
    ? `<p style="margin:28px 0"><a href="${esc(p.cta.url)}" style="display:inline-block;background:#0A6CF0;background-image:linear-gradient(120deg,#0047C2,#0A6CF0);color:#fff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:10px">${esc(p.cta.label)}</a></p>`
    : '';
  const html = `<!doctype html><html><body style="margin:0;background:#f5f7fa;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a">
<div style="max-width:520px;margin:0 auto;padding:32px 20px">
<p style="font-size:20px;font-weight:800;margin:0 0 20px"><span style="color:#010F2B">Konne</span><span style="color:#0A6CF0">x</span><span style="color:#10C569">a</span></p>
<div style="background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:28px">
<h1 style="font-size:20px;margin:0 0 14px">${p.title}</h1>
${p.paragraphs.map((x) => `<p style="font-size:15px;line-height:1.6;color:#334155;margin:0 0 12px">${x}</p>`).join('\n')}
${btn}
${p.cta ? `<p style="font-size:12px;color:#94a3b8;margin:0">Si el botón no funciona, copia este enlace:<br><span style="word-break:break-all">${esc(p.cta.url)}</span></p>` : ''}
</div>
<p style="font-size:12px;color:#94a3b8;margin:16px 4px 0">${p.footer || 'Recibes este correo por tu cuenta en Konnexa.'}</p>
</div></body></html>`;
  const strip = (s: string) => s.replace(/<br>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  const text = [strip(p.title), '', ...p.paragraphs.map(strip), ...(p.cta ? ['', `${p.cta.label}: ${p.cta.url}`] : [])].join('\n');
  return { html, text };
}
