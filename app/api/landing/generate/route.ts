import { NextRequest, NextResponse } from 'next/server';
import { generateJSON, imagePart, resolveApiKey, GeminiError, GeminiPart } from '@/lib/gemini';
import { ICON_NAMES, GeneratedCopy } from '@/lib/landing-ai';
import { ClaudeLandingError, claudeLandingAvailable, writeLandingWithClaude } from '@/lib/server/landing-claude';
import { currentOrgId } from '@/lib/server/tenant';
import { cloudEnabled } from '@/lib/server/db';

// Gemini can be slow when saturated; Vercel allows up to 300 s with Fluid compute.
export const maxDuration = 300;

const S = { type: 'STRING' } as const;
const strArr = (n: number) => ({ type: 'ARRAY', items: S, minItems: n, maxItems: n });
const objArr = (n: number, properties: Record<string, unknown>) => ({
  type: 'ARRAY',
  minItems: n,
  maxItems: n,
  items: { type: 'OBJECT', properties, required: Object.keys(properties) },
});
const icon = { type: 'STRING', enum: [...ICON_NAMES] };

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    productName: S,
    category: S,
    eyebrow: S,
    headline: S,
    subheadline: S,
    heroBullets: strArr(3),
    ctaText: S,
    discountBadge: S,
    urgencyText: S,
    painTitle: S,
    painPoints: objArr(3, { icon, title: S, text: S }),
    solutionTitle: S,
    solutionText: S,
    benefits: objArr(4, { icon, title: S, description: S }),
    benefitBlocks: objArr(3, { title: S, text: S, bullets: strArr(3), imagePrompt: S }),
    stats: objArr(3, { value: S, label: S }),
    howItWorksTitle: S,
    howItWorks: objArr(3, { title: S, text: S }),
    comparisonTitle: S,
    comparison: objArr(5, { feature: S, us: S, others: S }),
    faqs: objArr(5, { question: S, answer: S }),
    guaranteeText: S,
    finalCtaTitle: S,
    finalCtaText: S,
    seoTitle: S,
    seoDescription: S,
    featureChips: objArr(4, { icon, text: S }),
    painTags: strArr(2),
    productDetails: S,
    shippingInfo: S,
    design: {
      type: 'OBJECT',
      properties: {
        primary: S,
        accent: S,
        dark: S,
        light: S,
        vibe: { type: 'STRING', enum: ['bold', 'luxury', 'fresh', 'tech', 'warm'] },
      },
      required: ['primary', 'accent', 'dark', 'light', 'vibe'],
    },
    heroImagePrompt: S,
    solutionImagePrompt: S,
  },
};
(SCHEMA as any).required = Object.keys(SCHEMA.properties);

const SECTION_KINDS = ['hero', 'offer', 'problem', 'benefits', 'features', 'how_to', 'comparison', 'testimonials', 'guarantee', 'shipping', 'cta'];
// "Secciones de imagen": the same page data plus an art concept and the designed sections Nano Banana will draw.
const SECTIONS_SCHEMA = {
  type: 'OBJECT',
  properties: {
    ...SCHEMA.properties,
    concept: { type: 'OBJECT', properties: { name: S, artDirection: S }, required: ['name', 'artDirection'] },
    sections: {
      type: 'ARRAY',
      minItems: 6,
      maxItems: 8,
      items: {
        type: 'OBJECT',
        properties: {
          kind: { type: 'STRING', enum: SECTION_KINDS },
          alt: S,
          prompt: S,
          aspect: { type: 'STRING', enum: ['3:4', '1:1', '9:16', '4:3'] },
          useReviewImages: { type: 'BOOLEAN' },
        },
        required: ['kind', 'alt', 'prompt', 'aspect', 'useReviewImages'],
      },
    },
  },
};
(SECTIONS_SCHEMA as any).required = Object.keys(SECTIONS_SCHEMA.properties);

