import { connect, tidyCode, newId, keepAwake } from './net.js';
import { h, lights, mark } from './dom.js';
import { LIMIT_MS, PER_ROUND } from './game.js';

const $ = (id) => document.getElementById(id);
const main = $('main');
const id = localStorage.getItem('quiz.me') || newId();
localStorage.setItem('quiz.me', id);

let net = null, code = '', view = null, rev = null, lastN = 0, heard = 0, opened = 0, relaysUp = 0;
let pending = null; // a tap the TV hasn't acknowledged yet
let deadline = 0;

function askForCode(note) {
  const input = h('input', { type: 'text', autocapitalize: 'characters', autocomplete: 'off', maxLength: 7, required: true });
  main.replaceChildren(h('form', { onsubmit: (e) => { e.preventDefault(); const c = tidyCode(input.value); if (c.length === 6) { history.replaceState(null, '', `#${c}`); begin(c); } } },
    h('h1.display', {}, 'Join the quiz'), note && h('p.lead', {}, note),
    h('label', {}, 'Code on the TV', input), h('button.btn.dark', {}, 'Continue')));
}

async function begin(c) {
  code = c; opened = Date.now();
  net?.close();
  view = rev = null; lastN = 0; heard = 0;
  main.replaceChildren(h('h1.display', {}, 'Finding the quiz…'));
  net = await connect({ code, role: 'phone', id, onMessage: receive, onStatus: (n) => { if (n > relaysUp) hello(); relaysUp = n; } });
}

const hello = () => net?.send({ id, rev, act: pending });

function receive(m) {
  heard = Date.now();
  if (!(m.n > lastN)) return; // a copy from another relay, or out of order
  lastN = m.n;
  if (!m.view) return;
  // Ignore a view that predates a tap still on its way.
  rev = m.rev;
  const fresh = JSON.stringify(m.view) !== JSON.stringify(view);
  if (typeof m.left === 'number' && (fresh || !deadline)) deadline = Date.now() + Math.min(m.left, LIMIT_MS);
  if (!fresh) return;
  view = m.view; pending = null;
  render();
}

function tap(act) { pending = act; hello(); }

function render() {
  const v = view, s = document.body;
  s.className = v.slot === 0 || v.slot === 1 ? `s${v.slot}` : '';
  $('who').textContent = v.name || '';
  $('where').textContent = v.tie ? 'Sudden death' : v.key ? `Round ${v.round.n} · Question ${v.q + 1} of ${PER_ROUND}` : '';
  main.className = v.question ? `q${'choice' in v ? ' told' : ''}${v.question.image ? '' : ' plain'}` : '';
  const big = (t, ...more) => [h('h1.display', {}, t), ...more.map((x) => typeof x === 'string' ? h('p.lead', {}, x) : x)];
  const screens = {
    join: joinScreen,
    full: () => big('Two players are already in', 'If one of them leaves, you can join from here.'),
    lobby: () => big(`You're in, ${v.name}`, 'Look at the TV. The quizmaster will start the quiz.', 'Keep this page open.'),
    intro: () => [h('p.lead', {}, `Round ${v.round.n}`), ...big(v.round.title, v.round.how, `${v.round.points} points for each right answer. 20 seconds a question.`)],
    question: questionScreen, feedback: feedbackScreen,
    finished: () => big('Round finished', 'Your answers are in. Scores are coming up on the TV.'),
    reveal: () => [h('p.lead', {}, `Round ${v.round.n}: ${v.right} of ${PER_ROUND} right`), h('p.total', {}, String(v.total)), h('p.lead', {}, 'points in total'), lights(PER_ROUND, v.right, `${v.right} right`)],
    tieIntro: () => big("It's a tie", 'Sudden death is next. You both get the same question. If you both get it right, the faster answer wins.'),
    tieWait: () => big('Answer locked in', 'Eyes on the TV.'),
    tieResult: feedbackScreen,
    final: () => big(v.joint ? 'Joint winners!' : v.won ? `You won, ${v.name}!` : 'So close', `You finished with ${v.total} points.`),
  };
  main.replaceChildren(...(screens[v.screen] || screens.lobby)());
  window.scrollTo(0, 0);
}

