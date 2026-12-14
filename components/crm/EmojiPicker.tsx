'use client';

// Emoji button for the chat box: a small panel of common emojis (no library), grouped by kind.
import React, { useEffect, useRef, useState } from 'react';
import { Smile } from 'lucide-react';

const GROUPS: [string, string][] = [
  ['Caras', '😀 😃 😄 😁 😆 😅 😂 🤣 😊 😇 🙂 😉 😍 🥰 😘 😋 😜 🤗 🤩 🥳 😎 🤔 🤭 🤫 😐 😏 🙄 😬 😌 😴 😷 🥺 😢 😭 😤 😡 😱 😳 🤯 🙏'],
  ['Manos', '👍 👎 👌 ✌️ 🤞 🤝 👏 🙌 👋 💪 👉 👇 ☝️ ✍️'],
  ['Corazones', '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 💕 💖 💗 💯 ✨ ⭐ 🌟 🔥'],
  ['Ventas', '✅ ☑️ ✔️ ❌ ⚠️ ❗ ❓ 📦 🚚 🛵 🏠 📍 🗓️ ⏰ ⏳ 💰 💵 💳 🎁 🛒 🏷️ 📞 📲 💬 📸 🎉 🎊 🥇 🙋 👀'],
];

export default function EmojiPicker({ onPick }: { onPick: (emoji: string) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`h-10 w-10 shrink-0 rounded-xl border flex items-center justify-center transition ${open ? 'bg-amber-50 border-amber-200 text-amber-600' : 'border-slate-200 text-slate-500 hover:text-amber-600 hover:bg-amber-50'}`}
        aria-label="Emojis"
        title="Emojis"
        aria-expanded={open}
      >
        <Smile className="w-4 h-4" />
      </button>
      {open && (
        <div className="absolute bottom-full left-0 mb-2 z-20 w-[300px] max-w-[calc(100vw-24px)] max-h-72 overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-lg p-2">
          {GROUPS.map(([name, list]) => (
            <div key={name} className="mb-1.5">
              <p className="px-1 py-1 text-[11px] font-semibold text-slate-400">{name}</p>
              <div className="grid grid-cols-8 gap-0.5">
                {list.split(' ').map((e) => (
                  <button key={e} type="button" onClick={() => onPick(e)} className="h-9 w-full rounded-lg text-[20px] leading-none hover:bg-slate-100 flex items-center justify-center" aria-label={e}>
                    {e}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