// "Impacto Premium": the same page data plus the content of the dark, high-contrast template.
const ICON_ENUM = { type: 'STRING', enum: [...ICON_NAMES] };
const IMPACT_SCHEMA = {
  type: 'OBJECT',
  properties: {
    ...SCHEMA.properties,
    impact: {
      type: 'OBJECT',
      properties: {
        topBar: S,
        heroKicker: S,
        heroTitle: S,
        heroText: S,
        heroBullets: strArr(4),
        trust: objArr(4, { icon: ICON_ENUM, title: S, text: S }),
        benefitsTitle: S,
        benefits: objArr(4, { icon: ICON_ENUM, title: S, text: S }),
        ingredientsTitle: S,
        ingredientsSubtitle: S,
        ingredients: objArr(4, { name: S, text: S, imagePrompt: S }),
        packagesTitle: S,
        packagesSubtitle: S,
        packBullets: { type: 'ARRAY', items: { type: 'OBJECT', properties: { units: S, bullets: strArr(3) }, required: ['units', 'bullets'] } },
        faqTitle: S,
        finalTitle: S,
        finalText: S,
        finalBadge: S,
        heroImagePrompt: S,
        packImagePrompt: S,
        spotlightTitle: S,
        routine: {
          type: 'OBJECT',
          properties: { title: S, text: S, weeksTitle: S, weeks: objArr(3, { label: S, text: S }), imagePrompt: S },
          required: ['title', 'text', 'weeksTitle', 'weeks', 'imagePrompt'],
        },
        howTo: {
          type: 'OBJECT',
          properties: { title: S, steps: objArr(3, { title: S, text: S }), imagePrompt: S },
          required: ['title', 'steps', 'imagePrompt'],
        },
      },
    },
  },
};
(IMPACT_SCHEMA.properties.impact as any).required = Object.keys(IMPACT_SCHEMA.properties.impact.properties);
(IMPACT_SCHEMA as any).required = Object.keys(IMPACT_SCHEMA.properties);

