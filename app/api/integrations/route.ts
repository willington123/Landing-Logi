import { apiKeys } from '@/lib/server/chat-api';
import { NextRequest } from 'next/server';
import { adsConfig, anthropicKey, capiConfig, platformClaudeKey, storedIntegrations, tiktokConfig, vapiConfig, waConfig } from '@/lib/server/integrations';
import { UNLIMITED_AI } from '@/lib/server/billing';
import { oauthAvailable } from '@/lib/server/meta-ads';
import { currentOrgId, currentRole } from '@/lib/server/tenant';
import { mask } from '@/lib/server/secrets';
import { getWebhookHealth } from '@/lib/server/wa-store';
import { coexistState } from '@/lib/server/wa-coexist';
import { getShopifySettings } from '@/lib/server/shopify-carts';
import { publicBaseUrl } from '@/lib/server/vapi';
import { failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

const env = (k: string) => (process.env[k] || '').trim();

// The current store's connections. Keys are never returned, only a masked hint.
export async function GET(req: NextRequest) {
  try {
    const orgId = await currentOrgId();
    const role = await currentRole();
    const manager = role === 'owner' || role === 'admin';
    const base = publicBaseUrl(req.nextUrl.origin);
    const [s, wa, vapi, capi, claude, health, ads, tiktok, shopify] = await Promise.all([
      storedIntegrations(orgId),
      waConfig(orgId),
      vapiConfig(orgId),
      capiConfig(orgId),
      anthropicKey(orgId),
      getWebhookHealth().catch(() => null),
      adsConfig(orgId),
      tiktokConfig(orgId),
      getShopifySettings().catch(() => null),
    ]);
    const manual = wa?.mode === 'manual';
    return ok({
      canManage: manager,
      embedded: {
        // "Conectar con Facebook" appears when the platform's Meta app is set up for Embedded Signup.
        available: Boolean(env('META_APP_ID') && env('META_APP_SECRET') && env('META_ES_CONFIG_ID')),
        appId: env('META_APP_ID') || null,
        configId: env('META_ES_CONFIG_ID') || null,
        graphVersion: process.env.META_GRAPH_VERSION || 'v26.0',
      },
      whatsapp: wa
        ? {
            connected: true,
            source: wa.source,
            mode: wa.mode,
            phoneNumberId: wa.phoneNumberId,
            wabaId: wa.wabaId,
            displayPhone: wa.displayPhone,
            confirmTemplate: wa.confirmTemplate,
            templateLang: wa.templateLang,
            token: mask(wa.token),
            appSecretSet: Boolean(wa.appSecret),
            // What to paste in the store's own Meta app (manual mode).
            // One URL for every number (each notice goes to the store of its number).
            webhookUrl: `${base}/api/whatsapp/webhook`,
            verifyToken: manual && manager ? wa.verifyToken : null,
            health,
            coexist: wa.coexist ? await coexistState().catch(() => ({})) : null,
          }
        : { connected: false, webhookUrl: `${base}/api/whatsapp/webhook` },
      vapi: vapi
        ? { connected: true, source: vapi.source, phoneNumberId: vapi.phoneNumberId, apiKey: mask(vapi.apiKey), webhookSecretSet: Boolean(vapi.webhookSecret) }
        : { connected: false },
      metaAds: {
        connected: Boolean(ads?.accountId),
        pending: Boolean(ads && !ads.accountId),
        accountId: ads?.accountId || null,
        accountName: ads?.accountName || null,
        accounts: ads?.accounts || [],
        currency: ads?.currency || null,
        mode: ads?.mode || null,
        expiresAt: ads?.expiresAt || null,
        oauthAvailable: oauthAvailable(),
      },
      capi: capi ? { connected: true, source: capi.source, token: mask(capi.token), testCode: capi.testCode } : { connected: false },
      tiktok: tiktok ? { connected: true, source: tiktok.source, token: mask(tiktok.token), testCode: tiktok.testCode } : { connected: false },
      anthropic: claude
        ? { connected: true, left: claude.source === 'plan' && (claude.left || 0) < UNLIMITED_AI / 2 ? Math.floor(claude.left || 0) : null, saver: Boolean(claude.saver) }
        : { connected: false, usedUp: Boolean(await platformClaudeKey()) },
      apps: {
        dropi: Boolean(s.dropi?.token),
        hoko: Boolean(s.hoko?.password),
        pregona: Boolean(s.pregona?.key),
        logigho: Boolean(s.logigho?.secret),
        shopify: Boolean(shopify?.secret && (shopify.enabled || shopify.importOrders)),
        mcp: Boolean(s.mcp?.key),
        api: Boolean((await apiKeys()).length),
        pixels: s.pixels?.length || 0,
      },
      saved: { whatsapp: Boolean(s.whatsapp), vapi: Boolean(s.vapi), capi: Boolean(s.capi), tiktok: Boolean(s.tiktok) },
    });
  } catch (e) {
    return failFrom(e);
  }
}
