'use client';

// "Violeta Nocturno" look of the Impact sales page (lib/landing-styles.ts): near-black with violet and gold.
// Offer bar, sticky menu with a buy button, hero over a background picture with the best-selling pack (amount,
// price, % saved) and the pack photo beside it, trust bar, four numbered benefit cards, reviews, packages,
// how cash on delivery works, FAQ and a last call to action. Every button opens the order form of
// SalesPageRenderer. Prices always come from the seller's combos; reviews only from the seller.
import React from 'react';
import { ArrowRight, Award, Brain, Check, Clock, Heart, Leaf, Lock, Package, ShieldCheck, ShoppingCart, Sparkles, Truck, Wallet, Zap, type LucideIcon } from 'lucide-react';
import type { LandingDesign, LandingPageConfig, ProductCombo } from '@/lib/types';
import { impactTheme, shade } from '@/lib/landing-styles';
import { splitTime, useOfferCountdown } from '@/lib/offer-countdown';

interface Props {
  config: LandingPageConfig;
  d: LandingDesign;
  brand: string;
  combos: ProductCombo[];
  combo: ProductCombo;
  money: (v: number) => string;
  onOrder: (comboId?: string) => void;
}

const FONT = 'Arial, Helvetica, sans-serif';
const plain = (t?: string) => (t || '').replace(/\*\*/g, '').replace(/\s*\|\s*/g, ' ');
const TRUST_ICONS: LucideIcon[] = [Wallet, Truck, ShieldCheck, Brain];
const SYMBOLS = ['◎', '◇', '⌁', '✧'];
const ICONS: Record<string, LucideIcon> = { Wallet, Truck, ShieldCheck, Brain, Award, Clock, Heart, Leaf, Lock, Package, Sparkles, Zap };
const icon = (name: string | undefined, i: number): LucideIcon => (name && ICONS[name]) || TRUST_ICONS[i % 4];

// "3 unidades" → ["3", "unidades"]; a renamed combo ("Pack familiar") keeps its name.
function splitName(c: ProductCombo): [string, string] {
  const m = /^(\d+)\s+(.+)$/.exec(c.name.trim());
  return m ? [m[1], m[2]] : [String(c.units), c.name];
}
const singular = (w: string) => (/[dlnrz]es$/i.test(w) ? w.slice(0, -2) : w.replace(/s$/i, ''));

