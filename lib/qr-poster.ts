// Draws the booking page's QR ready to print or share, with the look of the type of business (browser canvas), and its PDF and SVG files.
import QRCode from 'qrcode';
import { contrast, iconPaths, luminance, mix, type BookingLook, type IconId, type Palette } from '@/lib/booking-looks';

export type QrFormat = 'poster' | 'story' | 'square' | 'card' | 'sticker' | 'code';
export type QrStyle = 'art' | 'color' | 'light' | 'shapes' | 'icons' | 'band' | 'frame' | 'photo';
export type QrDots = 'soft' | 'round' | 'square';
export const QR_SIZE: Record<QrFormat, [number, number]> = { poster: [2550, 3300], story: [1080, 1920], square: [1080, 1080], card: [2126, 1300], sticker: [1890, 1890], code: [1200, 1200] };

export interface QrFont {
  family: string;
  italic?: boolean;
}
export interface QrDesign {
  url: string;
  format: QrFormat;
  style: QrStyle;
  dots: QrDots;
  look: BookingLook;
  palette: Palette;
  name: string;
  headline: string;
  logo: HTMLImageElement | null;
  photo: HTMLImageElement | null;
  art: HTMLImageElement | null; // look.art, loaded
  title: QrFont; // name and headline
  font: string; // small print
}

// The store's own color as a palette.
export const ownPalette = (color: string): Palette => ({ bg: color, a: mix(color, '#ffffff', 0.78), b: mix(color, '#000000', 0.35), c: mix(color, '#ffffff', 0.45) });

// Loaded with CORS so the canvas can still be saved. Null if the photo can't be read that way.
export function loadImage(url: string): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  return new Promise((done) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => done(img);
    img.onerror = () => done(null);
    // Not the copy the page already keeps, which has no CORS headers. A photo picked from the device is read as is.
    img.src = /^(blob|data):/.test(url) ? url : `${url}${url.includes('?') ? '&' : '?'}qr=1`;
  });
}

const INK = '#0f172a';
const on = (bg: string) => (luminance(bg) > 0.35 ? INK : '#ffffff');
// A pale color on white doesn't scan.
const codeColor = (p: Palette) => [p.bg, p.a, p.b, p.c].find((x) => contrast(x, '#ffffff') > 5.5) || INK;

type Ctx = CanvasRenderingContext2D;
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
function rounded(c: Ctx, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
const disc = (c: Ctx, x: number, y: number, r: number, color: string) => {
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
};
function photo(c: Ctx, img: HTMLImageElement, { x, y, w, h }: Box) {
  const k = Math.max(w / img.width, h / img.height);
  c.save();
  c.beginPath();
  c.rect(x, y, w, h);
  c.clip();
  c.drawImage(img, x + (w - img.width * k) / 2, y + (h - img.height * k) / 2, img.width * k, img.height * k);
  c.restore();
}
function icon(c: Ctx, id: IconId, x: number, y: number, size: number, color: string, turn = 0, width = 1.7) {
  c.save();
  c.translate(x + size / 2, y + size / 2);
  c.rotate((turn * Math.PI) / 180);
  c.scale(size / 24, size / 24);
  c.translate(-12, -12);
  c.strokeStyle = color;
  c.lineWidth = width;
  c.lineCap = c.lineJoin = 'round';
  for (const d of iconPaths(id)) c.stroke(new Path2D(d));
  c.restore();
}

// ---------- the code ----------

const rr = (x: number, y: number, s: number, r: number) => `M${x + r} ${y}h${s - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${s - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - s}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - s}a${r} ${r} 0 0 1 ${r} ${-r}Z`;

// SVG paths with one unit per module. The logo sits in the middle (level H still reads with that part covered).
function codePaths(url: string, dots: QrDots, logo: boolean) {
  const { modules } = QRCode.create(url, { errorCorrectionLevel: logo ? 'H' : 'Q' });
  const n = modules.size;
  const hole = logo ? Math.ceil(n * 0.22) + ((n - Math.ceil(n * 0.22)) % 2) : 0;
  const from = (n - hole) / 2;
  const dark = (row: number, col: number) => {
    if (row < 0 || col < 0 || row >= n || col >= n) return false;
    if (row >= from && row < from + hole && col >= from && col < from + hole) return false;
    return Boolean(modules.get(row, col));
  };
  let data = '';
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      const eye = (row < 7 && (col < 7 || col >= n - 7)) || (row >= n - 7 && col < 7);
      if (eye || !dark(row, col)) continue;
      if (dots === 'round') {
        data += rr(col - 0.05, row - 0.05, 1.1, 0.55); // touching each other: smaller dots look nice but some readers miss them
        continue;
      }
      const [t, b, l, r] = [dark(row - 1, col), dark(row + 1, col), dark(row, col - 1), dark(row, col + 1)];
      const o = 0.02; // overlap, so no hairline shows between neighbours
      const [x0, y0, x1, y1] = [col - (l ? o : 0), row - (t ? o : 0), col + 1 + (r ? o : 0), row + 1 + (b ? o : 0)];
      const k = dots === 'square' ? 0 : 0.42;
      const [tl, tr, br, bl] = [t || l ? 0 : k, t || r ? 0 : k, b || r ? 0 : k, b || l ? 0 : k];
      data += `M${x0 + tl} ${y0}L${x1 - tr} ${y0}Q${x1} ${y0} ${x1} ${y0 + tr}L${x1} ${y1 - br}Q${x1} ${y1} ${x1 - br} ${y1}L${x0 + bl} ${y1}Q${x0} ${y1} ${x0} ${y1 - bl}L${x0} ${y0 + tl}Q${x0} ${y0} ${x0 + tl} ${y0}Z`;
    }
  }
  // The three big squares stay almost square: with rounder corners, stricter readers stop finding the code.
  const [out, inner] = dots === 'square' ? [0, 0] : [0.5, 0.6];
  const eyes = [[0, 0], [n - 7, 0], [0, n - 7]].map(([x, y]) => `${rr(x, y, 7, out)}M${x + 1} ${y + 1}h5v5h-5Z${rr(x + 2, y + 2, 3, inner)}`).join('');
  return { n, data, eyes, logo: { at: from + 0.5, size: hole - 1 } };
}

