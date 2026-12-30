import { NextRequest } from 'next/server';
import { MAX_CALCS, cleanCalc, type SavedCalc } from '@/lib/calculator';
import { changeSetting } from '@/lib/server/db';
import { getCalcs, requireProfitAccess } from '@/lib/server/profit';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

type Row = { list: SavedCalc[] };

// Products worked out in the calculator, newest first.
export async function GET() {
  try {
    await requireProfitAccess();
    return ok({ calcs: await getCalcs() });
  } catch (e: any) {
    return failFrom(e);
  }
}

// Saves one: { id?, kind, name, data }. With the id of a saved one, it replaces it.
export async function POST(req: NextRequest) {
  try {
    await requireProfitAccess();
    const calc = cleanCalc(await req.json().catch(() => ({})));
    if (typeof calc === 'string') return fail(calc);
    let full = false;
    const row = await changeSetting<Row>('product_calcs', (cur) => {
      const rest = (cur?.list || []).filter((c) => c.id !== calc.id);
      full = rest.length >= MAX_CALCS;
      return full ? undefined : { list: [calc, ...rest] };
    });
    if (full) return fail(`Ya tienes ${MAX_CALCS} productos guardados. Borra alguno.`);
    return ok({ calc, calcs: row?.list || [] });
  } catch (e: any) {
    return failFrom(e);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    await requireProfitAccess();
    const id = req.nextUrl.searchParams.get('id') || '';
    const row = await changeSetting<Row>('product_calcs', (cur) => (cur?.list?.some((c) => c.id === id) ? { list: cur.list.filter((c) => c.id !== id) } : undefined));
    return ok({ calcs: row?.list || [] });
  } catch (e: any) {
    return failFrom(e);
  }
}