export default function VioletSections({ config, d, combos, combo, money, onOrder }: Props) {
  const im = config.impact!;
  const T = impactTheme('violet', d);
  const P = T.primary;
  const GOLD = T.accent;
  const BG = T.bg;
  const PANEL = T.surface;
  const TEXT = T.text;
  const MUTED = 'rgba(209,198,226,.92)';
  const SOFT = `${P}55`;
  const cur = config.currency || 'COP';
  const num = (v: number) => money(v).replace(/\s+[A-Z]{3}$/, '');
  const left = useOfferCountdown(config);
  const t = left !== null && config.countdown?.enabled ? splitTime(left) : null;
  const reviews = (config.reviews || []).filter((r) => r.comment);
  const popular = combos.find((c) => c.isPopular) || combos[combos.length - 1] || combo;
  const off = popular && popular.regularPrice > popular.promoPrice ? Math.round((1 - popular.promoPrice / popular.regularPrice) * 100) : 0;
  const packImage = (c: ProductCombo) => im.packImages?.[String(c.units)] || c.image || config.mainImage;
  const packBullets = (c: ProductCombo) => im.packBullets?.find((p) => p.units === c.units)?.bullets || [];
  const [bigNum, unitWord] = popular ? splitName(popular) : ['', ''];
  const perUnit = popular && popular.units > 1 ? num(Math.round(popular.promoPrice / popular.units)) : '';
  const words = config.productName.trim().toUpperCase().split(/\s+/);
  const freeShipping = /gratis/i.test(config.shippingCostText || '');
  const shipping = config.shippingCostText || 'Envío a todo el país';
  const anySaving = combos.some((c) => c.regularPrice > c.promoPrice);
  const bgPic = im.heroImage ? `url("${im.heroImage}")` : `radial-gradient(ellipse at 75% 40%, ${P}40, transparent 60%)`;
  const head: React.CSSProperties = { fontFamily: FONT, letterSpacing: '-.035em', color: TEXT };

  // **word** → violet; "|" → new line.
  const Hl = ({ text }: { text?: string }) => (
    <>
      {(text || '').split(/\s*\|\s*/).map((row, r) => (
        <React.Fragment key={r}>
          {r > 0 && <br />}
          {row.split(/(\*\*[^*]+\*\*)/g).map((p, i) =>
            p.startsWith('**') && p.endsWith('**') ? (
              <span key={i} style={{ color: P }}>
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

  const btnStyle: React.CSSProperties = {
    background: `linear-gradient(110deg, ${P}, ${shade(P, -22)})`,
    border: `1px solid ${shade(P, 25)}`,
    color: T.onPrimary,
    boxShadow: `0 5px 0 ${shade(P, -60)}, 0 15px 32px -14px ${P}`,
    fontFamily: FONT,
  };
  const Btn = ({ comboId, size = 'md', label = 'ORDENAR AHORA', arrow = false, wide = false, className = '' }: { comboId?: string; size?: 'sm' | 'md' | 'lg'; label?: string; arrow?: boolean; wide?: boolean; className?: string }) => (
    <button
      type="button"
      onClick={() => onOrder(comboId)}
      className={`inline-flex items-center justify-center gap-2.5 rounded-xl font-bold leading-tight transition hover:-translate-y-px ${
        size === 'sm' ? 'min-h-[40px] px-3.5 sm:px-4 text-[13px] sm:text-[15px] whitespace-nowrap' : size === 'lg' ? 'min-h-[64px] px-5 sm:px-8 text-[22px]' : 'min-h-[48px] px-6 text-[18px]'
      } ${wide ? 'w-full' : ''} ${className}`}
      style={btnStyle}
    >
      {!arrow && <ShoppingCart className="w-6 h-6 shrink-0" />}
      {label}
      {arrow && <ArrowRight className="w-[18px] h-[18px] shrink-0" />}
    </button>
  );

  const Kicker = ({ children, className = '' }: { children: React.ReactNode; className?: string }) => (
    <p className={`text-[12px] font-bold uppercase tracking-[0.14em] leading-snug mb-3 ${className}`} style={{ color: GOLD }}>
      {children}
    </p>
  );
  const Head = ({ title, sub }: { title?: string; sub?: string }) =>
    title ? (
      <div className="text-center mx-auto mb-8 sm:mb-10 max-w-[760px]">
        <h2 className="text-[30px] sm:text-[42px] font-extrabold leading-[1.1] mb-3" style={head}>
          <Hl text={title} />
        </h2>
        {sub && <p className="text-[14px] sm:text-[15px] max-w-[576px] mx-auto" style={{ color: MUTED }}>{plain(sub)}</p>}
      </div>
    ) : null;

  const wrap = 'w-full max-w-[1152px] mx-auto px-4';

  return (
    <div style={{ background: BG, color: TEXT, fontFamily: FONT }} className="antialiased overflow-x-clip [&_section[id]]:scroll-mt-[76px]">
      {/* ============ OFFER BAR ============ */}
      <div className="px-3 py-2 text-center text-[13px] sm:text-[15px] font-bold leading-snug text-white" style={{ background: `linear-gradient(90deg, ${shade(P, -58)}, ${shade(P, -28)}, ${shade(P, -58)})` }}>
        {plain(im.topBar)}
        {t && (
          <span className="block sm:inline-block sm:ml-5 text-[11px] sm:text-[12px] tabular-nums" style={{ color: shade(GOLD, 60) }}>
            Termina en {t.h}:{t.m}:{t.s}
          </span>
        )}
      </div>

      {/* ============ MENU ============ */}
      <nav className="sticky top-0 z-[35] border-b backdrop-blur-md" style={{ background: `${BG}EF`, borderColor: 'rgba(255,255,255,.1)' }}>
        <div className={`${wrap} h-14 sm:h-16 flex items-center justify-between gap-3 sm:gap-4`}>
          <a href="#vl-home" className="min-w-0 font-extrabold text-[22px] sm:text-[23px] leading-[1.05] tracking-[-0.03em] truncate">
            {words[0]}
            {words.length > 1 && (
              <span className="block text-[9px] tracking-[0.4em] mt-[5px] truncate" style={{ color: GOLD }}>
                {words.slice(1).join(' ')}
              </span>
            )}
          </a>
          <div className="hidden sm:flex gap-7 text-[13px]" style={{ color: '#c3b7d1' }}>
            <a href="#vl-details">El producto</a>
            <a href="#vl-offers">Ofertas</a>
            {config.faqs?.length > 0 && <a href="#vl-faq">Preguntas</a>}
          </div>
          <Btn comboId={popular?.id} size="sm" label="Realizar compra" arrow />
        </div>
      </nav>

      {/* ============ HERO ============ */}
      <section id="vl-home" className="relative bg-cover bg-[65%_center] sm:bg-center" style={{ backgroundImage: `linear-gradient(90deg, ${BG}EB, ${BG}60), ${bgPic}` }}>
        <div className={`${wrap} lg:grid lg:grid-cols-2 lg:items-center gap-8 pt-4 pb-10 sm:pt-14 sm:pb-16`}>
          <div className="max-w-[560px] sm:max-w-none lg:max-w-[560px]">
            {im.heroKicker && <Kicker>{plain(im.heroKicker)}</Kicker>}
            <h1 className="text-[46px] sm:text-[64px] lg:text-[72px] font-black leading-[0.95] tracking-[-0.05em] mt-3 mb-4 uppercase" style={{ ...head, letterSpacing: '-.05em' }}>
              <Hl text={im.heroTitle} />
            </h1>
            <img src={packImage(popular)} alt={config.productName} className="lg:hidden block w-full max-w-[420px] sm:max-w-[560px] mx-auto my-4 sm:my-5 h-auto drop-shadow-[0_16px_20px_rgba(0,0,0,.45)]" loading="eager" fetchPriority="high" />
            {im.heroText && <p className="text-[16px] sm:text-[17px] leading-[1.625] max-w-[44ch]" style={{ color: MUTED }}>{plain(im.heroText)}</p>}
            {im.heroBullets?.length > 0 && (
              <div className="flex flex-wrap gap-2 mt-5">
                {im.heroBullets.slice(0, 4).map((b, i) => (
                  <span key={i} className="text-[13px] px-[11px] py-[5px] rounded-md border" style={{ borderColor: `${P}40`, background: shade(BG, 12), color: '#e1d4f2' }}>
                    {plain(b)}
                  </span>
                ))}
              </div>
            )}
            {popular && (
              <>
                <div className="flex items-center gap-3 mt-5">
                  <strong className="text-[46px] leading-none font-black" style={{ color: P }}>{bigNum}</strong>
                  <div>
                    <b className="block text-[20px] leading-[1.1] uppercase">{unitWord}</b>
                    <small className="block text-[12px] mt-1" style={{ color: '#c1b3d0' }}>
                      {popular.badge || (combos.length > 1 ? 'Más vendido' : 'Oferta de hoy')}
                      {perUnit && ` · ${perUnit} por ${singular(unitWord.split(' ')[0]).toLowerCase()}`}
                    </small>
                  </div>
                </div>
                <div className="mt-4">
                  <div className="flex items-center gap-3">
                    <div>
                      {popular.regularPrice > popular.promoPrice && (
                        <p className="text-[13px] leading-snug" style={{ color: '#b5a8c7' }}>
                          {popular.units > 1 ? `${popular.units} individuales` : 'Precio normal'}: {money(popular.regularPrice)}
                        </p>
                      )}
                      <p className="rounded-lg px-3 py-1 text-[38px] sm:text-[46px] lg:text-[38px] font-black leading-[1.05] tracking-[-0.04em] text-white" style={{ background: shade(P, -22) }}>
                        {num(popular.promoPrice)} <small className="text-[20px] tracking-normal">{cur}</small>
                      </p>
                    </div>
                    {off > 0 && (
                      <span className="block rounded-lg px-[9px] py-1.5 text-center leading-none -rotate-6" style={{ background: '#F8F5FF', color: shade(P, -45) }}>
                        <b className="block text-[30px] font-black">{off}%</b>
                        <small className="block text-[9px] font-extrabold mt-[3px]">DE AHORRO{anySaving ? '*' : ''}</small>
                      </span>
                    )}
                  </div>
                  <div className="mt-4 w-full">
                    <Btn comboId={popular.id} size="lg" className="w-full sm:w-auto" />
                    <p className="text-[12px] mt-2 text-center w-full sm:w-fit sm:min-w-[250px]" style={{ color: '#bcb0c9' }}>
                      Pagas al recibir · {shipping}
                    </p>
                  </div>
                </div>
              </>
            )}
          </div>
          <div className="hidden lg:block relative isolate min-w-0">
            <div className="absolute inset-[8%] rounded-full border -z-10" style={{ borderColor: `${P}40`, boxShadow: `0 0 70px ${P}2B` }} />
            <img src={packImage(popular)} alt={config.productName} className="w-full h-auto drop-shadow-[0_24px_30px_rgba(0,0,0,.55)]" loading="eager" fetchPriority="high" />
            <span className="block text-[10px] text-center tracking-[0.12em] mt-4 uppercase" style={{ color: '#b5a5c8' }}>
              {config.productName}
              {popular && ` · ${popular.name}`}
            </span>
          </div>
        </div>
      </section>

      {/* ============ TRUST BAR ============ */}
      {im.trust?.length > 0 && (
        <div className="border-y" style={{ background: shade(BG, 6), borderColor: `${P}35` }}>
          <div className={`${wrap} grid grid-cols-2 lg:grid-cols-4 gap-y-5 py-5`}>
            {im.trust.slice(0, 4).map((x, i) => {
              const C = icon(x.icon, i);
              return (
                <div key={i} className={`flex items-start sm:items-center gap-2 sm:gap-3 px-2 sm:px-4 ${i < 3 ? 'lg:border-r' : ''}`} style={{ borderColor: `${P}35` }}>
                  <C className="w-7 h-7 sm:w-8 sm:h-8 shrink-0" style={{ color: P }} strokeWidth={1.8} />
                  <div className="min-w-0">
                    <b className="block text-[11px] sm:text-[14px] leading-tight uppercase text-white">{plain(x.title)}</b>
                    <span className="block text-[11px] sm:text-[12px] leading-snug mt-[3px]" style={{ color: '#c3b7cf' }}>{plain(x.text)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ============ WHY CHOOSE IT ============ */}
      {im.benefits?.length > 0 && (
        <section id="vl-details" className={`${wrap} py-14 sm:py-16`}>
          <Head title={im.benefitsTitle} />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5">
            {im.benefits.slice(0, 4).map((b, i) => (
              <article key={i} className="relative min-w-0 rounded-2xl border px-4 pt-5 pb-4 sm:px-5 sm:py-6 text-center" style={{ background: `linear-gradient(135deg, ${shade(PANEL, 6)}, ${shade(BG, 3)})`, borderColor: SOFT, boxShadow: `0 8px 28px -18px ${P}99` }}>
                <span className="absolute right-3 top-2.5 text-[10px]" style={{ color: '#9882b4' }}>{String(i + 1).padStart(2, '0')}</span>
                <div className="text-[32px] sm:text-[36px] leading-none mb-3 sm:mb-3.5" style={{ color: P }}>{SYMBOLS[i % 4]}</div>
                <h3 className="text-[14px] sm:text-[18px] font-bold leading-tight mb-2 sm:mb-2.5" style={head}>{plain(b.title)}</h3>
                <p className="text-[13px] sm:text-[14px] leading-[1.45]" style={{ color: '#bfb2ce' }}>{plain(b.text)}</p>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* ============ REVIEWS ============ */}
      {reviews.length > 0 && (
        <section id="vl-reviews" className={`${wrap} py-14 sm:py-16`}>
          <Head title="Lo que dicen **nuestros clientes**" sub="Experiencias compartidas por nuestros clientes." />
          <div className="flex sm:grid sm:grid-cols-2 lg:grid-cols-3 gap-4 overflow-x-auto sm:overflow-visible snap-x snap-mandatory pb-4 sm:pb-0 px-0.5" tabIndex={0} aria-label="Opiniones de clientes">
            {reviews.slice(0, 6).map((r) => (
              <article key={r.id} className="flex-[0_0_90%] sm:flex-auto snap-start min-w-0 flex flex-col gap-3 p-5 rounded-2xl border" style={{ background: `linear-gradient(140deg, ${shade(PANEL, 8)}, ${PANEL})`, borderColor: `${P}35` }}>
                <div className="flex items-center gap-3">
                  {r.avatar ? (
                    <img src={r.avatar} alt={r.author} className="w-16 h-16 rounded-full object-cover shrink-0" style={{ boxShadow: `0 0 0 2px ${P}` }} loading="lazy" />
                  ) : (
                    <span className="w-16 h-16 rounded-full shrink-0 flex items-center justify-center text-[22px] font-bold" style={{ background: `${P}26`, color: P, boxShadow: `0 0 0 2px ${P}` }}>
                      {(r.author || 'C').trim().charAt(0).toUpperCase()}
                    </span>
                  )}
                  <div className="min-w-0">
                    <b className="block text-[14px] leading-snug text-white">{r.author}</b>
                    {r.location && <small className="block text-[12px] mt-[3px]" style={{ color: '#b8a7ca' }}>{r.location}</small>}
                  </div>
                </div>
                <blockquote className="text-[14px] leading-[1.625]" style={{ color: '#e1d6ec' }}>{r.comment}</blockquote>
              </article>
            ))}
          </div>
          {reviews.length > 1 && <p className="sm:hidden text-center text-[11px] mt-2" style={{ color: shade(P, 20) }}>Desliza para leer las experiencias →</p>}
        </section>
      )}

      {/* ============ PACKAGES ============ */}
      <section id="vl-offers" className="py-14 sm:py-16" style={{ background: `linear-gradient(180deg, transparent, ${P}0E, transparent)` }}>
        <div className={wrap}>
          <Head title={im.packagesTitle || 'Elige tu **paquete**'} sub={im.packagesSubtitle} />
          <div className={`grid gap-[30px] sm:gap-5 ${combos.length >= 3 ? 'sm:grid-cols-2 lg:grid-cols-3' : combos.length === 2 ? 'sm:grid-cols-2 max-w-4xl mx-auto' : 'max-w-md mx-auto'}`}>
            {combos.map((c) => {
              const featured = c.id === popular?.id && combos.length > 1;
              const bullets = packBullets(c);
              const saving = c.regularPrice > c.promoPrice ? c.regularPrice - c.promoPrice : 0;
              return (
                <article
                  key={c.id}
                  className={`relative flex flex-col p-5 sm:p-6 rounded-2xl border-2 min-w-0 ${featured ? 'sm:-translate-y-3' : ''}`}
                  style={featured ? { borderColor: P, background: `linear-gradient(150deg, ${shade(P, -72)}, ${shade(BG, 5)} 75%)`, boxShadow: `0 10px 40px -12px ${P}55` } : { borderColor: 'rgba(255,255,255,.1)', background: PANEL }}
                >
                  {(featured || c.badge) && (
                    <span className="absolute -top-3.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md px-3 py-1 text-[13px] sm:text-[14px] font-extrabold leading-snug text-white" style={{ background: P, color: T.onPrimary }}>
                      ✦ {(c.badge || 'Más vendido').toUpperCase()}
                    </span>
                  )}
                  <h3 className="text-[26px] sm:text-[30px] font-black leading-[0.95] text-center mt-2 mb-3 sm:my-3 uppercase" style={head}>{c.name}</h3>
                  <div className="flex items-center gap-4 mb-4">
                    <div className="shrink-0 w-28 h-28 sm:w-32 sm:h-32 rounded-xl overflow-hidden" style={{ background: `radial-gradient(ellipse, ${P}1F, transparent 70%)` }}>
                      <img src={packImage(c)} alt={c.name} className="w-full h-full object-contain" loading="lazy" decoding="async" />
                    </div>
                    <ul className="text-[13px] leading-snug" style={{ color: '#c9bcd8' }}>
                      {(bullets.length ? bullets : [c.units > 1 ? `${c.units} unidades` : 'Ideal para comenzar', shipping, 'Pagas al recibir']).map((b, i) => (
                        <li key={i} className="flex gap-2 items-start py-1">
                          <Check className="w-4 h-4 shrink-0 mt-px" style={{ color: P }} strokeWidth={2.5} /> {plain(b)}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <p className={`mt-auto text-[14px] leading-snug text-center min-h-[20px] ${featured && saving ? 'line-through' : ''}`} style={{ color: '#afa1bf' }}>
                    {saving ? `${c.units > 1 ? `${c.units} individuales` : 'Precio normal'}: ${money(c.regularPrice)}` : 'Presentación individual'}
                  </p>
                  <div className="text-[32px] sm:text-[34px] font-black leading-[1.1] text-center my-1 tracking-[-0.035em] tabular-nums">
                    {num(c.promoPrice)} <small className="text-[21px] sm:text-[23px] text-white">{cur}</small>
                  </div>
                  <p className="text-center text-[12px] font-bold min-h-[18px] mb-4" style={{ color: GOLD }}>
                    {saving ? `${c.units > 1 ? `${num(Math.round(c.promoPrice / c.units))} ${cur} c/u · ` : ''}Ahorras ${num(saving)}*` : c.savingsText || ''}
                  </p>
                  <Btn comboId={c.id} wide />
                </article>
              );
            })}
          </div>
          {anySaving && <p className="text-[10px] sm:text-[11px] text-center mt-6 mx-auto max-w-[850px]" style={{ color: '#9b8ba9' }}>*Ahorro frente al precio normal. Precios en {cur === 'COP' ? 'pesos colombianos' : cur}.</p>}
        </div>
      </section>
      <div className={`${wrap} flex flex-wrap justify-center gap-x-4 sm:gap-x-5 gap-y-2 pb-8 sm:pb-9 text-[12px] sm:text-[13px]`} style={{ color: '#c7b8d5' }}>
        <span>✓ Pagas en efectivo al recibir</span>
        <span>✓ {shipping}</span>
        {config.guaranteeDays > 0 && <span>✓ Garantía de {config.guaranteeDays} días</span>}
      </div>

      {/* ============ HOW CASH ON DELIVERY WORKS ============ */}
      <section className="py-14 sm:py-16 border-y" style={{ background: `radial-gradient(ellipse at 90% 30%, ${shade(P, -50)}45, transparent 60%), ${shade(BG, 4)}`, borderColor: `${P}30` }}>
        <div className={wrap}>
          <Kicker>Cómo funciona</Kicker>
          <h2 className="text-[30px] sm:text-[42px] font-extrabold leading-[1.1] mb-3" style={head}>
            Pides hoy. <span style={{ color: P }}>Pagas cuando llega.</span>
          </h2>
          <p className="text-[15px] mb-6" style={{ color: '#cdbfda' }}>Tu plata se queda contigo hasta que el pedido llegue a tu puerta.</p>
          <div className="grid sm:grid-cols-3 gap-3">
            {[
              ['Haces el pedido', 'Nombre, teléfono y dirección. Nada de tarjeta. Completa el formulario de contraentrega.'],
              ['Te escribimos para confirmar', 'Te contactamos por WhatsApp para verificar la dirección y coordinar la entrega. Si algo no cuadra, lo arreglamos ahí.'],
              ['Pagas en la puerta', 'Le pagas al mensajero cuando recibes tu pedido.'],
            ].map(([h, p], i) => (
              <article key={i} className="rounded-2xl border p-5" style={{ background: `linear-gradient(135deg, ${shade(P, -75)}, ${shade(BG, 5)})`, borderColor: `${P}40` }}>
                <b className="grid place-items-center w-[34px] h-[34px] rounded-full mb-4 text-white" style={{ background: shade(P, -22) }}>{i + 1}</b>
                <h3 className="text-[18px] font-bold leading-tight mb-2.5" style={head}>{h}</h3>
                <p className="text-[14px] leading-relaxed" style={{ color: '#c5b5d4' }}>{p}</p>
              </article>
            ))}
          </div>
          <div className="border-t mt-10 sm:mt-12 pt-8 sm:pt-10" style={{ borderColor: `${P}35` }}>
            <Kicker>Cómo te llega</Kicker>
            <h2 className="text-[30px] sm:text-[42px] font-extrabold leading-[1.1]" style={head}>
              {freeShipping ? (
                <>
                  El envío lo <span style={{ color: P }}>ponemos nosotros.</span>
                </>
              ) : (
                <>
                  Te llega <span style={{ color: P }}>a la puerta.</span>
                </>
              )}
            </h2>
            <div className="grid sm:grid-cols-2 gap-3 mt-5">
              {[
                [shipping, freeShipping ? 'A todo el país y con cualquier pedido, así sea una sola unidad.' : 'El valor depende de tu ciudad: te lo confirmamos antes de despachar.'],
                ['Sigue tu pedido', 'Te enviamos el número de guía de la transportadora para que sepas dónde va.'],
              ].map(([h, p], i) => (
                <article key={i} className="rounded-2xl border p-5" style={{ background: `linear-gradient(135deg, ${shade(P, -75)}, ${shade(BG, 5)})`, borderColor: `${P}40` }}>
                  <h3 className="text-[18px] font-bold leading-tight mb-2.5" style={head}>{h}</h3>
                  <p className="text-[14px] leading-relaxed" style={{ color: '#c5b5d4' }}>{p}</p>
                </article>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ============ FAQ ============ */}
      {config.faqs?.length > 0 && (
        <section id="vl-faq" className="w-full max-w-[768px] mx-auto px-4 py-14 sm:py-16">
          <Kicker className="text-center">Información para decidir</Kicker>
          <h2 className="text-center text-[30px] sm:text-[42px] font-extrabold leading-[1.1] mb-8" style={head}>
            <Hl text={im.faqTitle || 'Resolvemos **tus dudas.**'} />
          </h2>
          {config.faqs.map((f) => (
            <details key={f.id} className="rounded-xl border my-2.5 overflow-hidden" style={{ background: shade(BG, 5), borderColor: `${P}30` }}>
              <summary className="cursor-pointer px-5 py-4 text-[15px] font-bold uppercase" style={{ color: '#eee4ff' }}>{plain(f.question)}</summary>
              <p className="px-5 pb-[18px] text-[14px] leading-relaxed" style={{ color: '#b8aaca' }}>{plain(f.answer)}</p>
            </details>
          ))}
        </section>
      )}

      {/* ============ LAST CALL ============ */}
      <section className="py-12 sm:py-14 border-y bg-cover bg-center" style={{ backgroundImage: `linear-gradient(0deg, ${BG}, ${BG}A0), ${bgPic}`, borderColor: `${P}36` }}>
        <div className={`${wrap} grid sm:grid-cols-2 gap-6 sm:gap-8 items-center text-center sm:text-left`}>
          <img src={packImage(popular)} alt={config.productName} className="w-full max-w-[320px] sm:max-w-[420px] mx-auto h-auto" loading="lazy" decoding="async" />
          <div>
            <Kicker>{plain(im.finalBadge) || 'Elige tu presentación'}</Kicker>
            <h2 className="text-[30px] sm:text-[42px] font-extrabold leading-[1.1] mb-3 uppercase" style={head}>
              {config.productName}
              <br />
              <span style={{ color: P }}>{plain(im.finalTitle) || 'Elige tu pack'}</span>
            </h2>
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-5 gap-y-3 text-[14px] my-6" style={{ color: '#c9b9d8' }}>
              {combos.slice(0, 3).map((c, i) => (
                <React.Fragment key={c.id}>
                  {i > 0 && <i className="not-italic" style={{ color: GOLD }}>✦</i>}
                  <span>
                    {c.name}
                    <b className="block text-[28px] text-white">{num(c.promoPrice)}</b>
                  </span>
                </React.Fragment>
              ))}
            </div>
            <Btn comboId={popular?.id} label="Realizar la compra" arrow className="w-full sm:w-auto" />
          </div>
        </div>
      </section>

      {/* ============ FOOTER ============ */}
      <footer className={`${wrap} flex flex-wrap justify-between items-center gap-4 sm:gap-6 py-7 text-[12px]`} style={{ color: '#9d8eaf' }}>
        <span className="text-[17px] font-extrabold" style={{ color: '#ddd0eb' }}>
          {words.join(' ')} <small className="text-[10px] ml-3 font-normal">© {new Date().getFullYear()}</small>
        </span>
        <span className="flex flex-wrap gap-5">
          <span>Pago contraentrega</span>
          <span>{shipping}</span>
          <span>Compra segura</span>
        </span>
      </footer>
    </div>
  );
}