function drawCode(c: Ctx, d: QrDesign, x: number, y: number, size: number, color = codeColor(d.palette)) {
  const p = codePaths(d.url, d.dots, Boolean(d.logo));
  c.save();
  c.translate(x, y);
  c.scale(size / p.n, size / p.n);
  c.fillStyle = color;
  c.fill(new Path2D(p.data));
  c.fill(new Path2D(p.eyes), 'evenodd');
  if (d.logo) {
    rounded(c, p.logo.at, p.logo.at, p.logo.size, p.logo.size, p.logo.size * 0.24);
    c.clip();
    photo(c, d.logo, { x: p.logo.at, y: p.logo.at, w: p.logo.size, h: p.logo.size });
  }
  c.restore();
}
// The white margin around a code is part of it: without it some phones don't read it.
function drawPanel(c: Ctx, d: QrDesign, x: number, y: number, size: number, shadow = true) {
  c.save();
  if (shadow) {
    c.shadowColor = 'rgba(8,12,20,.22)';
    c.shadowBlur = size * 0.05;
    c.shadowOffsetY = size * 0.015;
  }
  c.fillStyle = '#ffffff';
  rounded(c, x, y, size, size, size * 0.08);
  c.fill();
  c.restore();
  drawCode(c, d, x + size * 0.1, y + size * 0.1, size * 0.8);
}

// ---------- decoration ----------

