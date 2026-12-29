'use client';

// Integraciones → API de conversaciones: keys that let another program read this store's chats. Read-only.
import React, { useEffect, useState } from 'react';
import { CheckCircle2, ClipboardCopy, KeyRound, Loader2, Trash2 } from 'lucide-react';

interface Key {
  id: string;
  name: string;
  tail: string;
  phones: boolean;
  files: boolean;
  createdAt: string;
  lastUsedAt?: string;
}
interface Info {
  canManage: boolean;
  max: number;
  base: string;
  keys: Key[];
}

async function call<T = any>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: 'no-store', ...init, headers: { 'Content-Type': 'application/json' } });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.success) throw new Error(d.error || `HTTP ${res.status}`);
  return d;
}
const when = (iso: string) => new Date(iso).toLocaleString('es-CO', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

// What the other program's developer needs. The key isn't here: it goes apart, by a private way.
const INSTRUCTIONS = (base: string) => `API DE CONVERSACIONES DE KONNEXA (solo lectura)

Dirección base: ${base}
Llave: en cada consulta, en el encabezado  Authorization: Bearer <llave>
La llave se entrega aparte. Guárdala en el servidor (variable de entorno o gestor de secretos), nunca en una página web, una app ni un repositorio. La API no responde a navegadores de otros sitios (sin CORS).

Ejemplo:
curl -H "Authorization: Bearer $KONNEXA_KEY" "${base}/conversaciones?limite=20"

CONSULTAS (todas GET, respuesta JSON)

1) /conversaciones
   Los chats, del más reciente al más antiguo.
   { "conversaciones": [ { "id", "canal": "whatsapp|messenger|instagram", "nombre", "celular", "ultimo_mensaje", "ultimo_mensaje_en", "cliente_escribio_en", "sin_leer", "etiquetas": [], "pedido": { "numero", "estado" } | null } ], "siguiente": "…" | null }

2) /conversaciones/{id}
   Un solo chat.

3) /conversaciones/{id}/mensajes
   Los mensajes de un chat, del más antiguo al más reciente.

4) /mensajes?desde=2026-01-31
   Los mensajes de todos los chats, del más antiguo al más reciente. «desde» es obligatorio. Sirve para tener una copia al día.
   { "mensajes": [ { "id", "conversacion", "fecha", "de": "cliente|tienda", "asesor", "tipo", "texto", "transcripcion", "ubicacion", "estado": "recibido|enviado|entregado|leido|fallido", "archivo": { "tipo", "formato", "nombre", "descargar", "enlace" } | null } ], "siguiente": "…" | null }

5) /mensajes/{id}/archivo
   La foto, audio, video o documento del mensaje (la dirección llega en "archivo.descargar"). Puede responder con una redirección. Solo si la llave tiene ese permiso; si no, "descargar" y "enlace" son null.

6) /mensajes/{id}/enlace
   Un enlace directo al mismo archivo, que abre sin la llave: sirve para mostrarlo en un visor.
   { "url", "vence_en": "…" | null, "formato" }
   Los archivos de los clientes llevan un enlace firmado que vence en 1 hora: pídelo desde tu servidor cuando lo vayas a mostrar y pide otro al vencer, no lo guardes. Los de la tienda no vencen (vence_en es null). Mientras no venza, cualquiera que tenga el enlace puede abrir el archivo.

CUÁNTO DURAN LOS ARCHIVOS DE LOS CLIENTES
   WhatsApp solo los garantiza 7 días. Con el permiso de archivos, Konnexa los guarda al poco tiempo de llegar y los conserva 12 meses. Los que WhatsApp ya había borrado antes de activar el permiso no se pueden recuperar (404). Si pesan más de 50 MB no se guardan: descárgalos con «descargar» en los primeros 7 días.

PARÁMETROS (1, 3 y 4)
- desde, hasta: 2026-01-31 (día en hora de Colombia, «hasta» incluye ese día) o 2026-01-31T15:00:00Z.
- limite: de 1 a 100 (50 si no se envía).
- cursor: para la página siguiente, repite la consulta con el valor de "siguiente". Si es null, no hay más.

PARA TENER UNA COPIA AL DÍA
Cada pocos minutos consulta /mensajes con «desde» 15 minutos antes de la última vez y recorre las páginas. Si el "id" ya existe, actualízalo: así entran los mensajes que llegaron tarde y los cambios de estado (entregado, leído).

TEN EN CUENTA
- Las fechas de las respuestas vienen en UTC.
- Si la llave no muestra celulares, llegan como 312•••7789, también dentro de los textos. Para reconocer un chat usa siempre su "id", que no cambia.
- Pueden agregarse campos nuevos: ignora los que no conozcas.
- Máximo 120 consultas por minuto.

ERRORES: { "error": "motivo" }
400 dato no válido · 401 llave no válida · 402 plan vencido · 403 sin permiso · 404 no existe · 429 demasiadas consultas (espera lo que diga Retry-After) · 500 falla temporal
`;

function Option({ on, onChange, title, text }: { on: boolean; onChange: (v: boolean) => void; title: string; text: string }) {
  return (
    <label className="flex items-start gap-2.5 min-h-10 cursor-pointer">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 w-4 h-4 shrink-0 accent-slate-900" />
      <span>
        <span className="block text-[13px] font-semibold text-slate-800">{title}</span>
        <span className="block text-[12px] text-slate-500">{text}</span>
      </span>
    </label>
  );
}

export default function ChatApi() {
  const [info, setInfo] = useState<Info | null>(null);
  const [name, setName] = useState('');
  const [phones, setPhones] = useState(false);
  const [files, setFiles] = useState(false);
  const [fresh, setFresh] = useState<{ name: string; key: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const load = () => call<Info>('/api/integrations/api').then(setInfo, (e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  const run = async (k: string, fn: () => Promise<unknown>) => {
    setBusy(k);
    setError(null);
    try {
      await fn();
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };
  const create = (e: React.FormEvent) => {
    e.preventDefault();
    run('new', async () => {
      const { key } = await call<{ key: string }>('/api/integrations/api', { method: 'POST', body: JSON.stringify({ name, phones, files }) });
      setFresh({ name: name.trim(), key });
      setName('');
      setPhones(false);
      setFiles(false);
    });
  };
  const remove = (k: Key) => {
    if (!window.confirm(`¿Eliminar la llave de «${k.name}»? Ese programa deja de ver tus conversaciones de inmediato.`)) return;
    run(k.id, () => call(`/api/integrations/api?id=${k.id}`, { method: 'DELETE' }));
  };
  const copy = (what: string, text: string) =>
    navigator.clipboard
      .writeText(text)
      .then(() => (setCopied(what), setTimeout(() => setCopied(null), 1500)))
      .catch(() => setError('No se pudo copiar. Selecciona el texto y cópialo a mano.'));
  const CopyIcon = ({ what }: { what: string }) => (copied === what ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> : <ClipboardCopy className="w-4 h-4 shrink-0" />);

  return (
    <div className="space-y-4 text-sm">
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <p className="text-[13px] text-slate-600">
          Deja que otro programa (un CRM, un tablero de informes, tu propio sistema) lea los chats de esta tienda. Solo lectura: no puede escribirles a tus clientes ni cambiar nada. Las notas internas del equipo no se comparten.
        </p>

        {!info && !error && <Loader2 className="w-4 h-4 animate-spin text-slate-300" />}
        {info && !info.canManage && <p className="text-[13px] text-slate-500">Solo el dueño o un administrador pueden ver y crear llaves.</p>}

        {info?.canManage && fresh && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 space-y-2">
            <p className="font-semibold text-emerald-900">Llave de «{fresh.name}»</p>
            <p className="text-[12.5px] text-emerald-900">Cópiala ahora: por seguridad no se vuelve a mostrar. Mándala por un canal privado, aparte de las instrucciones.</p>
            <button type="button" onClick={() => copy('key', fresh.key)} className="w-full flex items-center gap-2 rounded-lg border border-emerald-200 bg-white px-2.5 py-2 text-left font-mono text-[12px] break-all">
              <span className="flex-1 min-w-0">{fresh.key}</span>
              <CopyIcon what="key" />
            </button>
            <button type="button" onClick={() => setFresh(null)} className="min-h-10 text-[13px] font-semibold text-emerald-900 underline">
              Ya la guardé
            </button>
          </div>
        )}

        {info?.canManage && info.keys.length > 0 && (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {info.keys.map((k) => (
              <li key={k.id} className="flex items-center gap-3 p-3">
                <KeyRound className="w-4 h-4 text-slate-400 shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-slate-900 break-words">
                    {k.name} <span className="font-mono text-[11.5px] font-normal text-slate-400">…{k.tail}</span>
                  </p>
                  <p className="text-[12px] text-slate-500">
                    {k.phones ? 'Celulares completos' : 'Celulares ocultos'} · {k.files ? 'Con archivos' : 'Sin archivos'} · {k.lastUsedAt ? `Último uso: ${when(k.lastUsedAt)}` : 'Sin usar todavía'}
                  </p>
                </div>
                <button type="button" onClick={() => remove(k)} disabled={busy !== null} aria-label={`Eliminar la llave de ${k.name}`} className="w-10 h-10 shrink-0 rounded-lg text-red-600 hover:bg-red-50 flex items-center justify-center disabled:opacity-50">
                  {busy === k.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                </button>
              </li>
            ))}
          </ul>
        )}

        {info?.canManage && !fresh && info.keys.length < info.max && (
          <form onSubmit={create} className="space-y-3">
            <div>
              <label htmlFor="api-name" className="block text-[12.5px] font-semibold text-slate-700">
                ¿Quién va a usar la llave?
              </label>
              <input id="api-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Ej.: CRM de la agencia" className="mt-1 w-full max-w-sm h-10 rounded-lg border border-slate-200 px-3 text-[14px]" />
            </div>
            <Option on={phones} onChange={setPhones} title="Mostrar los celulares completos" text="Si no, salen como 312•••7789, también dentro de los mensajes." />
            <Option on={files} onChange={setFiles} title="Dejar descargar fotos, audios y documentos" text="Konnexa guarda los que envíen tus clientes durante 12 meses, porque WhatsApp los borra. Si no lo marcas, el programa solo sabe que el mensaje traía un archivo." />
            <button type="submit" disabled={busy !== null || !name.trim()} className="h-10 px-4 rounded-lg bg-slate-900 text-white text-[13px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50">
              {busy === 'new' && <Loader2 className="w-4 h-4 animate-spin" />} Crear llave
            </button>
          </form>
        )}
        {error && <p className="text-[13px] text-red-600">{error}</p>}
      </div>

      {info?.canManage && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <p className="font-semibold text-slate-900">Para el desarrollador</p>
          <p className="text-[13px] text-slate-600">Mándale estas instrucciones: traen la dirección, las consultas y ejemplos. No incluyen la llave.</p>
          <button type="button" onClick={() => copy('doc', INSTRUCTIONS(info.base))} className="h-10 px-3 rounded-lg border border-slate-200 text-[13px] font-semibold text-slate-800 inline-flex items-center gap-1.5 hover:bg-slate-50">
            <CopyIcon what="doc" /> {copied === 'doc' ? 'Instrucciones copiadas' : 'Copiar instrucciones'}
          </button>
        </div>
      )}

      {info?.canManage && (
        <p className="text-[12.5px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-4">
          Los chats tienen datos personales de tus clientes (nombres y direcciones, aunque ocultes los celulares). Antes de compartirlos con otra empresa, ten la autorización de tus clientes y un acuerdo escrito con quien los recibe (Ley 1581 de 2012). Crea una llave por programa: así puedes quitar una sin afectar las demás.
        </p>
      )}
    </div>
  );
}
