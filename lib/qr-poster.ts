// Draws the booking page's QR ready to print or share, with the business's logo, color and cover photo (browser canvas).
import QRCode from 'qrcode';

export type QrFormat = 'poster' | 'story' | 'square' | 'code';
export type QrStyle = 'color' | 'light' | 'photo';
export const QR_SIZE: Record<QrFormat, [number, number]> = { poster: [2550, 3300], story: [1080, 1920], square: [1080, 1080], code: [1200, 1200] };

export interface QrDesign {
  url: string;
  format: QrFormat;
  style: QrStyle;
  color: string; // #RRGGBB
  name: string;
  headline: string;
  logo: HTMLImageElement | null;
  cover: HTMLImageElement | null;
  font: string;
}

// Loaded with CORS so the canvas can still be saved. Null if the photo can't be read that way.
export function loadImage(url: string): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  return new Promise((done) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => done(img);
    img.onerror = () => done(null);
    img.src = `${url}${url.includes('?') ? '&' : '?'}qr=1`; // not the copy the page already keeps, which has no CORS headers
  });
}

const luminance = (color: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const INK = '#0f172a';

type Ctx = CanvasRenderingContext2D;
function rounded(c: Ctx, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
function photo(c: Ctx, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const k = Math.max(w / img.width, h / img.height);
  c.drawImage(img, x + (w - img.width * k) / 2, y + (h - img.height * k) / 2, img.width * k, img.height * k);
}
function logoTile(c: Ctx, img: HTMLImageElement, x: number, y: number, size: number) {
  c.save();
  rounded(c, x, y, size, size, size * 0.24);
  c.clip();
  photo(c, img, x, y, size, size);
  c.restore();
}

// Joined shapes with round ends (separate dots look nice but some readers miss them); the logo sits in the middle (level H still reads with that part covered).
function drawCode(c: Ctx, url: string, x: number, y: number, size: number, color: string, logo: HTMLImageElement | null) {
  const { modules } = QRCode.create(url, { errorCorrectionLevel: logo ? 'H' : 'Q' });
  const n = modules.size;
  const u = size / n;
  const hole = logo ? Math.ceil(n * 0.22) + ((n - Math.ceil(n * 0.22)) % 2) : 0;
  const from = (n - hole) / 2;
  const dark = (row: number, col: number) => {
    if (row < 0 || col < 0 || row >= n || col >= n) return false;
    if (row >= from && row < from + hole && col >= from && col < from + hole) return false;
    return Boolean(modules.get(row, col));
  };
  c.fillStyle = color;
  c.beginPath();
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      const eye = (row < 7 && (col < 7 || col >= n - 7)) || (row >= n - 7 && col < 7);
      if (eye || !dark(row, col)) continue;
      const [t, b, l, r] = [dark(row - 1, col), dark(row + 1, col), dark(row, col - 1), dark(row, col + 1)];
      const o = u * 0.02; // overlap, so no hairline shows between neighbours
      const [x0, y0, x1, y1] = [x + col * u - (l ? o : 0), y + row * u - (t ? o : 0), x + (col + 1) * u + (r ? o : 0), y + (row + 1) * u + (b ? o : 0)];
      const k = u * 0.42;
      const [tl, tr, br, bl] = [t || l ? 0 : k, t || r ? 0 : k, b || r ? 0 : k, b || l ? 0 : k];
      c.moveTo(x0 + tl, y0);
      c.lineTo(x1 - tr, y0);
      c.quadraticCurveTo(x1, y0, x1, y0 + tr);
      c.lineTo(x1, y1 - br);
      c.quadraticCurveTo(x1, y1, x1 - br, y1);
      c.lineTo(x0 + bl, y1);
      c.quadraticCurveTo(x0, y1, x0, y1 - bl);
      c.lineTo(x0, y0 + tl);
      c.quadraticCurveTo(x0, y0, x0 + tl, y0);
      c.closePath();
    }
  }
  c.fill();
  // The three big squares stay almost square: with rounder corners, stricter readers stop finding the code.
  for (const [ex, ey] of [[0, 0], [n - 7, 0], [0, n - 7]]) {
    const px = x + ex * u;
    const py = y + ey * u;
    c.fillStyle = color;
    rounded(c, px, py, 7 * u, 7 * u, 0.5 * u);
    c.fill();
    c.fillStyle = '#ffffff';
    c.fillRect(px + u, py + u, 5 * u, 5 * u);
    c.fillStyle = color;
    rounded(c, px + 2 * u, py + 2 * u, 3 * u, 3 * u, 0.6 * u);
    c.fill();
  }
  if (logo) logoTile(c, logo, x + (from + 0.5) * u, y + (from + 0.5) * u, (hole - 1) * u);
}