// Blocks of flat geometry with the business's icons in between, never two neighbours of the same color.
function tiles(c: Ctx, d: QrDesign, { x, y, w, h }: Box, cols: number, seed = 0) {
  const p = d.palette;
  const t = w / cols;
  const rows = Math.ceil(h / t - 0.01);
  const colors = [p.a, p.b, p.c, mix(p.bg, on(p.bg), 0.14)];
  c.save();
  c.beginPath();
  c.rect(x, y, w, h);
  c.clip();
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const i = row * 3 + col + seed;
      const back = colors[(i + row) % 4];
      const front = colors[(i + row + 1 + (i % 2)) % 4];
      const [tx, ty] = [x + col * t, y + row * t];
      c.fillStyle = back;
      c.fillRect(tx, ty, t + 1, t + 1);
      const kind = i % 7;
      c.save();
      c.beginPath();
      c.rect(tx, ty, t, t);
      c.clip();
      if (kind === 0 || kind === 4) icon(c, d.look.icons[(i + (kind ? 2 : 0) + row) % d.look.icons.length], tx + t * 0.2, ty + t * 0.2, t * 0.6, on(back));
      else if (kind === 1) disc(c, tx, ty + t, t, front);
      else if (kind === 2) {
        c.fillStyle = front;
        for (let k = -1; k < 4; k++) {
          c.beginPath();
          c.moveTo(tx + (k * t) / 2, ty + t);
          c.lineTo(tx + ((k + 2) * t) / 2, ty);
          c.lineTo(tx + ((k + 2.5) * t) / 2, ty);
          c.lineTo(tx + ((k + 0.5) * t) / 2, ty + t);
          c.fill();
        }
      } else if (kind === 3) {
        disc(c, tx + t, ty + t / 2, t / 2, front);
        disc(c, tx, ty + t / 2, t / 2, front);
      } else if (kind === 5) {
        for (let k = 0; k < 16; k++) disc(c, tx + t * (0.2 + (k % 4) * 0.2), ty + t * (0.2 + Math.floor(k / 4) * 0.2), t * 0.05, on(back));
      } else {
        disc(c, tx + t, ty, t, front);
        disc(c, tx + t, ty, t * 0.62, back);
        disc(c, tx + t, ty, t * 0.28, front);
      }
      c.restore();
    }
  }
  c.restore();
}
// The business's icons scattered over the whole background.
function scatter(c: Ctx, d: QrDesign, W: number, H: number, unit: number, alpha: number) {
  c.save();
  c.globalAlpha = alpha;
  const step = unit * 0.2;
  for (let row = 0; row * step < H + step; row++) {
    for (let col = 0; col * step < W + step; col++) {
      const i = row * 2 + col;
      icon(c, d.look.icons[(i + (row % 2)) % d.look.icons.length], col * step - (row % 2 ? step / 2 : 0) + step * 0.12, row * step - step * 0.35, step * 0.5, on(d.palette.bg), ((i * 37) % 50) - 25);
    }
  }
  c.restore();
}
function shade(c: Ctx, { x, y, w, h }: Box, [top, middle, bottom]: number[]) {
  const g = c.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, `rgba(8,12,20,${top})`);
  g.addColorStop(0.5, `rgba(8,12,20,${middle})`);
  g.addColorStop(1, `rgba(8,12,20,${bottom})`);
  c.fillStyle = g;
  c.fillRect(x, y, w, h);
}
// The photo with loose shapes behind it. Without a photo, the business's icon takes its place.
function framed(c: Ctx, d: QrDesign, { x, y, w, h }: Box) {
  const p = d.palette;
  const s = Math.min(w, h);
  disc(c, x + s * 0.16, y + s * 0.26, s * 0.26, p.c);
  c.save();
  c.translate(x + w - s * 0.2, y + h - s * 0.24);
  c.rotate(-0.28);
  c.fillStyle = p.a;
  c.fillRect(-s * 0.3, -s * 0.24, s * 0.52, s * 0.46);
  c.restore();
  const dot = on(p.bg);
  for (let i = 0; i < 20; i++) disc(c, x + w - s * 0.26 + (i % 5) * s * 0.055, y + s * 0.05 + Math.floor(i / 5) * s * 0.055, s * 0.012, dot);
  c.lineWidth = s * 0.03;
  c.lineCap = 'round';
  c.strokeStyle = mix(p.bg, dot, 0.55);
  c.beginPath();
  c.arc(x + s * 0.17, y + h - s * 0.15, s * 0.13, Math.PI * 0.4, Math.PI * 1.5);
  c.stroke();
  const f = { x: x + w * 0.1, y: y + h * 0.06, w: w * 0.8, h: h * 0.88 };
  const [big, small] = [Math.min(f.w, f.h) * 0.48, Math.min(f.w, f.h) * 0.12];
  c.save();
  c.beginPath();
  c.moveTo(f.x + big, f.y);
  c.arcTo(f.x + f.w, f.y, f.x + f.w, f.y + f.h, small);
  c.arcTo(f.x + f.w, f.y + f.h, f.x, f.y + f.h, big);
  c.arcTo(f.x, f.y + f.h, f.x, f.y, small);
  c.arcTo(f.x, f.y, f.x + f.w, f.y, big);
  c.closePath();
  c.clip();
  hero(c, d, f);
  c.restore();
}
// A photo, or blocks with the business's icons if there is none.
function hero(c: Ctx, d: QrDesign, box: Box) {
  if (d.photo) return photo(c, d.photo, box);
  const p = d.palette;
  const size = Math.min(box.w, box.h) * 0.62;
  const back = contrast(p.b, p.bg) > contrast(p.a, p.bg) ? p.b : p.a;
  c.fillStyle = back;
  c.fillRect(box.x, box.y, box.w, box.h);
  disc(c, box.x + box.w / 2, box.y + box.h / 2, size * 0.72, back === p.b ? p.a : p.b);
  icon(c, d.look.icons[0], box.x + (box.w - size * 0.8) / 2, box.y + (box.h - size * 0.8) / 2, size * 0.8, on(back === p.b ? p.a : p.b), 0, 1.5);
}

