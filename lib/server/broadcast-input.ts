// The template, data and photo of a mass send as the panel sends them, checked. Used to create one and to test it.
import { BroadcastError, templateOptions } from '@/lib/server/broadcasts';
import type { VarSource } from '@/lib/broadcast';

export async function chosenTemplate(b: any) {
  const options = await templateOptions();
  const t = options.find((x) => x.name === b.template?.name && x.lang === b.template?.lang) || options.find((x) => x.name === b.template?.name);
  if (!t) throw new BroadcastError('Elige una plantilla aprobada.');
  if (!t.supported) throw new BroadcastError(`Esa plantilla no se puede usar en un envío masivo: ${t.why}`);
  const vars: VarSource[] = (Array.isArray(b.vars) ? b.vars : []).slice(0, t.vars).map((v: any) =>
    v?.kind === 'col' && Number.isInteger(v.col) && v.col >= 0 ? { kind: 'col', col: v.col } : v?.kind === 'text' ? { kind: 'text', text: String(v.text || '').slice(0, 200) } : { kind: 'name' },
  );
  if (vars.length < t.vars) throw new BroadcastError(`La plantilla tiene ${t.vars} datos variables: elige qué va en cada uno.`);
  if (vars.some((v) => v.kind === 'text' && !v.text.trim())) throw new BroadcastError('Escribe el texto fijo de cada dato variable.');
  const image = String(b.image || '').trim();
  if (t.imageHeader && !/^https:\/\/\S+\.(jpe?g|png)(\?\S*)?$/i.test(image)) throw new BroadcastError('Esta plantilla lleva una foto arriba: súbela o pega su enlace (https, .jpg o .png).');
  return { t, vars, image: t.imageHeader ? image : undefined };
}