// What changes per look of the page (lib/landing-styles.ts): the feel, the voice, the palette and the pictures.
const STYLE_BRIEF: Record<string, { name: string; look: string; voice: string; palette: string; hero: string; pack: string; ingredient: string }> = {
  impact: {
    name: 'IMPACTO PREMIUM',
    look: 'oscura, de alto contraste y de respuesta directa: titulares enormes en mayúsculas cursivas, una palabra resaltada en el color de la marca, botones grandes "ORDENAR AHORA", insignias, sellos y mucha energía',
    voice: 'Directo, emocional y seguro. Frases muy cortas que se leen en 2 segundos en el celular.',
    palette: `- "dark": fondo casi negro con un matiz del producto (ej. #0B0B0F, #0A0F0B, #120A0A). Nunca claro.
- "primary": color de impacto para botones y resaltados, tomado del producto o de su categoría (rojo intenso, naranja, dorado, verde lima, azul eléctrico, fucsia…). Debe verse muy fuerte sobre el negro.
- "accent": un segundo tono para brillos y detalles. "light": un gris muy oscuro para tarjetas (ej. #16161C). vibe: "bold".`,
    hero: 'una foto publicitaria HORIZONTAL: una persona real del público objetivo (edad y estilo acordes), segura y atractiva, a la izquierda, y el producto (idéntico a la referencia) grande a la derecha sobre un pedestal o superficie, fondo oscuro con luz dramática del color primary, humo o textura sutil',
    pack: 'black volcanic rock pedestal, rim light in the brand color, subtle smoke',
    ingredient: 'dark background, dramatic side light',
  },
  blast: {
    name: 'EXPLOSIVO',
    look: 'roja y amarilla, ruidosa y llena de energía, estilo oferta de televisión: títulos gigantes en mayúsculas cursivas, palabras resaltadas en amarillo, sello de descuento en forma de estrella, cintas amarillas inclinadas y botones amarillos enormes',
    voice: 'Muy enérgico y entusiasta, con exclamaciones (¡…!) en títulos y botones, frases cortísimas y verbos de acción ("Desata", "Pídelo", "Aprovecha"). Nunca vulgar.',
    palette: `- La paleta de esta plantilla es fija (rojo intenso y amarillo): pon "primary" "#FFD21A", "accent" "#E3141C", "dark" "#7A0B0B", "light" "#140707", vibe "bold".`,
    hero: 'una foto publicitaria 4:3 llena de energía: una persona real del público objetivo con expresión de fuerza y entusiasmo y el producto (idéntico a la referencia) grande en primer plano en el centro, fondo rojo intenso con rayos de luz, chispas y brillo naranja, iluminación dramática',
    pack: 'glossy red background with bright yellow light burst and sparks',
    ingredient: 'bright clean light on a deep red background',
  },
  noir: {
    name: 'LUJO NOIR',
    look: 'negra y dorada, elegante y exclusiva, como una marca de lujo: títulos en letras romanas mayúsculas doradas, detalles finos dorados, mármol negro, mucho espacio y calma',
    voice: 'Elegante, seguro y aspiracional, como una marca de lujo. Pocas palabras, sin exclamaciones ni gritos, nada de "¡OFERTA!". Habla de exclusividad, calidad y de sentirse en su mejor versión.',
    palette: `- "primary": un dorado, champaña o bronce (ej. #C9A25C, #D4AF6A, #B08D57). "accent": un dorado más claro. "dark": negro cálido (#0A0907). "light": #15120E. vibe: "luxury".`,
    hero: 'una foto publicitaria HORIZONTAL cinematográfica: a la IZQUIERDA una persona real del público objetivo, elegante y segura, en blanco y negro cálido con luz dorada; a la DERECHA el producto (idéntico a la referencia) sobre una roca o pedestal de mármol negro con vetas doradas; el CENTRO del cuadro queda oscuro y vacío para el título; fondo negro con humo suave y reflejos dorados',
    pack: 'black marble pedestal with gold veins, warm golden rim light, dark smoky background',
    ingredient: 'black marble surface, warm golden light, luxurious mood',
  },
  clinic: {
    name: 'CLÍNICO LIMPIO',
    look: 'blanca y azul, limpia, ordenada y muy confiable, como la página de un laboratorio o una marca de cuidado: mucho blanco, títulos firmes en minúscula, íconos finos y tarjetas suaves',
    voice: 'Claro, calmado y confiable. Explica beneficios de forma concreta, sin exclamaciones ni exageraciones. Nada de jerga médica ni promesas de salud. Los títulos van en tipo oración (no todo en mayúsculas).',
    palette: `- "primary": un azul profundo, azul pizarra o verde petróleo que combine con el producto (ej. #2F4A66, #1E3A5F, #1F5F5B). Debe verse bien sobre blanco. "accent": un verde o azul suave. "dark": #0F1B2D. "light": #F2F6FA. vibe: "fresh".`,
    hero: 'una foto publicitaria 4:3 luminosa y limpia: el producto (idéntico a la referencia) centrado sobre un pedestal de piedra clara, con hojas verdes y cristalería de laboratorio desenfocada, fondo blanco con luz natural suave y sombras delicadas; sin personas',
    pack: 'light stone pedestal, soft daylight, white background with a green leaf',
    ingredient: 'clean white background, soft daylight, scientific glass dish',
  },
  neon: {
    name: 'NEÓN FUTURISTA',
    look: 'azul muy oscuro con brillos neón cian y morado, tecnológica y moderna: tarjetas de vidrio, bordes que brillan, títulos en mayúsculas cursivas y botones con degradado',
    voice: 'Moderno y tecnológico, con palabras como "activa", "siguiente nivel", "rendimiento", "enfoque". Frases cortas y seguras. Nada de cifras o porcentajes de mejora inventados.',
    palette: `- "primary": un neón brillante (cian #22D3EE, verde lima, azul eléctrico). "accent": un segundo neón que contraste (morado #A855F7, fucsia). "dark": #060B1A. "light": #0D1631. vibe: "tech".`,
    hero: 'una foto publicitaria 4:3 futurista: el producto (idéntico a la referencia) centrado sobre una plataforma holográfica que brilla, con anillos de luz cian y morada, partículas y líneas digitales, fondo azul marino muy oscuro; puede haber una persona del público objetivo de perfil al fondo con luz neón',
    pack: 'glowing holographic platform, cyan and purple neon rim light, dark navy background',
    ingredient: 'dark navy background with soft cyan and purple neon glow',
  },
  botanic: {
    name: 'BOTÁNICO NOCTURNO',
    look: 'negra con verde lima, natural y moderna: títulos gruesos en mayúsculas con la segunda línea en verde lima, tarjetas oscuras con borde verde, líneas finas como venas o ramas que brillan, la mejor oferta (cantidad, precio y % de ahorro) en la portada',
    voice: 'Cercano, calmado y seguro, como una marca de bienestar natural. Frases cortas y concretas, sin exclamaciones ni gritos. Habla de rituales, rutina y sentirse bien.',
    palette: `- "primary": un verde lima brillante (ej. #A3E461, #B5F26A) u otro color claro y vivo del producto que se vea fuerte sobre negro. "accent": el mismo. "dark": #060907. "light": #0E1711. vibe: "bold".`,
    hero: 'una foto publicitaria CUADRADA: una persona real del público objetivo de espaldas o de perfil, con piel iluminada, sobre fondo negro, con líneas verdes finas y brillantes como venas o raíces sobre la piel; el producto (idéntico a la referencia) grande en el centro, en primer plano; la parte de ABAJO queda oscura y despejada para el título',
    pack: 'dark background with thin glowing lime-green botanical lines, soft green rim light',
    ingredient: 'close-up on a warm cream background, natural light, inside a round frame',
  },
  violet: {
    name: 'VIOLETA NOCTURNO',
    look: 'negra con violeta y detalles dorados, elegante y confiable: título gigante con el nombre del producto y una segunda línea en violeta, etiquetas pequeñas doradas en mayúsculas, el pack más vendido con precio y % de ahorro en la portada, tarjetas numeradas 01-04, y una sección que explica el pago contra entrega',
    voice: 'Calmado, claro y confiable, como una marca de bienestar. Frases cortas, sin exclamaciones ni promesas de resultados. Habla de rutina, hábitos y bienestar.',
    palette: `- "primary": un violeta brillante (ej. #A57AFA, #9B6BFF) u otro color vivo del producto que se vea fuerte sobre negro. "accent": un dorado suave (#DFC785). "dark": "#0B0913". "light": "#15111F". vibe: "bold".`,
    hero: 'un FONDO abstracto HORIZONTAL para la portada, SIN producto, SIN personas y SIN texto: textura oscura casi negra con tonos violeta, con formas brillantes relacionadas con el producto (por ejemplo, redes de neuronas o conexiones de luz para mente y enfoque, hojas o gotas para productos naturales); la mitad IZQUIERDA más oscura y despejada para el texto',
    pack: 'dark violet background with a soft purple halo ring and gentle glow, glossy studio light',
    ingredient: 'dark violet background, soft purple light',
  },
  sunny: {
    name: 'POP AMARILLO',
    look: 'amarilla con tarjetas café oscuro casi negro, alegre y llamativa: títulos muy gruesos con palabras resaltadas en una caja de color, botones amarillos o negros, la mejor oferta (cantidad, precio y % de ahorro) en la portada',
    voice: 'Alegre, directo y seguro, con mucha personalidad. Frases cortas que se leen en 2 segundos. Puede haber una exclamación, sin exagerar.',
    palette: `- "primary": un amarillo intenso (ej. #FFC20E, #FFCC00) o un color claro y vivo del producto. "accent": "#1F160C". "dark": "#120D07". "light": "#1F160C". vibe: "bold".`,
    hero: 'una foto publicitaria CUADRADA cálida y llamativa: una persona real del público objetivo con luz dorada sobre fondo oscuro, segura y atractiva, con el producto (idéntico a la referencia) en la escena; la mitad de ABAJO queda oscura y despejada para el título',
    pack: 'bright yellow studio background, soft shadow, glossy',
    ingredient: 'close-up on a clean light background, bright natural light',
  },
};

