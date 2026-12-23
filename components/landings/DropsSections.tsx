'use client';

// The "drops" looks of the Impact sales page (lib/landing-styles.ts): Botánico (black with lime) and Pop
// (yellow with coffee-black cards). Mobile-first, one column on the phone: offer bar with timer, hero with the
// best offer, a product spotlight, trust seals, "why use it", ingredients, real reviews, packages, the week by
// week routine, how to use it, packages again, FAQ and a final call to action. Every button opens the order
// form of SalesPageRenderer. Prices always come from the seller's combos; reviews only from the seller.
import React from 'react';
import localFont from 'next/font/local';
import {
  ArrowRight,
  ArrowUpRight,
  Award,
  Baby,
  Battery,
  Check,
  Circle,
  Clock,
  Diamond,
  Droplet,
  Droplets,
  Dumbbell,
  Eye,
  Feather,
  Flame,
  Frown,
  Gem,
  Heart,
  Home,
  Leaf,
  Lock,
  Moon,
  Package,
  PawPrint,
  ReceiptText,
  ShieldCheck,
  ShoppingCart,
  Smartphone,
  Smile,
  Sparkle,
  Sparkles,
  Sun,
  Target,
  Thermometer,
  Timer,
  Truck,
  Wallet,
  Wind,
  Wrench,
  Zap,
  AlertTriangle,
  type LucideIcon,
} from 'lucide-react';
import type { LandingDesign, LandingPageConfig, ProductCombo } from '@/lib/types';
import { impactTheme, shade } from '@/lib/landing-styles';
import { splitTime, useOfferCountdown } from '@/lib/offer-countdown';

const inter = localFont({ src: '../../app/fonts/inter.woff2', weight: '100 900', style: 'normal', display: 'swap' });

const ICONS: Record<string, LucideIcon> = {
  Zap, ShieldCheck, Clock, Heart, Sparkles, Battery, Droplets, Sun, Moon, Leaf, Flame, Smile, Frown, AlertTriangle,
  Wallet, Truck, Award, Target, Feather, Wind, Thermometer, Dumbbell, Home, Baby, PawPrint, Smartphone, Wrench, Gem,
  Eye, Timer, Package, Lock,
};
// The reference pages use plain line icons on the benefit cards, one per card.
const CARD_ICONS: LucideIcon[] = [Diamond, Sparkle, Heart, Circle];
const TRUST_ICONS: LucideIcon[] = [ReceiptText, ArrowUpRight, Check, Sparkle];
const Ico = ({ name, fallback, className, style }: { name?: string; fallback: LucideIcon; className?: string; style?: React.CSSProperties }) => {
  const C = (name && ICONS[name]) || fallback;
  return <C className={className} style={style} strokeWidth={1.8} />;
};

const plain = (t?: string) => (t || '').replace(/\*\*/g, '').replace(/\s*\|\s*/g, ' ');

interface Props {
  config: LandingPageConfig;
  d: LandingDesign;
  brand: string;
  combos: ProductCombo[];
  combo: ProductCombo;
  money: (v: number) => string;
  onOrder: (comboId?: string) => void;
}

// "3 unidades" → ["3", "unidades"]; a renamed combo ("Pack familiar") keeps its name.
function splitName(c: ProductCombo): [string, string] {
  const m = /^(\d+)\s+(.+)$/.exec(c.name.trim());
  return m ? [m[1], m[2]] : [String(c.units), c.name];
}
// "unidades" → "unidad", "frascos" → "frasco".
const singular = (w: string) => (/[dlnrz]es$/i.test(w) ? w.slice(0, -2) : w.replace(/s$/i, ''));

