import { store, unlockPublished, validatePack } from './pack.js';
import { h, unlockForm } from './dom.js';

const main = document.getElementById('main');
let pack, tab = 0, timer;

const gate = () => main.replaceChildren(h('div.gate', {}, h('h1.display', {}, 'Your questions'),
  h('p', {}, 'The next screen shows every question and answer. Turn AirPlay off first if players can see the TV.'),
  h('div.row', {}, h('button.btn', { onclick: load }, 'Show the questions'))));

async function load() {
  pack = await store.get('pack');
  if (pack) return draw();
  main.replaceChildren(h('h1.display', {}, 'Your questions'), unlockForm(unlockPublished, (p) => { pack = p; draw(); }, 'Enter the quiz passphrase. You only do this once on this device.'));
}

const saved = h('span.saved', { role: 'status' }), problems = h('div');
function check() {
  const bad = validatePack(pack);
  problems.replaceChildren(...(bad.length ? [h('div.problems', {}, h('strong', {}, 'Fix these before the quiz:'), h('ul', {}, bad.map((b) => h('li', {}, b))))] : []));
}
function touch() {
  saved.textContent = 'Saving…';
  clearTimeout(timer);
  timer = setTimeout(async () => {
    try { await store.set('pack', pack); saved.textContent = 'Saved on this device'; } catch { saved.textContent = "Couldn't save. This device may be out of storage."; }
    check();
  }, 300);
}

function draw() {
  const tabs = [...pack.rounds.map((r, i) => `${i + 1}. ${r.title}`), 'Tie-breakers'];
  main.replaceChildren(h('h1.display', {}, 'Your questions'),
    h('p.intro', {}, 'Changes save on this device and are used the next time you start a quiz here. Run the quiz from this same device and browser. Player 1 is whoever joins first.'),
    h('div.row', {}, h('a.btn', { href: 'host.html' }, 'Open the TV screen'), h('button.btn.line', { onclick: download }, 'Save a copy'), h('button.btn.line', { onclick: upload }, 'Load a copy'), h('button.btn.line', { onclick: reset }, 'Restore the original questions'), saved),
    problems,
    h('nav', { 'aria-label': 'Rounds' }, tabs.map((t, i) => h('button', { 'aria-current': String(i === tab), onclick: () => { tab = i; draw(); } }, t))),
    ...(tab < pack.rounds.length ? roundEditor(pack.rounds[tab]) : [h('div.cols', {}, h('section.col.c2', {}, h('h2', {}, 'Same question for both players'), pack.tiebreaks.map((q, i) => card(q, i))))]));
  check();
}
const field = (label, obj, key, big) => h('label.f', {}, label, h(big ? 'textarea' : 'input', { ...(big ? { rows: 2 } : { type: 'text' }), value: obj[key] || '', oninput: (e) => { obj[key] = e.target.value; touch(); } }));

const roundEditor = (r) => [
  h('div.cols', { style: 'margin-bottom:18px' }, field('Round title', r, 'title'), field('What the players are told', r, 'how')),
  h('div.cols', {}, r.sets.map((s, p) => h(`section.col.c${p}`, {}, h('h2', {}, `Player ${p + 1}`), s.map((q, i) => card(q, i)))))];

let uid = 0;
function card(q, i) {
  const group = `q${uid++}`, box = h('article.qcard');
  const refresh = () => box.replaceWith(card(q, i));
  box.append(...[h('h3', {}, `Question ${i + 1}`), q.image && h('img', { src: q.image, alt: '' }),
    h('div.row', {}, h('button.small', { onclick: async () => {
      const file = await choose('image/*'); if (!file) return;
      try { q.image = await shrink(file); touch(); refresh(); } catch { saved.textContent = "That picture couldn't be opened. Try a JPG or PNG."; }
    } }, q.image ? 'Change picture' : 'Add a picture'), q.image && h('button.small', { onclick: () => { delete q.image; touch(); refresh(); } }, 'Remove picture')),
    field('Question', q, 'text', true),
    h('fieldset', { style: 'border:0;padding:0;margin:0;display:grid;gap:7px' }, h('legend', { style: 'font-weight:700;margin-bottom:4px' }, 'Options (select the correct one)'),
      q.options.map((o, k) => h('div.opt', {}, h('input', { type: 'radio', name: group, checked: q.answer === k, 'aria-label': `Option ${k + 1} is correct`, onchange: () => { q.answer = k; touch(); } }),
        h('input', { type: 'text', value: o, 'aria-label': `Option ${k + 1}`, oninput: (e) => { q.options[k] = e.target.value; touch(); } })))),
    field('Explanation shown after answering (optional)', q, 'note')].filter(Boolean));
  return box;
}

const choose = (accept) => new Promise((ok) => { const i = h('input', { type: 'file', accept, onchange: () => ok(i.files[0]), oncancel: () => ok(null) }); i.click(); });
async function shrink(file) {
  const url = URL.createObjectURL(file), img = new Image();
  try {
    img.src = url; await img.decode();
    const k = Math.min(1, 800 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = h('canvas', { width: Math.round(img.naturalWidth * k), height: Math.round(img.naturalHeight * k) }), x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
    let out; // small enough to reach the phone quickly
    for (const quality of [0.8, 0.6, 0.45, 0.3]) { out = c.toDataURL('image/jpeg', quality); if (out.length < 110000) break; }
    return out;
  } finally { URL.revokeObjectURL(url); }
}
function download() {
  const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(pack)], { type: 'application/json' })), download: 'quiz-questions.json' });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function upload() {
  const file = await choose('.json,application/json'); if (!file) return;
  let next; try { next = JSON.parse(await file.text()); } catch { /* reported below */ }
  const bad = validatePack(next);
  if (bad.length) { problems.replaceChildren(h('div.problems', {}, h('strong', {}, "That file wasn't loaded:"), h('ul', {}, bad.slice(0, 8).map((b) => h('li', {}, b))))); return; }
  pack = next; tab = 0; touch(); draw();
}
async function reset() {
  if (!confirm('Replace your questions with the originals? Your changes will be lost.')) return;
  main.replaceChildren(h('h1.display', {}, 'Restore the original questions'), unlockForm(unlockPublished, (p) => { pack = p; draw(); }, 'Enter the quiz passphrase.'), h('p', {}, h('button.btn.line', { onclick: draw }, 'Cancel')));
}
gate();