function impactBrief(b: any): string {
  const sb = STYLE_BRIEF[b.impactStyle] || STYLE_BRIEF.impact;
  const offers = (Array.isArray(b.offers) ? b.offers : []).filter((o: any) => o.units > 0 && o.price > 0);
  const regularUnit = Number(b.regularUnitPrice) || 0;
  const best = offers.length && regularUnit ? Math.max(...offers.map((o: any) => Math.round((1 - o.price / (regularUnit * o.units)) * 100))) : 0;
  return `

=== PLANTILLA "${sb.name}" (manda sobre el estilo y la paleta de arriba) ===
Es una landing de respuesta directa de las que más venden en Latinoamérica. Su look: ${sb.look}. El objetivo es CONVERTIR: cada texto empuja a pedir.

ESTILO (reemplaza "Voz de marca premium" y la regla de mayúsculas de arriba)
- ${sb.voice}
- Frases muy cortas que se leen en 2 segundos en el celular. Habla del deseo y del resultado en el día a día del cliente, en segunda persona.
- Usa **dobles asteriscos** en UNA palabra o dos de cada título para resaltarlas en color.
- Sin relleno, sin tecnicismos, sin frases genéricas que sirvan para cualquier producto.

PALETA (reemplaza la regla de "design" de arriba)
${sb.palette}

CAMPOS DE impact
- topBar: barra superior en una línea, máx. 12 palabras${b.impactStyle === 'botanic' || b.impactStyle === 'sunny' ? ', sin emojis, muy corta (ej. "Oferta válida en Colombia"); el contador va al lado' : b.impactStyle === 'violet' ? ', empieza con ✦ y destaca el pack más vendido (ej. "✦ Pack de 3: ahorra $99.000")' : b.impactStyle === 'noir' || b.impactStyle === 'clinic' ? ', sin emojis' : ', con un emoji al inicio (🔥 o ⚡)'}. Usa SOLO datos reales: ${best > 0 ? `el mayor descuento real es ${best}% (puedes decir "hasta ${best}% de descuento")` : 'no hay descuento real: no hables de descuentos'}; envío ${b.shippingType === 'calculated' ? 'según destino (no digas gratis)' : 'gratis'}; pago contraentrega.
- heroKicker: etiqueta de 3-5 palabras (ej. "Suplemento premium para hombres", "La crema que tu piel pedía").
- heroTitle: el gancho principal, 4 a 8 palabras, 2-3 líneas cortas separadas por " | " (ej. "Recupera tu **energía** | y tu confianza"). Resalta 1 palabra.
- heroText: 1-2 frases que venden el resultado y mencionan que pagas al recibir.
- heroBullets: 4 beneficios muy cortos (3-6 palabras) que empiezan con verbo o "Más…".
- trust: 4 sellos de confianza, cada uno con título de 2-3 palabras y texto de 2-4 palabras, usando datos reales: pago contraentrega ("Pagas al recibir"), envío (${b.shippingType === 'calculated' ? 'a todo el país' : 'gratis'}), garantía de ${b.guaranteeDays || 30} días, y uno propio del producto (ej. "Compra discreta", "Calidad premium", "Fácil de usar").
- benefitsTitle: "Beneficios de **${b.productName || 'el producto'}**" u otro título corto con palabra resaltada. benefits: 4 beneficios (título de 2-3 palabras en mayúsculas y 1 frase corta), cada uno con ícono.
- ingredientsTitle / ingredientsSubtitle / ingredients: si el producto tiene ingredientes o componentes (suplementos, cremas, alimentos, perfumes), los 4 principales que se vean en la foto o dio el vendedor, con 1 frase de para qué sirve. Si NO tiene ingredientes (aparatos, ropa, accesorios), usa 4 características o materiales clave y titula la sección acorde (ej. "Hecho para **durar**"). imagePrompt: en INGLÉS, foto macro de ESE ingrediente o material solo (sin el producto), ej. "raw maca roots and maca powder in a small wooden bowl".
- packagesTitle: "Elige tu **paquete**" u otro corto. packagesSubtitle: 1 frase que empuja a llevar más.
- packBullets: uno por cada oferta del vendedor (units = cantidad de esa oferta, como texto): 3 beneficios cortos de llevar esa cantidad (ej. "30 días de uso", "Mejor precio por unidad", "Ideal para compartir"). Calcula duraciones solo si el vendedor dio el uso; si no, no inventes días.
- faqTitle: "Preguntas **frecuentes**" u otro corto.
- finalTitle: cierre de 3-6 palabras con palabra resaltada (ej. "Recupera tu **energía** hoy"). finalText: 1-2 frases que invitan a pedir ya. finalBadge: 2-4 palabras para un sello (ej. "Oferta de hoy", "Pagas al recibir"); nada de "últimas unidades".
- heroImagePrompt: en INGLÉS, para ${sb.hero}. Sin texto.
- packImagePrompt: en INGLÉS, el escenario para las fotos de los paquetes, en este estilo (ej. "${sb.pack}").
- En cada ingredients[].imagePrompt agrega al final el ambiente del estilo: "${sb.ingredient}".
- spotlightTitle: título corto (3-6 palabras) para un bloque con la foto del producto y 3 de los heroBullets (ej. "Realza tu figura de forma **natural**").
- routine: title "Tu rutina, de la mañana a la noche" u otro corto; text: 1 frase que invita a usarlo siguiendo la etiqueta; weeksTitle "Qué observar semana a semana"; weeks: 3 filas (label "Semana 1", "Semana 2", "Semana 3") con algo cotidiano que la persona puede OBSERVAR (cómo se siente, cómo le queda la ropa…), nunca un resultado prometido ni cifras. imagePrompt: en INGLÉS, foto vertical 4:5 de una persona real del público objetivo en su día a día con el resultado deseado de forma natural (sin antes/después), fondo acorde al estilo; si el producto no se usa en una rutina, una persona usándolo.
- howTo: title "Cómo integrarlo a tu rutina" u otro corto; steps: 3 pasos (título de 2-4 palabras y 1 frase) con el modo de uso; si el vendedor no dio la porción, di "la porción indicada en la etiqueta" y no inventes cantidades. imagePrompt: en INGLÉS, foto vertical 3:4 de un detalle del producto en uso (ej. el gotero soltando una gota, la mano tomando una cápsula), fondo acorde al estilo, sin texto.

REGLAS DE PUBLICIDAD (obligatorio: si no se cumplen, Meta rechaza los anuncios)
- Nada de promesas sexuales, de "potencia", "rendimiento en la cama", tamaño, "aumenta la testosterona" ni similares. Para productos de hombres habla de energía, vitalidad, enfoque, confianza y bienestar.
- Nada de curar, tratar o prevenir enfermedades, bajar de peso en X días, "antes y después" ni resultados garantizados.
- Nada de testimonios, nombres de clientes, número de clientes, calificaciones, "más vendido del país" ni sellos de certificaciones que el vendedor no dio.
- Nada de escasez inventada ("últimas unidades", "solo quedan 3").`;
}