// ---------- text ----------

interface Fitted {
  size: number;
  lines: string[];
  css: string; // font without the size
}
const fontOf = (css: string, size: number) => css.replace('§', `${size}px`);
// One line if it stays reasonably big; otherwise the split in two or three lines that lets it be biggest.
function fit(c: Ctx, text: string, width: number, big: number, css: string, maxLines = 3): Fitted {
  const words = text.trim().split(/\s+/);
  c.font = fontOf(css, 100);
  const at = (t: string) => Math.max(c.measureText(t).width / 100, 0.1);
  let best = { size: Math.min(big, width / at(words.join(' '))), lines: [words.join(' ')] };
  const splits: string[][] = [];
  for (let i = 1; i < words.length; i++) {
    splits.push([words.slice(0, i).join(' '), words.slice(i).join(' ')]);
    for (let j = i + 1; j < words.length; j++) splits.push([words.slice(0, i).join(' '), words.slice(i, j).join(' '), words.slice(j).join(' ')]);
  }
  for (const n of [2, 3]) {
    if (n > maxLines || best.size >= big * 0.62) break;
    for (const lines of splits.filter((s) => s.length === n)) {
      const size = Math.min(big, width / Math.max(...lines.map(at)));
      if (size > best.size * 1.01) best = { size, lines };
    }
  }
  return { ...best, css };
}