// One line if it stays reasonably big; otherwise two lines of similar length.
function fit(c: Ctx, text: string, width: number, big: number, weight: number, font: string, maxLines = 2): { size: number; lines: string[] } {
  const words = text.trim().split(/\s+/);
  c.font = `${weight} 100px ${font}`;
  const at = (t: string) => c.measureText(t).width / 100;
  const one = Math.min(big, width / Math.max(at(words.join(' ')), 0.1));
  if (maxLines === 1 || words.length === 1 || one >= big * 0.62) return { size: one, lines: [words.join(' ')] };
  const splits = words.slice(1).map((_, i) => [words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' ')]);
  const best = splits.reduce((a, b) => (Math.max(...b.map(at)) < Math.max(...a.map(at)) ? b : a));
  return { size: Math.min(big, width / Math.max(...best.map(at))), lines: best };
}

export function drawQr(canvas: HTMLCanvasElement, d: QrDesign) {
  const [W, H] = QR_SIZE[d.format];
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d')!;
  const light = luminance(d.color);
  const codeColor = light > 0.18 ? INK : d.color; // a pale color on white doesn't scan
  const onColor = light > 0.4 ? INK : '#ffffff';
  c.fillStyle = '#ffffff';
  c.fillRect(0, 0, W, H);
  if (d.format === 'code') return drawCode(c, d.url, W * 0.09, W * 0.09, W * 0.82, codeColor, d.logo);

  const square = d.format === 'square';
  const style = d.style === 'photo' && !d.cover ? 'color' : d.style;
  const wide = W * 0.84;
  const name = fit(c, d.name, wide, W * (square ? 0.085 : 0.12), 800, d.font);
  const head = fit(c, d.headline, wide, W * (square ? 0.05 : 0.066), 600, d.font);
  const hint = W * (square ? 0.028 : 0.034);
  const gap = W * (square ? 0.03 : 0.05);
  const block = (t: { size: number; lines: string[] }) => t.lines.length * t.size * 1.14;
  // What the texts leave free is for the code.
  const top = block(name) + (d.headline.trim() ? gap * 0.4 + block(head) : 0);
  const bottom = gap + hint * 2.9;
  const margin = W * (square ? 0.055 : 0.085);
  const panel = Math.min(W * (square ? 0.64 : 0.8), H - margin * 2 - top - gap - bottom);
  const spare = Math.max(0, H - margin * 2 - top - gap - panel - bottom);
  let y = margin + spare / 2;
  const panelY = y + top + gap;

  let ink = onColor;
  let footInk = onColor;
  if (style === 'photo') {
    photo(c, d.cover!, 0, 0, W, H);
    const shade = c.createLinearGradient(0, 0, 0, H);
    shade.addColorStop(0, 'rgba(8,12,20,.78)');
    shade.addColorStop(0.5, 'rgba(8,12,20,.5)');
    shade.addColorStop(1, 'rgba(8,12,20,.82)');
    c.fillStyle = shade;
    c.fillRect(0, 0, W, H);
    ink = footInk = '#ffffff';
  } else {
    c.fillStyle = d.color;
    if (style === 'color') c.fillRect(0, 0, W, H);
    else {
      // Color above, white below; the code sits on the border.
      const cut = panelY + panel * 0.5;
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(W, 0);
      c.lineTo(W, cut - W * 0.07);
      c.quadraticCurveTo(W / 2, cut + W * 0.07, 0, cut - W * 0.07);
      c.closePath();
      c.fill();
      footInk = INK;
    }
  }

  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const write = (t: { size: number; lines: string[] }, weight: number) => {
    c.font = `${weight} ${t.size}px ${d.font}`;
    c.fillStyle = ink;
    for (const line of t.lines) {
      c.fillText(line, W / 2, y + t.size * 0.57);
      y += t.size * 1.14;
    }
  };
  write(name, 800);
  if (d.headline.trim()) {
    y += gap * 0.4;
    write(head, 600);
  }

  const px = (W - panel) / 2;
  c.save();
  c.shadowColor = 'rgba(8,12,20,.22)';
  c.shadowBlur = W * 0.04;
  c.shadowOffsetY = W * 0.012;
  c.fillStyle = '#ffffff';
  rounded(c, px, panelY, panel, panel, panel * 0.08);
  c.fill();
  c.restore();
  // The white margin around a code is part of it: without it some phones don't read it.
  drawCode(c, d.url, px + panel * 0.1, panelY + panel * 0.1, panel * 0.8, codeColor, d.logo);

  y = panelY + panel + gap;
  c.fillStyle = footInk;
  c.font = `600 ${hint}px ${d.font}`;
  c.fillText('Apunta la cámara de tu celular al código', W / 2, y + hint * 0.6);
  const link = fit(c, d.url.replace(/^https?:\/\//, '').replace(/\?.*$/, ''), wide, hint * 0.92, 500, d.font, 1);
  c.font = `500 ${link.size}px ${d.font}`;
  c.fillText(link.lines[0], W / 2, y + hint * 2.2);
}
