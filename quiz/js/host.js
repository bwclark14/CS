/* global qrcode */
import * as G from './game.js';
import { connect, newCode, keepAwake } from './net.js';
import { store, unlockPublished, validatePack } from './pack.js';
import { h, lights, mark, unlockForm } from './dom.js';

const $ = (id) => document.getElementById(id);
const stage = $('stage');
let g, pack, net = null, relaysUp = 0, bootedAt = Date.now();
const seen = new Map();  // phone id -> last heard
const sent = new Map();  // phone id -> { json, rev }
let n = Date.now();      // only ever goes up, even across reloads
const online = (id) => Date.now() - (seen.get(id) ?? 0) < 9000;

async function boot() {
  const mine = await new Promise((ok) => {
    if (!navigator.locks) return ok(true);
    navigator.locks.request('quiz-host', { ifAvailable: true }, (lock) => { ok(!!lock); return lock ? new Promise(() => {}) : undefined; });
  });
  if (!mine) return note('The quiz is already open', 'Close the other tab showing the TV screen, then reload this one.');
  const latest = await store.get('pack');
  if (!latest) {
    stage.replaceChildren(h('div'), h('div.card', {}, h('h1.display', {}, 'Head to Head'),
      unlockForm(unlockPublished, () => location.reload(), 'Enter the quiz passphrase. You only do this once on this device.')), h('div'));
    return;
  }
  g = await store.get('game'); pack = await store.get('gamePack');
  if (!g || !pack || g.phase === 'lobby') {
    const bad = validatePack(latest);
    if (bad.length) return note('The questions need fixing', `Turn AirPlay off and open the setup page. ${bad.length} problem${bad.length > 1 ? 's' : ''} to fix.`);
    const old = g;
    pack = latest;
    g = G.newGame(pack, old?.code || newCode());
    if (old) old.players.forEach((p) => p && G.join(g, p.id, p.name));
    await store.set('gamePack', pack);
  }
  save(); render(true); keepAwake();
  net = await connect({ code: g.code, role: 'host', onMessage: receive, onStatus: (k) => { relaysUp = k; bar(); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) net.wake(); });
  setInterval(() => { if (G.tick(g, pack, Date.now())) changed(); }, 250);
  setInterval(presence, 1000);
}
const note = (title, text) => stage.replaceChildren(h('div'), h('div.card', {}, h('h1.display', {}, title), h('p.sub', {}, text)), h('div'));
const save = () => store.set('game', g).catch(() => {});

function viewOf(id) {
  const slot = g.players.findIndex((p) => p?.id === id);
  if (slot >= 0) return [G.viewFor(g, pack, slot), slot];
  const free = g.players.includes(null), offline = g.players.filter((p) => p && !online(p.id)).map((p) => p.name);
  return [{ screen: free || offline.length ? 'join' : 'full', free, offline }, -1];
}
function reply(id, theirRev) {
  const [view, slot] = viewOf(id), json = JSON.stringify(view);
  let s = sent.get(id);
  if (!s || s.json !== json) sent.set(id, s = { json, rev: ++n });
  const msg = { n: ++n, rev: s.rev };
  if (theirRev !== s.rev) {
    msg.view = view;
    if (view.screen === 'question') msg.left = G.LIMIT_MS - (Date.now() - G.startedAt(g, slot));
  }
  net?.send(msg, id);
}
function receive(m) {
  if (typeof m?.id !== 'string' || m.id.length > 40) return;
  seen.set(m.id, Date.now());
  const a = m.act;
  if (a && typeof a === 'object') {
    const slot = g.players.findIndex((p) => p?.id === m.id);
    if (a.t === 'join') { if (slot < 0 && G.join(g, m.id, a.name, online) >= 0) changed(); }
    else if (slot >= 0 && G.act(g, pack, slot, { ...a, now: Date.now() })) changed();
  }
  reply(m.id, m.rev);
}
function changed() {
  save(); render();
  for (const p of g.players) if (p && seen.has(p.id)) reply(p.id, null);
}
function go() { G.advance(g, pack, Date.now(), shown.phase); changed(); }

