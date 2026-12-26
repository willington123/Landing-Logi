import { NextRequest, NextResponse } from 'next/server';
import { runWithOrg } from '@/lib/server/tenant';
import { hookKeyOk } from '@/lib/server/pregona-hook';
import { McpInputError, TOOLS, callTool } from '@/lib/server/mcp';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Konnexa MCP server of one store (Streamable HTTP, stateless, JSON answers). Read-only.
// Key: Authorization: Bearer <llave>, or ?k=<llave> in the address (claude.ai connectors only take a URL).
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

const rpc = (id: unknown, result: unknown) => ({ jsonrpc: '2.0', id, result });
const rpcError = (id: unknown, code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

async function caller(req: NextRequest, orgId: string): Promise<{ ok: true; name: string } | { ok: false; status: number; error: string }> {
  if (!/^[\w-]{1,80}$/.test(orgId)) return { ok: false, status: 404, error: 'tienda no encontrada' };
  const { rawDb } = await import('@/lib/server/supabase');
  const { data } = await rawDb().from('organizations').select('id, name').eq('id', orgId).maybeSingle();
  if (!data) return { ok: false, status: 404, error: 'tienda no encontrada' };
  const { storedIntegrations } = await import('@/lib/server/integrations');
  const s = (await storedIntegrations(orgId)).mcp;
  const given = (/^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') || '')?.[1] || req.nextUrl.searchParams.get('k') || '').trim();
  if (!s?.key) return { ok: false, status: 403, error: 'El conector MCP no está activo en esta tienda (Integraciones → Konnexa en Claude).' };
  if (!hookKeyOk(given, s.key)) return { ok: false, status: 403, error: 'llave no válida' };
  return { ok: true, name: String(data.name || 'Mi tienda') };
}

// Last use, at most one write a minute (shown in Integraciones).
async function noteUse(what: string) {
  const { updateIntegrations } = await import('@/lib/server/integrations');
  await updateIntegrations((st) => {
    if (!st.mcp) return st;
    const last = st.mcp.lastUsedAt;
    if (last && Date.now() - new Date(last).getTime() < 60_000) return st;
    const at = new Date().toISOString();
    return { ...st, mcp: { ...st.mcp, lastUsedAt: at, log: [{ at, result: what }, ...(st.mcp.log || [])].slice(0, 10) } };
  }).catch(() => {});
}

async function handle(msg: any, store: string): Promise<unknown | null> {
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return rpcError(msg?.id, -32600, 'Invalid Request');
  const id = msg.id;
  if (id === undefined) return null; // notification (e.g. notifications/initialized): nothing to answer
  switch (msg.method) {
    case 'initialize': {
      const asked = String(msg.params?.protocolVersion || '');
      return rpc(id, {
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'konnexa', title: `Konnexa · ${store}`, version: '1.0.0' },
        instructions: `Datos de pedidos de la tienda «${store}» en Konnexa (solo lectura). Fechas en hora de Colombia, montos en pesos (COP). Ventas confirmadas = confirmados + enviados + entregados + devueltos. «Por despachar» = confirmados en preparación, aún sin guía.`,
      });
    }
    case 'ping':
      return rpc(id, {});
    case 'tools/list':
      return rpc(id, { tools: TOOLS });
    case 'tools/call': {
      const name = String(msg.params?.name || '');
      if (!TOOLS.some((t) => t.name === name)) return rpcError(id, -32602, `Herramienta desconocida: ${name}`);
      try {
        const out = await callTool(name, msg.params?.arguments);
        await noteUse(`Consulta: ${name}`);
        return rpc(id, { content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out });
      } catch (e: any) {
        if (!(e instanceof McpInputError)) console.error('MCP tool:', name, e);
        return rpc(id, { content: [{ type: 'text', text: e instanceof McpInputError ? e.message : 'Falla temporal leyendo los pedidos. Intente de nuevo.' }], isError: true });
      }
    }
    case 'resources/list':
      return rpc(id, { resources: [] });
    case 'prompts/list':
      return rpc(id, { prompts: [] });
    default:
      return rpcError(id, -32601, `Method not found: ${msg.method}`);
  }
}

export async function POST(req: NextRequest, { params }: { params: { orgId: string } }) {
  const who = await caller(req, params.orgId);
  if (!who.ok) return NextResponse.json(rpcError(null, -32001, who.error), { status: who.status });
  const body = await req.json().catch(() => undefined);
  if (body === undefined) return NextResponse.json(rpcError(null, -32700, 'Parse error'), { status: 400 });
  return runWithOrg(params.orgId, async () => {
    if (Array.isArray(body)) {
      const out = (await Promise.all(body.map((m) => handle(m, who.name)))).filter((x) => x !== null);
      return out.length ? NextResponse.json(out) : new NextResponse(null, { status: 202 });
    }
    const out = await handle(body, who.name);
    return out === null ? new NextResponse(null, { status: 202 }) : NextResponse.json(out);
  });
}

// No server-to-client stream and no sessions.
export async function GET() {
  return new NextResponse(null, { status: 405, headers: { Allow: 'POST' } });
}
export async function DELETE() {
  return new NextResponse(null, { status: 405, headers: { Allow: 'POST' } });
}