function sectionsBrief(b: any): string {
  const reviews = String(b.reviews || '').trim();
  const reviewImages = Number(b.reviewImagesCount) || 0;
  return `

=== MODO "SECCIONES DE IMAGEN" (además de los campos anteriores) ===
Eres también el DIRECTOR DE ARTE. La landing se mostrará como una columna de 6 a 8 piezas gráficas verticales (estilo landing de e-commerce latinoamericano de alto impacto: tipografía enorme y gruesa, insignias, cintas de precio, íconos en círculos, fondos con textura o degradados, el producto protagonista con luz y sombras reales, hojas/ingredientes/elementos flotando cuando tenga sentido). Nano Banana Pro dibujará cada pieza a partir de tu instrucción y de la foto real del producto.

concept:
- name: nombre corto del concepto visual (ej. "Bosque nocturno con neón lima").
- artDirection: en INGLÉS, la dirección de arte común a TODAS las secciones: paleta exacta en HEX (usa los colores de design), tipografías (describe estilo: condensada, redondeada, serif elegante, script…), tratamiento de fondos, estilo de íconos, luz, mood. Debe ser ÚNICA para este producto: inventa un concepto que nazca del producto, su público y sus colores. Nunca un estilo genérico ni el mismo de siempre: varía composición, fondos y tipografía de verdad.

sections (6 a 8, en orden de venta; el formulario de pedido con precios va DESPUÉS en la página, en texto real):
- Empieza con "hero" (promesa + producto protagonista) y termina con "cta".
- Elige el resto según el producto entre: offer, problem, benefits, features, how_to, comparison, guarantee, shipping${reviews ? ', testimonials' : ''}. No repitas tipos salvo benefits/features.
- aspect: "3:4" casi siempre (móvil); "1:1" para secciones cortas; "9:16" solo para el hero si quieres algo muy alto.
- alt: en español, lo que dice la sección en una frase.
- prompt: en INGLÉS, instrucción completa para Nano Banana: composición (qué va arriba, al centro, abajo), dónde está el producto (idéntico a la foto de referencia), elementos gráficos, fondo, y TODOS los textos en ESPAÑOL que deben aparecer, cada uno entre comillas dobles y escritos EXACTAMENTE como deben salir (con tildes). Máximo 25 palabras de texto visible por sección, frases cortas. Repite en cada prompt la paleta y la tipografía del concepto para que todas las piezas se vean de la misma marca. Pide "no other text, no watermarks, no fake logos".
- Precios: solo los de las ofertas del vendedor, escritos exactamente (formato $129.900). Si no hay descuento real, no muestres "precio antes".
- useReviewImages: true solo en la sección testimonials cuando haya capturas del vendedor; en las demás, false.

HONESTIDAD (obligatorio, también dentro de las imágenes):
- Nada de testimonios, nombres de clientes, caras de "clientes", calificaciones ni cantidades de clientes inventadas.${
    reviews
      ? `
- Hay reseñas REALES del vendedor; si haces la sección testimonials usa SOLO estas, con su texto y nombre tal cual (puedes acortar sin cambiar el sentido), con avatares de iniciales, no caras:
${reviews.slice(0, 2000)}`
      : `
- El vendedor no dio reseñas: NO hagas sección testimonials.`
  }${reviewImages ? `
- El vendedor subió ${reviewImages} captura(s) reales de clientes: en testimonials pide colocarlas como tarjetas o fotos enmarcadas, sin alterarlas.` : ''}
- Nada de "antes/después", cuerpos transformados ni resultados garantizados. Personas solo como modelos usando el producto, sin prometer resultados.
- Nada de promesas médicas, de adelgazar ni de curar. Nada de "stock limitado" o "últimas unidades" inventados.`;
}

