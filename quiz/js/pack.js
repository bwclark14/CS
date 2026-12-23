// Question packs: checking, locking and storing them on this device.
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode(...u8.subarray(i, i + 8192)); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function keyFrom(pass, salt, iterations) {
  const base = await crypto.subtle.importKey('raw', enc.encode(pass.trim().toLowerCase()), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function sealPack(pack, pass) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)), iterations = 600000;
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(pass, salt, iterations), enc.encode(JSON.stringify(pack)));
  return { sealed: 1, iterations, salt: b64(salt), iv: b64(iv), data: b64(new Uint8Array(data)) };
}
/** Throws if the passphrase is wrong. */
export async function openPack(sealed, pass) {
  const key = await keyFrom(pass, unb64(sealed.salt), sealed.iterations);
  return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(sealed.iv) }, key, unb64(sealed.data))));
}

/** Returns a list of problems in plain words; empty means the pack is playable. */
export function validatePack(pack) {
  const bad = [];
  if (!pack || !Array.isArray(pack.rounds) || pack.rounds.length !== 5) return ['The file is not a quiz with five rounds.'];
  const check = (q, where) => {
    if (!q || typeof q.text !== 'string' || !q.text.trim()) bad.push(`${where}: the question is empty.`);
    const o = q?.options;
    if (!Array.isArray(o) || o.length !== 4 || o.some((x) => typeof x !== 'string' || !x.trim())) bad.push(`${where}: fill in all four options.`);
    else if (new Set(o.map((x) => x.trim().toLowerCase())).size !== 4) bad.push(`${where}: two options are the same.`);
    if (![0, 1, 2, 3].includes(q?.answer)) bad.push(`${where}: pick the correct option.`);
    if (q?.image && !/^data:image\//.test(q.image)) bad.push(`${where}: the picture can't be used.`);
  };
  pack.rounds.forEach((r, i) => {
    if (!r?.title || !(r.points > 0)) bad.push(`Round ${i + 1}: needs a title and points.`);
    if (!Array.isArray(r?.sets) || r.sets.length !== 2 || r.sets.some((s) => !Array.isArray(s) || s.length !== 5)) {
      bad.push(`Round ${i + 1}: needs five questions for each player.`);
      return;
    }
    r.sets.forEach((s, p) => s.forEach((q, n) => check(q, `Round ${i + 1}, player ${p + 1}, question ${n + 1}`)));
  });
  if (!Array.isArray(pack.tiebreaks)) bad.push('The tie-breakers are missing.');
  else pack.tiebreaks.forEach((q, n) => check(q, `Tie-breaker ${n + 1}`));
  return bad;
}

const db = () => new Promise((ok, no) => {
  const r = indexedDB.open('two-player-quiz', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
let opened;
async function tx(mode, fn) {
  const d = await (opened ??= db());
  return new Promise((ok, no) => {
    const t = d.transaction('kv', mode), r = fn(t.objectStore('kv'));
    t.oncomplete = () => ok(r.result);
    t.onerror = t.onabort = () => no(t.error);
  });
}
export const store = {
  get: (k) => tx('readonly', (s) => s.get(k)),
  set: (k, v) => tx('readwrite', (s) => s.put(v, k)),
  del: (k) => tx('readwrite', (s) => s.delete(k)),
};

export async function unlockPublished(pass) {
  const res = await fetch('pack.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error('fetch');
  const pack = await openPack(await res.json(), pass);
  await store.set('pack', pack);
  return pack;
}
