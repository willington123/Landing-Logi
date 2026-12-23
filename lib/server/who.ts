// The person of the team behind this request, for notes and "who did it".
import { getUser } from '@/lib/server/accounts';
import { getAgents, myAgent } from '@/lib/server/crm-store';
import { sessionUserId } from '@/lib/server/tenant';

export async function whoIsIt(): Promise<{ uid: string; name: string } | null> {
  const uid = sessionUserId();
  if (!uid) return null;
  const agent = await myAgent(await getAgents().catch(() => [])).catch(() => null);
  if (agent) return { uid, name: agent.name };
  const user = await getUser(uid).catch(() => null);
  return { uid, name: (user?.name || user?.email?.split('@')[0] || 'Un asesor').slice(0, 60) };
}

// How the rest of the team sees them on a chat.
export const chatName = async () => (await whoIsIt())?.name || 'Alguien del equipo';