// Lists keep the exact number of items the page layout expects (structured outputs can't enforce counts).
function fitCounts(value: any, schema: any): any {
  if (!schema || value == null) return value;
  if (schema.type === 'ARRAY' && Array.isArray(value)) {
    const items = value.map((v) => fitCounts(v, schema.items));
    return typeof schema.maxItems === 'number' ? items.slice(0, schema.maxItems) : items;
  }
  if (schema.type === 'OBJECT' && typeof value === 'object') {
    const out: any = { ...value };
    for (const [k, sub] of Object.entries(schema.properties || {})) out[k] = fitCounts(out[k], sub);
    return out;
  }
  return value;
}

// Enforced here too: no testimonials section unless the seller gave real reviews; review images only there.
function cleanSections(copy: any, b: any) {
  if (!Array.isArray(copy?.sections)) return copy;
  const hasReviews = Boolean(String(b.reviews || '').trim()) || Number(b.reviewImagesCount) > 0;
  const sections = copy.sections
    .filter((x: any) => x && SECTION_KINDS.includes(x.kind) && typeof x.prompt === 'string' && x.prompt.trim())
    .filter((x: any) => hasReviews || x.kind !== 'testimonials')
    .map((x: any) => ({ ...x, useReviewImages: x.kind === 'testimonials' && Number(b.reviewImagesCount) > 0 }));
  return { ...copy, sections };
}