function joinScreen() {
  const { free, offline } = view;
  const input = h('input', { type: 'text', maxLength: 14, required: true, autocomplete: 'given-name', value: localStorage.getItem('quiz.name') || '' });
  const send = (name) => { localStorage.setItem('quiz.name', name); tap({ t: 'join', name }); };
  return [h('h1.display', {}, free ? 'Join the quiz' : 'Welcome back'),
    free && h('form', { onsubmit: (e) => { e.preventDefault(); if (input.value.trim()) { send(input.value.trim()); e.submitter && (e.submitter.disabled = true); } } },
      h('label', {}, 'Your name', input), h('button.btn.dark', {}, 'Join')),
    !free && h('p.lead', {}, 'Tap your name to carry on from this phone.'),
    ...(free ? [] : offline.map((n) => h('button.btn.dark', { onclick: () => send(n) }, `I'm ${n}`)))].filter(Boolean);
}

function head() {
  const { text, image } = view.question, [line, ...rest] = text.split('\n');
  return [image && h('img.pic', { src: image, alt: 'Picture for this question' }),
    h('div', {}, h('h2', {}, line), rest.length > 0 && h('p.by', {}, rest.join(' ')))].filter(Boolean);
}

function questionScreen() {
  const key = view.key;
  const btns = view.question.options.map((o, i) => h('button', {
    onclick: () => {
      if (pending || Date.now() > deadline) return;
      btns.forEach((b, j) => { b.disabled = true; b.classList.add(i === j ? 'picked' : 'dim'); });
      tap({ t: 'answer', key, choice: i, ms: LIMIT_MS - (deadline - Date.now()) });
    },
  }, o));
  return [h('div.timer', { role: 'timer' }, h('div', {}, h('i', { id: 'fill' })), h('span', { id: 'secs' })), ...head(), h('div.opts', {}, btns)];
}

function feedbackScreen() {
  const v = view, missed = v.choice < 0;
  const out = [h('p.verdict', { role: 'status' }, mark(v.correct), v.correct ? 'Right!' : missed ? "Time's up" : 'Not this time'),
    ...head(), v.note && h('p.lead', {}, v.note),
    h('div.opts', {}, v.question.options.map((o, i) => h('button', { disabled: true, class: i === v.answer ? 'y' : i === v.choice ? 'n' : 'dim' }, o, i === v.answer ? h('span', {}, '✓') : i === v.choice ? h('span', {}, '✕') : '')))];
  if (v.screen === 'feedback') {
    const b = h('button.btn.dark.next', { onclick: () => { b.disabled = true; tap({ t: 'next', key: v.key }); } }, v.q + 1 < PER_ROUND ? 'Next question' : 'Finish round');
    out.push(b);
  }
  return out.filter(Boolean);
}

setInterval(() => {
  const fill = $('fill');
  if (fill) {
    const left = Math.max(0, deadline - Date.now());
    fill.style.transform = `scaleX(${left / LIMIT_MS})`;
    $('secs').textContent = Math.ceil(left / 1000);
    if (!left) for (const b of main.querySelectorAll('.opts button')) b.disabled = true;
  }
  const quiet = net && Date.now() - Math.max(heard, opened) > 8000;
  $('warn').hidden = !quiet;
  if (quiet) $('warn').textContent = heard ? 'Connection lost. Trying again…' : "Can't find the quiz yet. Check the code matches the TV.";
}, 100);
let beat = 0;
setInterval(() => { if (++beat % 3 === 0 || pending || !view) hello(); }, 900);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { opened = Date.now(); net?.wake(); hello(); } });
window.addEventListener('hashchange', () => { const c = tidyCode(location.hash); if (c.length === 6 && c !== code) begin(c); });

keepAwake();
const first = tidyCode(location.hash);
if (first.length === 6) begin(first); else askForCode();
