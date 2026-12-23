// The live link between phones and the TV screen. Every message goes through
// all the relays at once, so one being down doesn't matter. Messages are
// encrypted with a key made from the room code; relays only see scrambled bytes.
/* global mqtt */
const RELAYS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://test.mosquitto.org:8081/mqtt',
];
const enc = new TextEncoder(), dec = new TextDecoder();
const hash = (s) => crypto.subtle.digest('SHA-256', enc.encode(s));
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const newCode = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => LETTERS[b % LETTERS.length]).join('');
export const tidyCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
export const newId = () => hex(crypto.getRandomValues(new Uint8Array(8)));

/** role 'host' hears every phone; role 'phone' hears only messages sent to `id`. */
export async function connect({ code, role, id, onMessage, onStatus = () => {} }) {
  const topic = `tpq/${hex(await hash(`topic:${code}`)).slice(0, 32)}`;
  const key = await crypto.subtle.importKey('raw', await hash(`key:${code}`), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const inbox = role === 'host' ? `${topic}/host` : `${topic}/p/${id}`;
  let relays = RELAYS;
  try { relays = JSON.parse(localStorage.getItem('quiz.relays')) || RELAYS; } catch { /* use the defaults */ }
  const up = new Set();
  const clients = relays.map((url) => {
    const c = mqtt.connect(url, { reconnectPeriod: 2000, connectTimeout: 8000, keepalive: 20, clean: true, clientId: `tpq${newId()}` });
    c.on('connect', () => c.subscribe(inbox, { qos: 0 }, (err) => { if (!err) { up.add(c); onStatus(up.size); } }));
    c.on('close', () => { up.delete(c); onStatus(up.size); });
    c.on('error', () => {});
    c.on('message', async (_t, bytes) => {
      let msg;
      try {
        const u8 = new Uint8Array(bytes);
        msg = JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u8.slice(0, 12) }, key, u8.slice(12))));
      } catch { return; } // not ours
      onMessage(msg);
    });
    return c;
  });
  return {
    async send(msg, to) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(msg))));
      const u8 = new Uint8Array(12 + body.length);
      u8.set(iv); u8.set(body, 12);
      const dest = role === 'host' ? `${topic}/p/${to}` : `${topic}/host`;
      for (const c of up) c.publish(dest, mqtt.Buffer ? mqtt.Buffer.from(u8) : u8, { qos: 0 });
    },
    wake() { for (const c of clients) if (!c.connected) c.reconnect(); },
    close() { for (const c of clients) c.end(true); },
  };
}

export function keepAwake() {
  const ask = () => { if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').catch(() => {}); };
  ask();
  document.addEventListener('visibilitychange', ask);
  document.addEventListener('click', ask, { once: true });
}