function offersText(b: any): string {
  const offers = (Array.isArray(b.offers) ? b.offers : []).filter((o: any) => o.units > 0 && o.price > 0);
  if (!offers.length) return `1 unidad por ${b.promoPrice} ${b.currency}`;
  const list = offers.map((o: any) => `${o.units} ${o.units === 1 ? 'unidad' : 'unidades'} por ${o.price} ${b.currency}`).join('; ');
  const min = Math.min(...offers.map((o: any) => o.units));
  return min > 1 ? `${list}. Compra mínima: ${min} unidades.` : list;
}

function buildPrompt(b: any): string {
  return `Eres el director creativo de una marca DTC premium (estilo de las mejores tiendas Shopify) y vendes con pago contraentrega en ${b.country || 'Colombia'}.
Analiza la FOTO del producto y los DATOS del vendedor y escribe la ficha de producto completa para ESTE producto (nada genérico que sirva para cualquier otro).

Año actual: ${new Date().getFullYear()} (si mencionas un año, usa este).

DATOS DEL VENDEDOR
- Nombre: ${b.productName || '(dedúcelo de la foto)'}
- Descripción / notas: ${b.description || '(ninguna, dedúcelo de la foto)'}
- Público objetivo: ${b.audience || '(dedúcelo)'}
- Marca / tienda: ${b.brandName || '(no indicada; no inventes un nombre de marca, habla del producto)'}
- Ofertas del vendedor (son las ÚNICAS que existen): ${offersText(b)}
- Envío: ${b.shippingType === 'calculated' ? 'con costo según destino' : 'gratis'} · Pago contraentrega
- Garantía: ${b.guaranteeDays || 30} días
- Tono deseado: ${b.tone || 'cercano, seguro y sensorial'}

ESTILO DE ESCRITURA (muy importante)
- Voz de marca premium: calmada, segura, sensorial y concreta. Describe cómo se siente usar el producto y el resultado en el día a día.
- NADA de mayúsculas sostenidas, ni "¡OFERTA FLASH!", ni más de un signo de exclamación en toda la página.
- Frases cortas. Español neutro latinoamericano.
- En títulos de sección y en el headline marca UNA palabra clave con **dobles asteriscos** (ej. "Tu piel, **más luminosa** cada mañana"). En textos descriptivos puedes marcar 1-2 frases clave con **.

CAMPOS
- productName: nombre comercial del producto (máx. 6 palabras).
- eyebrow: frase corta tipo etiqueta que resume la promesa (máx. 5 palabras, sin mayúsculas sostenidas).
- headline: promesa principal (máx. 10 palabras). subheadline: 1-2 frases con el beneficio central y el pago contraentrega.
- featureChips: 4 ventajas muy cortas (2-4 palabras) con icono.
- painTitle: pregunta que conecta con el problema. painTags: 2 problemas en 1-3 palabras (se muestran como etiquetas sobre una imagen). painPoints: 3 problemas concretos.
- solutionTitle / solutionText: cómo el producto resuelve esos problemas (2-3 frases sensoriales).
- benefits: 4 beneficios (título corto + 1 frase) para mostrar alrededor del producto.
- benefitBlocks: 3 bloques con título, 2-3 frases y 3 bullets cortos.
- howItWorks: 3 pasos de uso o de cómo notarás el cambio (título corto + 1 frase).
- comparison: 5 filas frente a "alternativas comunes" (sin nombrar marcas); "us" y "others" muy cortos.
- productDetails: 2-3 frases con qué incluye, materiales o especificaciones (solo lo que se ve o dio el vendedor).
- shippingInfo: 1-2 frases sobre envío y pago contraentrega.
- stats: 3 datos de la oferta o del producto (ej. "${b.guaranteeDays || 30} días" de garantía, "24-48 h" de entrega). NUNCA cifras de clientes.
- ctaText: máx. 4 palabras (ej. "Lo quiero", "Pedir el mío").
- urgencyText: mensaje breve para la barra superior sobre envío/pago (sin urgencia falsa).

REGLAS
- Usa SOLO características visibles en la foto o dadas por el vendedor. No inventes certificaciones, cifras técnicas, premios ni promesas médicas.
- NO inventes ofertas, descuentos, combos, 2x1, regalos ni cantidades distintas a las del vendedor. Si hay compra mínima, menciónala con naturalidad.
- NO inventes testimonios, número de clientes, calificaciones, porcentajes de satisfacción ni apariciones en prensa.
- FAQs: dudas reales de compra (uso, envío, pago contraentrega, garantía, para quién es).

DISEÑO
- design: paleta HEX tipo marca DTC, cálida y luminosa, inspirada en los colores reales del producto. "primary": color del botón principal (puede ser vivo, p. ej. amarillo, rosa, verde, coral). "accent": color secundario para detalles. "light": fondo pastel muy suave que combine (casi blanco con un toque de color). "dark": color de texto/sección oscura (no negro puro).
- vibe: el estilo que mejor encaja con el producto.

PROMPTS DE IMAGEN (en INGLÉS, se usarán con la foto del producto como referencia)
- heroImagePrompt: foto de producto tipo marca premium, el producto sobre una superficie o escena que combine con la paleta, luz natural suave.
- solutionImagePrompt: una persona del público objetivo usando el producto en un momento cotidiano, foto lifestyle realista y cálida.
- benefitBlocks[].imagePrompt: una escena distinta por beneficio que lo demuestre (detalle macro, uso, resultado).
- Nunca pidas texto, logos nuevos ni marcas de agua dentro de la imagen.`;
}

