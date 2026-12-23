/** Builds an element. Strings become text, never HTML. */
export function h(tag, props = {}, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className += ` ${v}`;
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}
/** A string of bulbs: `on` lit, the next one highlighted when `now` is true. */
export const lights = (n, on, label, now = false) => h('div.lights', { role: 'img', 'aria-label': label },
  Array.from({ length: n }, (_, i) => h('i', { class: i < on ? 'on' : now && i === on ? 'now' : '' })));
export const mark = (ok) => h(`span.mark.${ok ? 'y' : 'n'}`, { role: 'img', 'aria-label': ok ? 'Right' : 'Wrong' }, ok ? '✓' : '✕');

export function unlockForm(unlock, done, lead) {
  const msg = h('p', { role: 'alert' });
  const input = h('input', { type: 'password', autocomplete: 'off', required: true, id: 'pass' });
  const btn = h('button.btn', { type: 'submit' }, 'Unlock questions');
  return h('form.gate', {
    onsubmit: async (e) => {
      e.preventDefault(); btn.disabled = true; msg.textContent = 'Unlocking…';
      try { done(await unlock(input.value)); } catch (err) {
        msg.textContent = err.name === 'OperationError' ? "That passphrase doesn't match. Check it and try again." : "The questions couldn't load. Check your internet connection and try again.";
        btn.disabled = false;
      }
    },
  }, h('p', {}, lead), h('label.f', {}, 'Passphrase', input), btn, msg);
}
