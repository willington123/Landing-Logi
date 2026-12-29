// An emoji is two characters inside JavaScript: slice() can cut it in half. Postgres (and Claude's API) reject the
// whole request over that half, so a message was sent but never saved. JSON.stringify writes such a half as an escape
// ("\ud83d"; whole emojis go as they are), and it's removed here, right before sending. "\u0000" isn't accepted
// by Postgres either. The first alternative skips an escaped backslash, so the written text "\ud83d" is kept.
const BROKEN = /(\\\\)|\\ud[89a-f][0-9a-f]{2}|\\u0000/g;

export const soundJson = <T>(body: T): T => (typeof body === 'string' ? (body.replace(BROKEN, (_, slash) => slash || '') as unknown as T) : body);