export async function POST(req: NextRequest) {
  let claudeNote: string | null = null;
  try {
    const body = await req.json();
    if (!body.imageBase64) {
      return NextResponse.json({ success: false, error: 'Sube una foto del producto.' }, { status: 400 });
    }
    const sectionsMode = body.mode === 'sections';
    const impactMode = body.mode === 'impact';
    const schema = sectionsMode ? SECTIONS_SCHEMA : impactMode ? IMPACT_SCHEMA : SCHEMA;
    const prompt = buildPrompt(body) + (sectionsMode ? sectionsBrief(body) : impactMode ? impactBrief(body) : '');

    // 1) Claude writes the page (copy, design and image prompts) when the store has it.
    const orgId = cloudEnabled() ? await currentOrgId().catch(() => null) : null;
    if (body.writer !== 'gemini') {
      try {
        const { copy, model } = await writeLandingWithClaude({ orgId, prompt, images: [body.imageBase64, ...(body.extraImages || []).slice(0, 2)], schema });
        return NextResponse.json({ success: true, copy: cleanSections(fitCounts(copy, schema), body), writer: 'claude', model });
      } catch (e) {
        claudeNote = e instanceof ClaudeLandingError ? e.message : String((e as Error)?.message || e);
        console.error('Landing con Claude', claudeNote);
      }
    }

    // 2) Gemini as the fallback writer.
    const apiKey = resolveApiKey(body.geminiApiKey);
    const parts: GeminiPart[] = [{ text: prompt }, imagePart(body.imageBase64)];
    for (const extra of (body.extraImages || []).slice(0, 2)) {
      try {
        parts.push(imagePart(extra));
      } catch {
        // ignore invalid extra images
      }
    }

    const copy = await generateJSON<GeneratedCopy>(apiKey, parts, schema);
    return NextResponse.json({ success: true, copy: cleanSections(copy, body), writer: 'gemini', claudeNote });
  } catch (err) {
    const status = err instanceof GeminiError ? err.status : 500;
    const raw = err instanceof Error ? err.message : 'Error interno';
    let message = raw;
    if (/^Falta la API Key/.test(raw)) message = raw;
    else if (/api key/i.test(raw)) message = 'Google rechazó la API Key. Revisa que esté bien copiada.';
    else if (status === 429)
      message = /per day/i.test(raw)
        ? 'Tu clave gratuita de Gemini agotó su límite diario en todos los modelos. Se renueva mañana, o activa la facturación para quitar el límite.'
        : 'Límite de uso de tu clave de Gemini alcanzado. Espera un minuto y vuelve a intentarlo.';
    else if (status >= 500) message = 'Google está saturado en este momento. Inténtalo de nuevo en unos minutos.';
    if (claudeNote) message = `Claude no pudo escribir la página (${claudeNote}) y Gemini tampoco: ${message}`;
    return NextResponse.json({ success: false, error: message, rawError: raw }, { status: status >= 400 ? status : 500 });
  }
}

// Lets the UI know whether a server-side Gemini key exists (hides the key field) and whether Claude writes the page.
export async function GET() {
  const orgId = cloudEnabled() ? await currentOrgId().catch(() => null) : null;
  return NextResponse.json({ serverKey: Boolean(process.env.GEMINI_API_KEY), claude: await claudeLandingAvailable(orgId) });
}