type Part = 'name' | 'head' | 'panel' | 'foot';
interface Placed {
  part: Part;
  y: number;
  h: number;
  text?: Fitted;
}
// Places the texts and the code in a column. What the texts leave free is for the code.
function column(c: Ctx, d: QrDesign, area: Box, order: Part[], unit: number, maxPanel: number, bigName = 0.12): Placed[] {
  const title = `${d.title.italic ? 'italic ' : ''}800 § ${d.title.family}`;
  const say = (t: string) => (d.look.upper ? t.toUpperCase() : t);
  const gap = unit * 0.045;
  const texts: Partial<Record<Part, Fitted>> = {
    name: fit(c, say(d.name), area.w, unit * bigName, title),
    ...(d.headline.trim() ? { head: fit(c, say(d.headline), area.w, unit * 0.066, title.replace('800', d.look.id === 'simple' ? '600' : '700')) } : {}),
  };
  const parts: Placed[] = order
    .filter((p) => p === 'panel' || p === 'foot' || texts[p])
    .map((part) => ({ part, y: 0, h: part === 'panel' ? 0 : part === 'foot' ? unit * 0.099 : texts[part]!.lines.length * texts[part]!.size * 1.12, text: texts[part] }));
  const space = (a: Placed, b: Placed) => (a.part !== 'panel' && b.part !== 'panel' ? gap * 0.45 : gap);
  const gaps = parts.slice(1).reduce((sum, p, i) => sum + space(parts[i], p), 0);
  const rest = parts.reduce((sum, p) => sum + p.h, 0) + gaps;
  const panel = parts.find((p) => p.part === 'panel');
  if (panel) panel.h = Math.max(0, Math.min(maxPanel, area.w, area.h - rest));
  let y = area.y + Math.max(0, area.h - rest - (panel?.h || 0)) / 2;
  parts.forEach((p, i) => {
    if (i) y += space(parts[i - 1], p);
    p.y = y;
    y += p.h;
  });
  return parts;
}
function paint(c: Ctx, d: QrDesign, area: Box, parts: Placed[], unit: number, ink: string, footInk = ink) {
  const cx = area.x + area.w / 2;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  for (const p of parts) {
    if (p.part === 'panel') drawPanel(c, d, cx - p.h / 2, p.y, p.h);
    else if (p.text) {
      c.fillStyle = ink;
      c.font = fontOf(p.text.css, p.text.size);
      p.text.lines.forEach((line, i) => c.fillText(line, cx, p.y + p.text!.size * (0.58 + i * 1.12)));
    } else {
      const size = unit * 0.034;
      c.fillStyle = footInk;
      const how = fit(c, 'Apunta la cámara de tu celular al código', area.w, size, `600 § ${d.font}`, 1);
      c.font = fontOf(how.css, how.size);
      c.fillText(how.lines[0], cx, p.y + size * 0.6);
      const link = fit(c, d.url.replace(/^https?:\/\//, '').replace(/\?.*$/, ''), area.w, size * 0.92, `500 § ${d.font}`, 1);
      c.font = fontOf(link.css, link.size);
      c.fillText(link.lines[0], cx, p.y + size * 2.2);
    }
  }
}

// ---------- designs ----------

// The finished posters: the name goes in their empty strip and the code in their blank square.
function drawArt(c: Ctx, d: QrDesign, W: number, H: number) {
  const { code, clear, ink, text } = d.look.art!;
  const img = d.art!;
  const h = (W * img.height) / img.width;
  // On a letter page a little is cut off; in a story, the plain strips above and below get longer.
  const top = (H - h) / 2;
  if (H > h) {
    // Six pixels wide first: stretching the row as is would leave visible streaks.
    const strip = document.createElement('canvas');
    strip.width = 6;
    strip.height = 1;
    const s = strip.getContext('2d')!;
    for (const [row, y, tall] of [[0, 0, top + 2], [img.height - 8, top + h - 2, H - top - h + 2]]) {
      s.drawImage(img, 0, row, img.width, 8, 0, 0, 6, 1);
      c.drawImage(strip, 0.5, 0, 5, 1, 0, y, W, tall);
    }
  }
  c.drawImage(img, 0, top, W, h);
  drawCode(c, d, (code.x + code.size * 0.08) * W, top + (code.y + code.size * 0.08) * W, code.size * 0.84 * W, ink);
  const from = H > h ? H * 0.09 : W * 0.045;
  const area = { x: W * 0.08, y: from, w: W * 0.84, h: top + clear * W - from };
  // Long names shrink until they fit in the strip.
  let unit = W;
  let parts = column(c, d, area, ['name', 'head'], unit, 0, 0.13);
  const tall = () => parts[parts.length - 1].y + parts[parts.length - 1].h - parts[0].y;
  while (tall() > area.h && unit > W * 0.5) parts = column(c, d, area, ['name', 'head'], (unit *= 0.93), 0, 0.13);
  paint(c, d, area, parts, unit, text);
  const foot = { ...area, y: top + h - W * 0.112, h: W * 0.1 };
  const page = H < h; // printed: smaller and away from the edge, where home printers don't reach
  paint(c, d, foot, [{ part: 'foot', y: foot.y - (page ? W * 0.015 : 0), h: 0 }], page ? W * 0.86 : W, text);
}

// Portrait and square pieces.
function drawPiece(c: Ctx, d: QrDesign, W: number, H: number) {
  if (d.style === 'art' && d.art && d.look.art && d.format !== 'square') return drawArt(c, d, W, H);
  const p = d.palette;
  const square = d.format === 'square';
  const unit = square ? W * 0.78 : W;
  const m = W * (square ? 0.055 : 0.08);
  const all: Part[] = ['name', 'head', 'panel', 'foot'];
  const inside: Box = { x: m, y: m, w: W - m * 2, h: H - m * 2 };
  const ink = on(p.bg);
  c.fillStyle = p.bg;
  c.fillRect(0, 0, W, H);

  if (d.style === 'photo' && d.photo) {
    photo(c, d.photo, { x: 0, y: 0, w: W, h: H });
    shade(c, { x: 0, y: 0, w: W, h: H }, [0.78, 0.5, 0.82]);
    return paint(c, d, inside, column(c, d, inside, all, unit, W * 0.8), unit, '#ffffff');
  }
  if (d.style === 'light') {
    // Color above, white below; the code sits on the border.
    const parts = column(c, d, inside, all, unit, W * 0.8);
    const panel = parts.find((x) => x.part === 'panel')!;
    const cut = panel.y + panel.h * 0.5;
    c.fillStyle = '#ffffff';
    c.fillRect(0, 0, W, H);
    c.fillStyle = p.bg;
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(W, 0);
    c.lineTo(W, cut - W * 0.07);
    c.quadraticCurveTo(W / 2, cut + W * 0.07, 0, cut - W * 0.07);
    c.closePath();
    c.fill();
    return paint(c, d, inside, parts, unit, ink, INK);
  }
  if (d.style === 'shapes') {
    const cols = square ? 9 : 6;
    const t = W / cols;
    tiles(c, d, { x: 0, y: 0, w: W, h: t }, cols, 0);
    tiles(c, d, { x: 0, y: H - t, w: W, h: t }, cols, 4);
    const area = { x: m, y: t + m * 0.7, w: W - m * 2, h: H - t * 2 - m * 1.4 };
    const parts = column(c, d, area, all, unit, W * 0.66, 0.1);
    const panel = parts.find((x) => x.part === 'panel')!;
    disc(c, W / 2 + panel.h / 2, panel.y + panel.h * 0.24, panel.h * 0.22, p.a);
    disc(c, W / 2 - panel.h / 2, panel.y + panel.h * 0.76, panel.h * 0.22, p.c);
    return paint(c, d, area, parts, unit, ink);
  }
  if (d.style === 'band' || d.style === 'frame') {
    if (square) {
      // Side by side: there is no room for the photo above the code.
      const left = { x: 0, y: 0, w: W * 0.42, h: H };
      if (d.style === 'band') hero(c, d, left);
      else framed(c, d, { x: W * 0.02, y: H * 0.14, w: W * 0.42, h: H * 0.72 });
      const area = { x: W * 0.47, y: m, w: W * 0.48, h: H - m * 2 };
      return paint(c, d, area, column(c, d, area, all, unit * 0.78, area.w), unit * 0.78, ink);
    }
    if (d.style === 'band') {
      const top = H * 0.4;
      hero(c, d, { x: 0, y: 0, w: W, h: top });
      const start = top - W * 0.12;
      const area = { x: m, y: start, w: W - m * 2, h: H - start - m };
      const parts = column(c, d, area, ['panel', 'head', 'name', 'foot'], unit, W * 0.62, 0.075);
      const lift = Math.min(0, start - parts[0].y); // the code always overlaps the photo
      parts[0].y += lift;
      return paint(c, d, area, parts, unit, ink);
    }
    const h = H * (d.format === 'story' ? 0.32 : 0.31);
    framed(c, d, { x: W * 0.1, y: m * 0.8, w: W * 0.8, h });
    const area = { x: m, y: m * 0.8 + h + W * 0.03, w: W - m * 2, h: H - h - m * 1.6 - W * 0.03 };
    return paint(c, d, area, column(c, d, area, all, unit, W * 0.6, 0.08), unit, ink);
  }
  if (d.style === 'icons') scatter(c, d, W, H, W, 0.19);
  paint(c, d, inside, column(c, d, inside, all, unit, W * 0.8), unit, ink);
}

// Business card: the texts on the left, the code on the right.
function drawCard(c: Ctx, d: QrDesign, W: number, H: number) {
  const p = d.palette;
  const m = H * 0.09;
  const size = H * 0.7;
  const withPhoto = Boolean(d.photo) && ['photo', 'band', 'frame'].includes(d.style);
  const left = { x: 0, y: 0, w: W - size - m * 2.4, h: H };
  let ink = on(p.bg);
  c.fillStyle = p.bg;
  c.fillRect(0, 0, W, H);
  if (withPhoto) {
    const box = d.style === 'photo' ? { x: 0, y: 0, w: W, h: H } : left;
    photo(c, d.photo!, box);
    shade(c, box, [0.55, 0.5, 0.7]);
    ink = '#ffffff';
  } else if (d.style === 'light') {
    c.fillStyle = '#ffffff';
    c.fillRect(left.w + size / 2 + m * 1.2, 0, W, H);
  } else if (d.style === 'icons') scatter(c, d, W, H, H, 0.19);
  const side = ['shapes', 'band', 'frame'].includes(d.style) && !withPhoto ? H / 5 : 0;
  if (side) tiles(c, d, { x: 0, y: 0, w: side, h: H }, 1, 0);
  const area = { x: side + m, y: m, w: left.w - side - m * 1.5, h: H - m * 2 };
  const parts = column(c, d, area, ['name', 'head'], H * 0.82, 0, 0.17);
  paint(c, d, area, parts, H, ink);
  drawPanel(c, d, W - size - m * 1.2, (H - size) / 2, size);
}

// Round sticker: the headline and the name follow the edge.
function drawSticker(c: Ctx, d: QrDesign, W: number) {
  const p = d.palette;
  const r = W / 2;
  let ink = on(p.bg);
  c.save();
  c.beginPath();
  c.arc(r, r, r, 0, Math.PI * 2);
  c.clip();
  c.fillStyle = p.bg;
  c.fillRect(0, 0, W, W);
  if (['photo', 'band', 'frame'].includes(d.style) && d.photo) {
    photo(c, d.photo, { x: 0, y: 0, w: W, h: W });
    c.fillStyle = 'rgba(8,12,20,.58)';
    c.fillRect(0, 0, W, W);
    ink = '#ffffff';
  } else if (d.style === 'icons') scatter(c, d, W, W, W * 0.8, 0.19);
  else if (d.style !== 'color') {
    disc(c, r, r, r * 0.8, d.style === 'light' ? '#ffffff' : p.a);
    if (d.style !== 'light') {
      [p.c, p.b, p.c, p.b].forEach((color, i) => {
        c.fillStyle = color;
        c.beginPath();
        c.moveTo(r, r);
        c.arc(r, r, r * 0.8, (i * Math.PI) / 2 + Math.PI / 4 - 0.3, (i * Math.PI) / 2 + Math.PI / 4 + 0.3);
        c.fill();
      });
    }
  }
  c.restore();
  const size = W * 0.54;
  drawPanel(c, d, r - size / 2, r - size / 2, size, false);
  // Letters one by one along the circle, at most 150° so both texts never meet.
  const say = (t: string) => (d.look.upper ? t.toUpperCase() : t).trim();
  const around = (text: string, top: boolean) => {
    if (!text) return;
    const css = `${d.title.italic ? 'italic ' : ''}700 § ${d.title.family}`;
    const at = r * 0.895;
    const { size: px } = fit(c, text, at * 2.6, W * 0.062, css, 1);
    c.font = fontOf(css, px);
    c.fillStyle = ink;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const wide = c.measureText(text).width;
    Array.from(text).forEach((letter, i) => {
      const middle = c.measureText(Array.from(text).slice(0, i).join('')).width + c.measureText(letter).width / 2 - wide / 2;
      c.save();
      c.translate(r, r);
      c.rotate((top ? 1 : -1) * (middle / at));
      c.fillText(letter, 0, top ? -at : at);
      c.restore();
    });
  };
  around(say(d.headline), true);
  around(say(d.name), false);
}

// `width`: a smaller copy for the thumbnails.
export function drawQr(canvas: HTMLCanvasElement, d: QrDesign, width = QR_SIZE[d.format][0]) {
  const [fullW, fullH] = QR_SIZE[d.format];
  canvas.width = width;
  canvas.height = Math.round((width * fullH) / fullW);
  const [W, H] = [canvas.width, canvas.height];
  const c = canvas.getContext('2d')!;
  if (d.format === 'sticker') return drawSticker(c, d, W);
  if (d.format === 'card') return drawCard(c, d, W, H);
  if (d.format !== 'code') return drawPiece(c, d, W, H);
  c.fillStyle = '#ffffff';
  c.fillRect(0, 0, W, H);
  drawCode(c, d, W * 0.09, W * 0.09, W * 0.82);
}

// ---------- files ----------

const blobOf = (canvas: HTMLCanvasElement, type: string) => new Promise<Blob>((done, no) => canvas.toBlob((b) => (b ? done(b) : no(new Error('canvas'))), type, 0.94));

export const pngFile = (canvas: HTMLCanvasElement) => blobOf(canvas, 'image/png');
// JPG has no transparency: the outside of the round sticker becomes white.
export function jpgFile(canvas: HTMLCanvasElement) {
  const copy = document.createElement('canvas');
  copy.width = canvas.width;
  copy.height = canvas.height;
  const c = copy.getContext('2d')!;
  c.fillStyle = '#ffffff';
  c.fillRect(0, 0, copy.width, copy.height);
  c.drawImage(canvas, 0, 0);
  return blobOf(copy, 'image/jpeg');
}

// Vector file of the code alone: a print shop can make it any size.
export function svgFile(d: QrDesign): Blob {
  const p = codePaths(d.url, d.dots, Boolean(d.logo));
  const color = codeColor(d.palette);
  let logo = '';
  if (d.logo) {
    const tile = document.createElement('canvas');
    tile.width = tile.height = 512;
    photo(tile.getContext('2d')!, d.logo, { x: 0, y: 0, w: 512, h: 512 });
    const { at, size } = p.logo;
    logo = `<clipPath id="l"><rect x="${at}" y="${at}" width="${size}" height="${size}" rx="${size * 0.24}"/></clipPath><image clip-path="url(#l)" x="${at}" y="${at}" width="${size}" height="${size}" href="${tile.toDataURL('image/png')}"/>`;
  }
  const box = p.n + 8;
  return new Blob([`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 ${box} ${box}" width="1200" height="1200"><rect x="-4" y="-4" width="${box}" height="${box}" fill="#fff"/><path fill="${color}" d="${p.data}"/><path fill="${color}" fill-rule="evenodd" d="${p.eyes}"/>${logo}</svg>`], { type: 'image/svg+xml' });
}

// Real size on a letter page: the poster fills it; small pieces repeat, ready to cut.
const CM = 72 / 2.54;
export const PDF_COPIES: Partial<Record<QrFormat, { w: number; h: number; cols: number; rows: number }>> = {
  poster: { w: 612 / CM, h: 792 / CM, cols: 1, rows: 1 },
  card: { w: 9, h: 5.5, cols: 2, rows: 4 },
  sticker: { w: 8, h: 8, cols: 2, rows: 3 },
};
export async function pdfFile(canvas: HTMLCanvasElement, format: QrFormat): Promise<Blob> {
  const { w, h, cols, rows } = PDF_COPIES[format]!;
  const jpg = new Uint8Array(await (await jpgFile(canvas)).arrayBuffer());
  const gap = 0.4;
  const [left, top] = [(612 / CM - cols * w - (cols - 1) * gap) / 2, (792 / CM - rows * h - (rows - 1) * gap) / 2];
  let draw = '';
  for (let i = 0; i < cols * rows; i++) {
    const [x, y] = [left + (i % cols) * (w + gap), top + Math.floor(i / cols) * (h + gap)];
    draw += `q ${(w * CM).toFixed(2)} 0 0 ${(h * CM).toFixed(2)} ${(x * CM).toFixed(2)} ${(y * CM).toFixed(2)} cm /I Do Q\n`;
  }
  const text = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const starts: number[] = [];
  let length = 0;
  const add = (...parts: (string | Uint8Array)[]) => {
    for (const part of parts) {
      const bytes = typeof part === 'string' ? text.encode(part) : part;
      chunks.push(bytes);
      length += bytes.length;
    }
  };
  const object = (...parts: (string | Uint8Array)[]) => {
    starts.push(length);
    add(`${starts.length} 0 obj\n`, ...parts, '\nendobj\n');
  };
  add('%PDF-1.4\n');
  object('<</Type/Catalog/Pages 2 0 R>>');
  object('<</Type/Pages/Kids[3 0 R]/Count 1>>');
  object('<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</XObject<</I 4 0 R>>>>/Contents 5 0 R>>');
  object(`<</Type/XObject/Subtype/Image/Width ${canvas.width}/Height ${canvas.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpg.length}>>\nstream\n`, jpg, '\nendstream');
  object(`<</Length ${draw.length}>>\nstream\n${draw}endstream`);
  const table = length;
  add(`xref\n0 ${starts.length + 1}\n0000000000 65535 f \n`, ...starts.map((s) => `${String(s).padStart(10, '0')} 00000 n \n`), `trailer\n<</Size ${starts.length + 1}/Root 1 0 R>>\nstartxref\n${table}\n%%EOF`);
  return new Blob(chunks as BlobPart[], { type: 'application/pdf' });
}
