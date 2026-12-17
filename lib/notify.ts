'use client';

// New WhatsApp message alert: a short two-tone sound (no audio file needed). On by default.
const KEY = 'lp_msg_sound';
export const SOUND_EVENT = 'lp:sound-changed';
export const UNREAD_REFRESH_EVENT = 'lp:unread-refresh'; // a chat was read: update the menu badge now

export function soundOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setSoundOn(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    // private mode: the setting just isn't remembered
  }
  window.dispatchEvent(new Event(SOUND_EVENT));
}

let ctx: AudioContext | null = null;
export function playMessageSound() {
  playTones([880, 1320], 0.14);
}
// A chat the assistant passed to a person: three rising tones, different from a normal message.
export function playHandoffSound() {
  playTones([660, 880, 1175], 0.16);
}

// A new order: a bright "cha-ching" (quick rising notes and a high ring), different from chats.
export function playOrderSound() {
  playTones([1047, 1319, 1568, 2093], 0.09);
  setTimeout(() => playTones([2637, 2093, 2637], 0.07), 420);
}

function playTones(freqs: number[], step: number) {
  try {
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    ctx = ctx || new AC();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const t = ctx.currentTime;
    freqs.forEach((freq, i) => {
      const osc = ctx!.createOscillator();
      const gain = ctx!.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = t + i * step;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
      osc.connect(gain).connect(ctx!.destination);
      osc.start(start);
      osc.stop(start + 0.24);
    });
  } catch {
    // browsers may block sound until the page is clicked once
  }
}

// Browser notices ("Laura: nuevo mensaje") while the panel is open in another tab.
export function notifyPermission(): NotificationPermission | 'unsupported' {
  return typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported';
}
export async function requestNotify(): Promise<NotificationPermission | 'unsupported'> {
  if (notifyPermission() === 'unsupported') return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}
export function showNotice(title: string, body: string, url: string) {
  if (notifyPermission() !== 'granted') return;
  try {
    const n = new Notification(title, { body: body.slice(0, 140), icon: '/pwa/icon-192.png', tag: url });
    n.onclick = () => {
      window.focus();
      window.location.href = url;
    };
  } catch {
    // some phones only allow notices from the service worker
    navigator.serviceWorker?.ready.then((reg) => reg.showNotification(title, { body: body.slice(0, 140), icon: '/pwa/icon-192.png', tag: url, data: { url } })).catch(() => {});
  }
}