let wasOnline = '';
function presence() {
  const now = g.players.map((p) => p && online(p.id)).join();
  if (now !== wasOnline) { wasOnline = now; render(); }
}

// ---------- drawing ----------
let shown = { phase: '', round: -1 };
function render(first = false) {
  const moved = shown.phase !== g.phase || shown.round !== g.round;
  shown = { phase: g.phase, round: g.round };
  stage.className = `stage${moved ? ' enter' : ''}${g.phase === 'final' ? ` final${g.winner >= 0 ? ` win${g.winner}` : ''}` : ''}`;
  stage.replaceChildren(side(0, moved && !first), centre(), side(1, moved && !first));
  bar();
}

function side(i, animate) {
  const p = g.players[i], box = h('section.side', { 'aria-label': `Player ${i + 1}` });
  if (!p) { box.append(h('h2.name.display', {}, `Player ${i + 1}`), h('p.state', {}, 'Scan to join')); return box; }
  box.append(h('h2.name.display', {}, p.name));
  const off = !online(p.id) && Date.now() - bootedAt > 9000 && h('span.off', {}, 'Phone disconnected');
  if (g.phase === 'lobby') {
    box.append(h('p.state', {}, off || 'Ready'), h('button', { onclick: () => { G.removePlayer(g, i); changed(); } }, `Remove ${p.name}`));
    return box;
  }
  // Until the reveal, the TV only counts finished rounds.
  const open = ['intro', 'playing', 'done'].includes(g.phase);
  const total = G.scores(g, pack, open ? g.round - 1 : g.round)[i];
  const num = h('p.score.display', {}, String(total));
  if (g.phase === 'final' && g.winner >= 0 && g.winner !== i) box.classList.add('lost');
  box.append(num, h('p.unit', {}, 'points'));
  if (g.phase === 'playing' || g.phase === 'done') {
    const done = p.answers[g.round].filter(Boolean).length;
    box.append(lights(G.PER_ROUND, done, `${done} of ${G.PER_ROUND} answered`, p.status !== 'finished'),
      h('p.state', {}, off || (p.status === 'finished' ? 'Finished' : `Question ${p.q + 1}`)));
  } else if (g.phase === 'reveal') {
    box.append(h('ol.results', {}, p.answers[g.round].map((a, q) => {
      const item = G.question(g, pack, i, g.round, q), li = h('li', {}, mark(a.correct), h('span', {}, item.options[item.answer]));
      li.style.setProperty('--i', q + 1);
      return li;
    })));
    if (animate) countUp(num, G.scores(g, pack, g.round - 1)[i], total);
  } else if (g.phase === 'tie') box.append(h('p.state', {}, off || (g.tie.answers[i] ? 'Locked in' : 'Thinking…')));
  else if (g.phase === 'tieResult') {
    const a = g.tie.answers[i];
    box.append(h('p.state', {}, a.choice < 0 ? 'No answer' : `${a.correct ? 'Right' : 'Wrong'} in ${(a.ms / 1000).toFixed(1)} seconds`));
  } else box.append(h('p.state', {}, off || ''));
  return box;
}
function countUp(el, from, to) {
  const t0 = performance.now() + 900;
  el.textContent = from;
  const step = (t) => {
    const k = Math.min(1, Math.max(0, (t - t0) / 900));
    el.textContent = Math.round((from + (to - from) * k) / 100) * 100;
    if (k < 1 && el.isConnected) requestAnimationFrame(step); else el.textContent = to;
  };
  requestAnimationFrame(step);
}