export default function DropsSections({ config, d, brand, combos, combo, money, onOrder }: Props) {
  const im = config.impact!;
  const sunny = im.style === 'sunny';
  const T = impactTheme(im.style, d);
  const P = T.primary;
  const INK = '#1A1206'; // text on yellow (Pop)
  const DARK = T.bg;
  const CARD = T.surface;
  const YELLOW_2 = shade(P, 28); // lighter yellow sections (Pop)
  const left = useOfferCountdown(config);
  const t = left !== null && config.countdown?.enabled ? splitTime(left) : null;
  const reviews = (config.reviews || []).filter((r) => r.comment);
  const popular = combos.find((c) => c.isPopular) || combos[combos.length - 1] || combo;
  const off = popular && popular.regularPrice > popular.promoPrice ? Math.round((1 - popular.promoPrice / popular.regularPrice) * 100) : 0;
  const heroImg = im.heroImage || config.mainImage;
  const packImage = (c: ProductCombo) => im.packImages?.[String(c.units)] || c.image || config.mainImage;
  const packBullets = (c: ProductCombo) => im.packBullets?.find((p) => p.units === c.units)?.bullets || [];
  const head = `${inter.className} font-black tracking-[-0.035em] leading-[1.02]`;

  // **word** → highlighted. Botánico paints it in the brand color; Pop puts it in a box.
  const Hl = ({ text, on = 'dark', lines = false }: { text?: string; on?: 'dark' | 'light'; lines?: boolean }) => {
    if (!text) return null;
    const rows = lines ? text.split(/\s*\|\s*/) : [text];
    const mark: React.CSSProperties = sunny
      ? { background: on === 'dark' ? P : INK, color: on === 'dark' ? INK : P, padding: '0 .14em', boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone' }
      : { color: P };
    return (
      <>
        {rows.map((row, r) => (
          <React.Fragment key={r}>
            {r > 0 && <br />}
            {row.split(/(\*\*[^*]+\*\*)/g).map((p, i) =>
              p.startsWith('**') && p.endsWith('**') ? (
                <span key={i} style={mark}>
                  {p.slice(2, -2)}
                </span>
              ) : (
                <React.Fragment key={i}>{p}</React.Fragment>
              ),
            )}
          </React.Fragment>
        ))}
      </>
    );
  };

  // Buttons: the brand color with dark text; on a yellow section (Pop) a dark button with yellow text.
  const Cta = ({ comboId, wide = false, bar = false, on = 'dark', className = '' }: { comboId?: string; wide?: boolean; bar?: boolean; on?: 'dark' | 'light'; className?: string }) => {
    const style: React.CSSProperties = on === 'light' && sunny ? { background: INK, color: P, boxShadow: '0 12px 24px -14px rgba(0,0,0,.8)' } : { background: P, color: T.onPrimary };
    if (bar)
      return (
        <button type="button" onClick={() => onOrder(comboId)} className={`relative w-full h-14 rounded-2xl flex items-center justify-center text-[15px] font-extrabold uppercase tracking-wide transition hover:brightness-105 ${className}`} style={style}>
          <ShoppingCart className="absolute left-6 w-6 h-6" />
          Ordenar ahora
        </button>
      );
    return (
      <button
        type="button"
        onClick={() => onOrder(comboId)}
        className={`group inline-flex items-center justify-center gap-2 h-12 px-6 rounded-xl text-[15px] font-extrabold uppercase tracking-wide transition hover:brightness-105 ${wide ? 'w-full' : ''} ${className}`}
        style={style}
      >
        Ordenar ahora <ArrowRight className="w-[18px] h-[18px] transition group-hover:translate-x-1" />
      </button>
    );
  };

  const Title = ({ text, sub, on = 'dark', center = false, id }: { text?: string; sub?: string; on?: 'dark' | 'light'; center?: boolean; id?: string }) =>
    text ? (
      <div id={id} className={`mb-7 sm:mb-9 scroll-mt-20 ${center ? 'text-center' : ''}`}>
        <h2 className={`${head} text-[30px] sm:text-[40px]`} style={{ color: on === 'light' ? INK : '#fff' }}>
          <Hl text={text} on={on} />
        </h2>
        {sub && <p className={`mt-2 text-[15px] sm:text-[16px] ${sunny ? 'font-semibold' : ''}`} style={{ color: on === 'light' ? INK : 'rgba(255,255,255,.85)' }}>{plain(sub)}</p>}
      </div>
    ) : null;

  // Botánico draws thin glowing branches behind the sections.
  const Veins = () =>
    sunny ? null : (
      <svg aria-hidden className="pointer-events-none absolute inset-0 w-full h-full opacity-60" preserveAspectRatio="none" viewBox="0 0 400 600">
        <g fill="none" stroke={P} strokeOpacity=".22" strokeWidth="1">
          <path d="M-10 120 C 60 140, 80 220, 40 300 S 70 430, -10 520" />
          <path d="M410 60 C 340 120, 380 200, 330 260 S 360 380, 410 420" />
        </g>
        {[[40, 300], [330, 260], [62, 190], [360, 380]].map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r="3" fill={P} opacity=".7" />
        ))}
      </svg>
    );

  const [bigNum, unitWord] = popular ? splitName(popular) : ['', ''];
  const perUnit = popular && popular.units > 1 ? money(Math.round(popular.promoPrice / popular.units)).replace(/\s+[A-Z]{3}$/, '') : '';

  // The best offer right in the hero.
  const HeroOffer = () =>
    popular ? (
      <div className="mt-6 pt-6 border-t" style={{ borderColor: 'rgba(255,255,255,.18)' }}>
        <div className="flex items-start gap-3">
          <span className={`${head} text-[58px] leading-[0.85]`} style={{ color: P }}>{bigNum}</span>
          <div className="min-w-0">
            <p className="text-[22px] font-extrabold uppercase leading-tight text-white">{unitWord}</p>
            <p className="text-[14px]" style={{ color: 'rgba(255,255,255,.85)' }}>
              {popular.badge || (combos.length > 1 ? 'Más vendido' : 'Oferta de hoy')}
              {perUnit && ` · Aprox. ${perUnit} por ${singular(unitWord.split(' ')[0]).toLowerCase()}`}
            </p>
          </div>
        </div>
        {popular.regularPrice > popular.promoPrice && (
          <p className={`mt-3 text-[14px] ${sunny ? 'font-bold' : ''}`} style={{ color: 'rgba(255,255,255,.9)' }}>
            {popular.units > 1 ? `${popular.units} individuales` : 'Precio normal'}: {money(popular.regularPrice)}
          </p>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <span className={`${head} rounded-xl px-3 py-1.5 text-[34px] sm:text-[38px]`} style={{ background: P, color: T.onPrimary }}>
            {money(popular.promoPrice).replace(/\s+([A-Z]{3})$/, '')}
            <span className="ml-1 text-[13px] font-extrabold align-middle">{config.currency || 'COP'}</span>
          </span>
          {off > 0 && (
            <span className="-rotate-3 rounded-lg px-3 py-1 text-center leading-none" style={sunny ? { background: '#fff', color: INK } : { border: `2px solid ${P}`, background: CARD, color: '#fff' }}>
              <span className={`${head} block text-[24px]`}>{off}%</span>
              <span className="block text-[10.5px] font-extrabold uppercase">de ahorro</span>
            </span>
          )}
        </div>
        <Cta comboId={popular.id} className="mt-5" />
      </div>
    ) : null;

  // ---------- packages (shown twice, like the reference pages) ----------
  const Packages = ({ first = false }: { first?: boolean }) => (
    <section id={first ? 'paquetes' : undefined} className="relative py-14 sm:py-16 scroll-mt-16" style={{ background: sunny ? YELLOW_2 : DARK }}>
      <div className="max-w-5xl mx-auto px-4">
        <Title text={im.packagesTitle} sub={im.packagesSubtitle} on={sunny ? 'light' : 'dark'} center />
        <div className={`grid gap-5 ${combos.length >= 3 ? 'lg:grid-cols-3' : combos.length === 2 ? 'sm:grid-cols-2 max-w-3xl mx-auto' : 'max-w-md mx-auto'}`}>
          {combos.map((c) => {
            const isPop = c.id === popular?.id && combos.length > 1;
            const bullets = packBullets(c);
            const unitPrice = c.units > 1 ? null : `Presentación individual`;
            return (
              <div
                key={c.id}
                className="relative rounded-2xl border-2 px-5 pt-7 pb-5 text-center flex flex-col"
                style={{ background: CARD, color: '#fff', borderColor: isPop ? P : sunny ? 'transparent' : 'rgba(255,255,255,.14)', boxShadow: sunny ? '0 18px 36px -24px rgba(0,0,0,.8)' : undefined }}
              >
                {(isPop || c.badge) && (
                  <span className="absolute -top-3.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-extrabold uppercase inline-flex items-center gap-1" style={{ background: P, color: T.onPrimary }}>
                    <Sparkle className="w-3 h-3" style={{ fill: 'currentColor' }} /> {c.badge || 'Más vendido'}
                  </span>
                )}
                <p className={`${head} text-[23px] uppercase`}>{c.name}</p>
                <div className={`mt-3 flex items-center justify-center gap-4 ${isPop ? '' : 'flex-col'}`}>
                  {isPop && <img src={packImage(c)} alt={c.name} className="w-24 h-24 object-cover rounded-xl shrink-0" loading="lazy" decoding="async" />}
                  {bullets.length > 0 && (
                    <ul className="space-y-1 text-left">
                      {bullets.map((b, i) => (
                        <li key={i} className="flex items-center gap-2 text-[14px]" style={{ color: 'rgba(255,255,255,.9)' }}>
                          <Check className="w-3.5 h-3.5 shrink-0" style={{ color: P }} strokeWidth={2.5} /> {plain(b)}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="mt-4">
                  {c.regularPrice > c.promoPrice ? (
                    <p className="text-[15px] line-through" style={{ color: 'rgba(255,255,255,.7)' }}>
                      {money(c.regularPrice)} por separado
                    </p>
                  ) : (
                    unitPrice && <p className="text-[15px]" style={{ color: 'rgba(255,255,255,.85)' }}>{unitPrice}</p>
                  )}
                  <p className={`${head} mt-1 text-[30px]`} style={{ color: sunny ? P : '#fff' }}>
                    {money(c.promoPrice).replace(/\s+([A-Z]{3})$/, '')} <span className="text-[12px] font-extrabold">{config.currency || 'COP'}</span>
                  </p>
                  {c.regularPrice > c.promoPrice ? (
                    <p className="mt-1 text-[15px] font-bold" style={{ color: P }}>Ahorras {money(c.regularPrice - c.promoPrice)}</p>
                  ) : (
                    c.savingsText && <p className="mt-1 text-[15px] font-bold" style={{ color: P }}>{c.savingsText}</p>
                  )}
                </div>
                <Cta comboId={c.id} wide className="mt-5" />
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );

  const brandWords = brand.trim().toUpperCase();
  const routine = im.routine;
  const howTo = im.howTo;
  const spotlightBullets = (im.heroBullets || []).filter(Boolean).slice(0, 3);
  const finalCombo = popular || combo;

  return (
    <div className={`${inter.className} antialiased`} style={{ background: DARK, color: '#fff' }}>
      {/* ============ OFFER BAR ============ */}
      <div className="px-3 py-2.5 text-center" style={{ background: sunny ? '#000' : '#0B140E' }}>
        <p className="text-[12px] sm:text-[13px] font-extrabold uppercase tracking-[0.16em] text-white">
          {plain(im.topBar)}
          {t && (
            <span className="ml-3 tabular-nums" style={{ color: sunny ? P : '#fff' }}>
              {t.h}:{t.m}:{t.s}
            </span>
          )}
        </p>
      </div>

      {/* ============ HERO ============ */}
      <section className="relative overflow-hidden" style={{ background: DARK }}>
        <div className="max-w-6xl mx-auto lg:grid lg:grid-cols-2 lg:items-center lg:gap-12 lg:px-6 lg:py-14">
          <div className="relative lg:order-last">
            <img src={heroImg} alt={plain(im.heroTitle)} className="w-full aspect-square object-cover lg:rounded-3xl" loading="eager" fetchPriority="high" />
            <div className="absolute inset-x-0 bottom-0 h-2/3 lg:hidden" style={{ background: `linear-gradient(transparent, ${DARK}E6 55%, ${DARK})` }} />
          </div>
          <div className="relative px-4 pb-10 -mt-40 sm:-mt-56 lg:mt-0 lg:px-0 lg:pb-0">
            {im.heroKicker && (
              <p className="flex items-center gap-3 text-[12px] sm:text-[13px] font-extrabold uppercase tracking-[0.16em]" style={{ color: P }}>
                <span className="h-[2px] w-8" style={{ background: P }} /> {plain(im.heroKicker)}
              </p>
            )}
            <h1 className={`${head} mt-3 uppercase text-[46px] sm:text-[60px] lg:text-[68px] text-white`}>
              <Hl text={im.heroTitle} lines />
            </h1>
            {im.heroText && <p className="mt-4 text-[16px] sm:text-[17px] leading-relaxed max-w-md" style={{ color: 'rgba(255,255,255,.9)' }}>{plain(im.heroText)}</p>}
            <HeroOffer />
          </div>
        </div>
      </section>

      {/* ============ SPOTLIGHT (product + 3 short benefits) ============ */}
      {(im.spotlightTitle || spotlightBullets.length > 0) && (
        <section style={{ background: sunny ? P : CARD }}>
          <div className="max-w-5xl mx-auto px-4 py-8 grid grid-cols-[40%_1fr] sm:grid-cols-[minmax(0,260px)_1fr] items-center gap-4 sm:gap-8">
            <img src={config.mainImage} alt={config.productName} className="w-full aspect-square object-contain" loading="lazy" decoding="async" />
            <div>
              {im.spotlightTitle && (
                <p className={`${head} text-[17px] sm:text-[24px]`} style={{ color: sunny ? INK : '#fff' }}>
                  <Hl text={im.spotlightTitle} on={sunny ? 'light' : 'dark'} />
                </p>
              )}
              <ul className="mt-3 space-y-3">
                {spotlightBullets.map((b, i) => {
                  const C = [ArrowUpRight, Sparkle, Droplet][i] || Sparkle;
                  return (
                    <li key={i} className="flex items-center gap-3 text-[14px] sm:text-[16px] font-extrabold leading-tight" style={{ color: sunny ? INK : '#fff' }}>
                      <span className="w-9 h-9 rounded-full border-2 flex items-center justify-center shrink-0" style={{ borderColor: sunny ? INK : P }}>
                        <C className="w-4 h-4" style={{ color: sunny ? INK : P }} />
                      </span>
                      {plain(b)}
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </section>
      )}

      {/* ============ TRUST ============ */}
      <section style={{ background: sunny ? '#17110A' : '#12241A' }}>
        <div className="max-w-5xl mx-auto px-4 py-7 grid grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-6">
          {im.trust.slice(0, 4).map((x, i) => (
            <div key={i} className="flex items-center gap-3">
              <Ico name={x.icon} fallback={TRUST_ICONS[i % 4]} className="w-6 h-6 shrink-0" style={{ color: P }} />
              <div className="min-w-0">
                <p className="text-[15px] sm:text-[16px] font-extrabold uppercase leading-tight text-white">{plain(x.title)}</p>
                <p className="text-[13px] leading-snug" style={{ color: 'rgba(255,255,255,.8)' }}>{plain(x.text)}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ============ WHY USE IT ============ */}
      <section className="relative overflow-hidden py-14 sm:py-16" style={{ background: sunny ? P : DARK }}>
        <Veins />
        <div className="relative max-w-5xl mx-auto px-4">
          <Title id="beneficios" text={im.benefitsTitle} on={sunny ? 'light' : 'dark'} center />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            {im.benefits.slice(0, 4).map((b, i) => {
              const C = CARD_ICONS[i % 4];
              return (
                <div key={i} className="rounded-2xl p-4 sm:p-5 border" style={{ background: CARD, borderColor: sunny ? 'transparent' : `${P}B3` }}>
                  <C className="w-6 h-6" style={{ color: P }} strokeWidth={1.8} />
                  <p className="mt-5 text-[16px] font-extrabold leading-tight text-white">{plain(b.title)}</p>
                  <p className="mt-2 text-[14px] leading-snug" style={{ color: 'rgba(255,255,255,.85)' }}>{plain(b.text)}</p>
                </div>
              );
            })}
          </div>
          <Cta bar on={sunny ? 'light' : 'dark'} className="mt-6" />
        </div>
      </section>

      {/* ============ INGREDIENTS ============ */}
      {im.ingredients?.length > 0 && (
        <section className="relative overflow-hidden py-14 sm:py-16" style={{ background: sunny ? P : DARK }}>
          <Veins />
          <div className="relative max-w-5xl mx-auto px-4">
            <Title id="ingredientes" text={im.ingredientsTitle} on={sunny ? 'light' : 'dark'} />
            <div className={`grid grid-cols-2 ${im.ingredients.length >= 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} ${sunny ? 'gap-3' : 'gap-x-4 gap-y-8'}`}>
              {im.ingredients.map((x, i, arr) => (
                <div
                  key={i}
                  className={`text-center ${sunny ? 'rounded-2xl px-3 py-5' : ''} ${arr.length % 2 === 1 && i === arr.length - 1 ? 'col-span-2 lg:col-span-1' : ''}`}
                  style={sunny ? { background: CARD } : undefined}
                >
                  <div className="mx-auto w-[72px] h-[72px] sm:w-24 sm:h-24 rounded-full p-[3px]" style={{ background: sunny ? P : shade(P, -10) }}>
                    {x.image ? (
                      <img src={x.image} alt={x.name} className="w-full h-full rounded-full object-cover" loading="lazy" decoding="async" />
                    ) : (
                      <span className="w-full h-full rounded-full flex items-center justify-center" style={{ background: CARD }}>
                        <Leaf className="w-8 h-8" style={{ color: P }} />
                      </span>
                    )}
                  </div>
                  <p className="mt-3 text-[15px] font-extrabold text-white">{plain(x.name)}</p>
                  {x.text && <p className="mt-1 text-[13px] leading-snug max-w-[220px] mx-auto" style={{ color: 'rgba(255,255,255,.75)' }}>{plain(x.text)}</p>}
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ============ REAL REVIEWS ============ */}
      {reviews.length > 0 && (
        <section className="relative overflow-hidden py-14 sm:py-16" style={{ background: sunny ? YELLOW_2 : DARK }}>
          <Veins />
          <div className="relative max-w-5xl mx-auto px-4">
            <Title id="opiniones" text="Lo que dicen **nuestros clientes**" on={sunny ? 'light' : 'dark'} />
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
              {reviews.slice(0, 6).map((r) => (
                <div key={r.id} className="rounded-2xl p-4 sm:p-5 border flex flex-col justify-between gap-5" style={{ background: CARD, borderColor: sunny ? 'transparent' : `${P}B3` }}>
                  <p className="text-[15px] leading-relaxed text-white">«{r.comment}»</p>
                  <div className="flex items-center gap-2.5">
                    {r.avatar ? (
                      <img src={r.avatar} alt={r.author} loading="lazy" className="w-8 h-8 rounded-full object-cover shrink-0" style={{ boxShadow: `0 0 0 1.5px ${P}` }} />
                    ) : (
                      <span className="w-8 h-8 rounded-full flex items-center justify-center text-[13px] font-bold shrink-0" style={{ background: `${P}26`, color: P }}>
                        {(r.author || 'C').trim().charAt(0).toUpperCase()}
                      </span>
                    )}
                    <p className="text-[13px] italic leading-snug min-w-0" style={{ color: P }}>
                      {r.author}
                      {r.location && ` · ${r.location}`}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ============ PACKAGES ============ */}
      <Packages first />

      {/* ============ ROUTINE, WEEK BY WEEK ============ */}
      {routine && (routine.title || routine.weeks?.length) && (
        <section className="relative overflow-hidden py-14 sm:py-16" style={{ background: sunny ? P : DARK }}>
          <Veins />
          <div className="relative max-w-3xl mx-auto px-4 text-center">
            <Title text={routine.title} on={sunny ? 'light' : 'dark'} center />
            {routine.text && <p className="-mt-3 text-[16px] leading-relaxed" style={{ color: sunny ? INK : 'rgba(255,255,255,.9)' }}>{plain(routine.text)}</p>}
            {routine.weeks?.length > 0 && (
              <>
                {routine.weeksTitle && <p className="mt-7 text-[17px] font-extrabold" style={{ color: sunny ? INK : '#fff' }}>{plain(routine.weeksTitle)}</p>}
                <div className="mt-4 text-left">
                  {routine.weeks.map((w, i) => (
                    <div key={i} className="grid grid-cols-[96px_1fr] sm:grid-cols-[130px_1fr] gap-3 py-3 border-t" style={{ borderColor: sunny ? `${INK}55` : `${P}99` }}>
                      <p className="text-[15px] font-extrabold" style={{ color: sunny ? INK : P }}>{plain(w.label)}</p>
                      <p className="text-[15px] leading-snug" style={{ color: sunny ? INK : '#fff' }}>{plain(w.text)}</p>
                    </div>
                  ))}
                </div>
              </>
            )}
            {routine.image && (
              <img
                src={routine.image}
                alt={plain(routine.title)}
                className={`mt-8 mx-auto w-full max-w-md aspect-[4/5] object-cover ${sunny ? 'rounded-3xl shadow-[0_30px_60px_-30px_rgba(0,0,0,.6)]' : ''}`}
                style={sunny ? undefined : { maskImage: 'linear-gradient(180deg, #000 70%, transparent)', WebkitMaskImage: 'linear-gradient(180deg, #000 70%, transparent)' }}
                loading="lazy"
                decoding="async"
              />
            )}
          </div>
        </section>
      )}

      {/* ============ HOW TO USE IT ============ */}
      {howTo && howTo.steps?.length > 0 && (
        <section className="relative overflow-hidden py-14 sm:py-16" style={{ background: sunny ? P : DARK }}>
          <Veins />
          <div className="relative max-w-3xl mx-auto px-4">
            {howTo.image && !sunny && (
              <img src={howTo.image} alt="" className="mx-auto mb-6 w-56 sm:w-64 aspect-square object-cover" style={{ maskImage: 'radial-gradient(circle, #000 55%, transparent 72%)', WebkitMaskImage: 'radial-gradient(circle, #000 55%, transparent 72%)' }} loading="lazy" decoding="async" />
            )}
            <h2 className={`${head} text-center text-[30px] sm:text-[38px] mb-6`} style={{ color: sunny ? INK : '#fff' }}>
              <Hl text={howTo.title || 'Cómo usarlo'} on={sunny ? 'light' : 'dark'} />
            </h2>
            {howTo.steps.map((s, i) => (
              <div key={i} className="py-4 border-t" style={{ borderColor: sunny ? `${INK}55` : 'rgba(255,255,255,.2)' }}>
                <p className="text-[16px] font-extrabold" style={{ color: sunny ? INK : P }}>
                  {i + 1}. {plain(s.title)}
                </p>
                <p className="mt-1 text-[16px] leading-snug" style={{ color: sunny ? INK : '#fff' }}>{plain(s.text)}</p>
              </div>
            ))}
            {howTo.image && sunny && (
              <img src={howTo.image} alt="" className="mt-6 mx-auto w-full max-w-xs aspect-[3/4] object-cover rounded-3xl shadow-[0_30px_60px_-30px_rgba(0,0,0,.6)]" loading="lazy" decoding="async" />
            )}
          </div>
        </section>
      )}

      {(routine || howTo) && <Packages />}

      {/* ============ FAQ ============ */}
      {config.faqs?.length > 0 && (
        <section className="relative overflow-hidden py-14 sm:py-16" style={{ background: sunny ? YELLOW_2 : DARK }}>
          <Veins />
          <div className="relative max-w-3xl mx-auto px-4">
            <Title id="preguntas" text={im.faqTitle} on={sunny ? 'light' : 'dark'} center />
            <div className="space-y-3">
              {config.faqs.map((f) => (
                <details key={f.id} className="group rounded-2xl border px-4 sm:px-5" style={{ background: CARD, borderColor: sunny ? 'transparent' : `${P}B3` }}>
                  <summary className="list-none cursor-pointer py-3.5 flex items-start gap-2.5 text-[15px] font-bold text-white [&::-webkit-details-marker]:hidden">
                    <span className="mt-1 w-0 h-0 shrink-0 border-y-[5px] border-y-transparent border-l-[8px] transition group-open:rotate-90" style={{ borderLeftColor: P }} />
                    {plain(f.question)}
                  </summary>
                  <p className="pb-4 pl-[18px] text-[14px] leading-relaxed" style={{ color: 'rgba(255,255,255,.8)' }}>{plain(f.answer)}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ============ FINAL CALL TO ACTION ============ */}
      <section className="relative overflow-hidden" style={{ background: sunny ? '#17110A' : DARK, borderTop: sunny ? undefined : '1px solid rgba(255,255,255,.1)' }}>
        <div className="max-w-5xl mx-auto lg:grid lg:grid-cols-2 lg:items-center lg:gap-12 lg:px-6 lg:py-14">
          <div className={sunny ? 'px-4 pt-10 lg:p-0' : 'relative'}>
            <img
              src={sunny ? packImage(finalCombo) : heroImg}
              alt={config.productName}
              className={sunny ? 'mx-auto w-full max-w-[260px] aspect-[3/5] sm:aspect-[3/4] object-cover rounded-3xl' : 'w-full aspect-square object-cover lg:rounded-3xl'}
              loading="lazy"
              decoding="async"
            />
            {!sunny && <div className="absolute inset-x-0 bottom-0 h-1/2 lg:hidden" style={{ background: `linear-gradient(transparent, ${DARK})` }} />}
          </div>
          <div className={`relative px-4 pb-14 text-center lg:text-left lg:p-0 ${sunny ? 'pt-6' : '-mt-24 sm:-mt-32 lg:mt-0'}`}>
            <p className="flex items-center justify-center lg:justify-start gap-3 text-[13px] font-extrabold uppercase tracking-[0.16em]" style={{ color: P }}>
              {sunny && <span className="h-[2px] w-7" style={{ background: P }} />}
              {plain(im.finalBadge) || 'Pago contra entrega'}
            </p>
            <h2 className={`${head} mt-2 text-[30px] sm:text-[40px]`}>
              <span className="block uppercase text-white">{brandWords}</span>
              <span className="block" style={{ color: P }}>{plain(im.finalTitle)}</span>
            </h2>
            <p className={`${head} mt-3 text-[34px] sm:text-[40px] text-white`}>
              {money(finalCombo.promoPrice).replace(/\s+([A-Z]{3})$/, '')} <span className="text-[13px] font-extrabold">{config.currency || 'COP'}</span>
            </p>
            <p className="mt-2 text-[16px] leading-relaxed max-w-md mx-auto lg:mx-0" style={{ color: 'rgba(255,255,255,.88)' }}>
              {finalCombo.regularPrice > finalCombo.promoPrice ? `Ahorra ${money(finalCombo.regularPrice - finalCombo.promoPrice)} frente a comprarlos por separado.` : plain(im.finalText)}
            </p>
            <Cta comboId={finalCombo.id} className="mt-6" />
          </div>
        </div>
      </section>

      {/* ============ FOOTER ============ */}
      <footer className="border-t" style={{ background: DARK, borderColor: 'rgba(255,255,255,.08)' }}>
        <div className="max-w-5xl mx-auto px-4 py-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-[12px]" style={{ color: 'rgba(255,255,255,.6)' }}>
          <span className="font-extrabold text-white">{brand}</span>
          <span className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
            <span className="inline-flex items-center gap-1"><Lock className="w-3.5 h-3.5" /> Compra segura</span>
            <span className="inline-flex items-center gap-1"><Truck className="w-3.5 h-3.5" /> {config.shippingCostText || 'Envío a todo el país'}</span>
            <span className="inline-flex items-center gap-1"><Wallet className="w-3.5 h-3.5" /> Pago contraentrega</span>
          </span>
          <span>© {new Date().getFullYear()} {brand}</span>
        </div>
      </footer>
    </div>
  );
}
