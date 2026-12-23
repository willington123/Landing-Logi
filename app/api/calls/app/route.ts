import { NextRequest } from 'next/server';
import { callerPhones, callingNow, cancelJob, jobState, newPairCode, unlinkPhone } from '@/lib/server/caller-app';
import { currentOrgId, sessionUserId } from '@/lib/server/tenant';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

const person = async () => {
  await currentOrgId();
  return sessionUserId();
};

// The person's phones with the app «Konnexa Llamadas». ?phone=&job= : how a number sent to it is going.
export async function GET(req: NextRequest) {
  try {
    const uid = await person();
    if (!uid) return fail('Inicia sesión.', 401);
    const q = req.nextUrl.searchParams;
    if (q.get('job')) return ok({ ...(await jobState(uid, q.get('phone') || '', q.get('job')!)) });
    const phones = await callerPhones(uid);
    if (phones.length) await callingNow(uid);
    return ok({ phones });
  } catch (e) {
    return failFrom(e);
  }
}

// A code to link a phone.
export async function POST() {
  try {
    const uid = await person();
    if (!uid) return fail('Inicia sesión.', 401);
    return ok({ code: await newPairCode(uid) });
  } catch (e) {
    return failFrom(e);
  }
}

// ?phone= unlinks it; with &job= only gives up on that number.
export async function DELETE(req: NextRequest) {
  try {
    const uid = await person();
    if (!uid) return fail('Inicia sesión.', 401);
    const q = req.nextUrl.searchParams;
    if (q.get('job')) return ok({ cancelled: await cancelJob(uid, q.get('phone') || '', q.get('job')!) });
    await unlinkPhone(uid, q.get('phone') || '');
    return ok({ phones: await callerPhones(uid) });
  } catch (e) {
    return failFrom(e);
  }
}