function centre() {
  const r = pack.rounds[g.round], total = pack.rounds.length;
  const card = (...k) => h('div.card', {}, ...k);
  const rounds = (on, now) => lights(total, on, `${on} of ${total} rounds played`, now);
  switch (g.phase) {
    case 'lobby': {
      const url = new URL('./', location.href); url.search = ''; url.hash = '';
      const qr = qrcode(0, 'M'); qr.addData(`${url.href}#${g.code}`); qr.make();
      const box = h('div.qr', { role: 'img', 'aria-label': 'QR code to join the quiz' });
      box.innerHTML = qr.createSvgTag({ scalable: true, margin: 2 });
      return card(h('h1.display', {}, 'Scan to join'), box, h('div', {}, h('p.url', {}, `or go to ${url.host}${url.pathname}`), h('p.code', {}, g.code)));
    }
    case 'intro': return card(h('p.worth', {}, 'Round'), h('p.big.display', {}, String(g.round + 1)), h('h1.display', {}, r.title), h('p.sub', {}, r.how), h('p.worth', {}, `${r.points} points a question`), rounds(g.round, true));
    case 'playing': return card(h('p.worth', {}, `Round ${g.round + 1} of ${total}`), h('h1.display', {}, r.title), h('p.sub', {}, `${r.points} points a question`), rounds(g.round, true));
    case 'done': return card(h('h1.display', {}, 'Answers are in'), h('p.sub', {}, `Round ${g.round + 1}: ${r.title}`), rounds(g.round, true));
    case 'reveal': {
      const [a, b] = G.scores(g, pack), [x, y] = g.players.map((p) => p.name);
      return card(h('p.worth', {}, `After round ${g.round + 1}`), h('h1.display', {}, a === b ? 'All square' : `${a > b ? x : y} leads by ${Math.abs(a - b)}`), rounds(g.round + 1, false));
    }
    case 'tieIntro': return card(h('h1.display', {}, "It's a tie"), h('p.sub', {}, 'Sudden death. Same question for both players. If both are right, the faster answer wins.'));
    case 'tie': case 'tieResult': {
      const q = G.tieQuestion(g, pack), over = g.phase === 'tieResult';
      return card(h('p.worth', {}, 'Sudden death'), q.image && h('img.pic', { src: q.image, alt: '' }), h('p.sub', {}, q.text),
        h('ol.tieopts', {}, q.options.map((o, i) => h('li', { class: over && i === q.answer ? 'y' : '' }, o))),
        over && h('p.worth', {}, g.winner >= 0 ? `${g.players[g.winner].name} takes it!` : 'Still level'));
    }
    default: return card(h('p.worth', {}, g.winner < 0 ? 'Joint winners' : 'The winner is'), h('h1.display', {}, g.winner < 0 ? g.players.map((p) => p.name).join(' and ') : g.players[g.winner].name), rounds(total, false),
      h('p.sub', {}, `Final score ${G.scores(g, pack).join(' to ')}`));
  }
}

function bar() {
  const last = g.round === pack.rounds.length - 1;
  const [text, button] = {
    lobby: g.players.every(Boolean) ? ['Both players are in.', 'Start the quiz'] : ['Waiting for two players.', 'Start the quiz'],
    intro: [`Introduce round ${g.round + 1}, then start it.`, `Start round ${g.round + 1}`],
    playing: ['Players are answering on their phones.', ''],
    done: ['Both players have finished.', 'Reveal scores'],
    reveal: last ? ['That was the last round.', 'Announce the winner'] : ['', `Go to round ${g.round + 2}`],
    tieIntro: ['', 'Start sudden death'], tie: ['Both players are answering.', ''],
    tieResult: ['', g.winner === null ? 'Next tie-breaker' : 'Announce the winner'],
    final: ['Thanks for playing.', ''],
  }[g.phase];
  $('status').textContent = net && !relaysUp ? "This screen can't reach the internet. Trying again…" : text;
  Object.assign($('go'), { hidden: !button, textContent: button, disabled: g.phase === 'lobby' && !g.players.every(Boolean) });
  $('end').hidden = g.phase !== 'playing';
  $('over').hidden = g.phase === 'lobby';
  $('over').textContent = g.phase === 'final' ? 'New game' : 'Start over';
}
$('go').onclick = go;
$('end').onclick = () => { if (confirm('End this round? Unanswered questions count as missed.')) go(); };
$('over').onclick = async () => {
  if (g.phase !== 'final' && !confirm('Start over? This clears both players and all scores.')) return;
  pack = await store.get('pack'); await store.set('gamePack', pack);
  const phones = g.players.map((p) => p?.id);
  g = G.newGame(pack, g.code);
  changed();
  for (const id of phones) if (id) reply(id, null);
};
boot();
