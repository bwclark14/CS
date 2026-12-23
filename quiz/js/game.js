// The rules of the quiz. Pure functions over a plain state object, so the
// host page can save it, restore it and test it without a browser.
export const PER_ROUND = 5;
export const LIMIT_MS = 20000;
export const GRACE_MS = 1500; // time for an answer to travel from phone to host

const shuffled = (rng) => {
  const a = [0, 1, 2, 3];
  for (let i = 3; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

export function newGame(pack, code, rng = Math.random) {
  return {
    v: 1, code, phase: 'lobby', round: 0, players: [null, null],
    perms: pack.rounds.map((r) => r.sets.map((s) => s.map(() => shuffled(rng)))),
    tiePerms: pack.tiebreaks.map(() => shuffled(rng)),
    tie: null, winner: null,
  };
}

const cleanName = (n) => String(n ?? '').replace(/\s+/g, ' ').trim().slice(0, 14);

/** Adds a player, or hands an offline player's place to a new phone with the same name. */
export function join(g, id, rawName, isOnline = () => true) {
  const known = g.players.findIndex((p) => p?.id === id);
  if (known >= 0) return known;
  let name = cleanName(rawName);
  if (!name) return -1;
  const same = (p) => p && p.name.toLowerCase() === name.toLowerCase();
  const lost = g.players.findIndex((p) => same(p) && !isOnline(p.id));
  if (lost >= 0) { g.players[lost].id = id; return lost; }
  const slot = g.players.indexOf(null);
  if (slot < 0) return -1;
  if (g.players.some(same)) name = `${name.slice(0, 12)} 2`;
  g.players[slot] = { id, name, q: 0, status: 'waiting', startedAt: 0, answers: g.perms.map(() => []) };
  return slot;
}

export function removePlayer(g, slot) {
  if (g.phase === 'lobby') g.players[slot] = null;
}

export function question(g, pack, slot, r = g.round, q = g.players[slot].q) {
  return arrange(pack.rounds[r].sets[slot][q], g.perms[r][slot][q]);
}
const arrange = (item, perm) => ({
  text: item.text, image: item.image || '', note: item.note || '',
  options: perm.map((i) => item.options[i]), answer: perm.indexOf(item.answer),
});
export const tieQuestion = (g, pack) => arrange(pack.tiebreaks[g.tie.n], g.tiePerms[g.tie.n]);

/** Points per player for rounds 0..upto inclusive. */
export function scores(g, pack, upto = g.round) {
  return g.players.map((p) => !p ? 0 : p.answers.reduce(
    (sum, as, r) => r > upto ? sum : sum + as.filter((a) => a?.correct).length * pack.rounds[r].points, 0));
}

function settleRound(g) {
  if (g.phase === 'playing' && g.players.every((p) => p.status === 'finished')) g.phase = 'done';
}

function record(g, pack, slot, choice) {
  const p = g.players[slot];
  p.answers[g.round][p.q] = { choice, correct: choice === question(g, pack, slot).answer };
  p.status = 'feedback';
}

function startTie(g, n, now) {
  g.tie = { n, startedAt: now, answers: [null, null], result: null };
  g.phase = 'tie';
}

function settleTie(g, pack) {
  const [a, b] = g.tie.answers;
  if (!a || !b) return;
  let w = -1;
  if (a.correct !== b.correct) w = a.correct ? 0 : 1;
  else if (a.correct && a.ms !== b.ms) w = a.ms < b.ms ? 0 : 1;
  g.tie.result = w;
  g.phase = 'tieResult';
  if (w < 0 && g.tie.n + 1 >= pack.tiebreaks.length) g.winner = -1; // joint winners
  if (w >= 0) g.winner = w;
}

/** The quizmaster's button. `from` guards against a double tap skipping a screen. */
export function advance(g, pack, now, from = g.phase) {
  if (from !== g.phase) return;
  const last = g.round === pack.rounds.length - 1;
  switch (g.phase) {
    case 'lobby':
      if (g.players.every(Boolean)) g.phase = 'intro';
      break;
    case 'intro':
      g.phase = 'playing';
      for (const p of g.players) Object.assign(p, { q: 0, status: 'question', startedAt: now });
      break;
    case 'playing': // end the round early: anything unanswered counts as missed
      for (const p of g.players) {
        for (let q = 0; q < PER_ROUND; q++) p.answers[g.round][q] ??= { choice: -1, correct: false };
        p.status = 'finished';
      }
      settleRound(g);
      break;
    case 'done': g.phase = 'reveal'; break;
    case 'reveal': {
      if (!last) { g.round++; g.phase = 'intro'; for (const p of g.players) p.status = 'waiting'; break; }
      const [a, b] = scores(g, pack);
      if (a === b && pack.tiebreaks.length) g.phase = 'tieIntro';
      else { g.winner = a === b ? -1 : a > b ? 0 : 1; g.phase = 'final'; }
      break;
    }
    case 'tieIntro': startTie(g, 0, now); break;
    case 'tieResult':
      if (g.winner === null) startTie(g, g.tie.n + 1, now);
      else g.phase = 'final';
      break;
  }
}

/** A tap on a phone. Repeats and late arrivals are ignored because `key` must match. */
export function act(g, pack, slot, a) {
  const p = g.players[slot];
  if (!p || !a) return false;
  const choice = Number.isInteger(a.choice) && a.choice >= 0 && a.choice < 4 ? a.choice : -1;
  if (g.phase === 'tie' && a.t === 'answer' && a.key === `t${g.tie.n}` && !g.tie.answers[slot] && choice >= 0) {
    const ms = Math.min(Math.max(Number(a.ms) || 0, 0), LIMIT_MS);
    g.tie.answers[slot] = { choice, ms, correct: choice === tieQuestion(g, pack).answer };
    settleTie(g, pack);
    return true;
  }
  if (g.phase !== 'playing' || a.key !== `${g.round}-${p.q}`) return false;
  if (a.t === 'answer' && p.status === 'question' && choice >= 0) {
    record(g, pack, slot, choice);
    return true;
  }
  if (a.t === 'next' && p.status === 'feedback') {
    if (p.q + 1 >= PER_ROUND) p.status = 'finished';
    else Object.assign(p, { q: p.q + 1, status: 'question', startedAt: Number(a.now) || 0 });
    settleRound(g);
    return true;
  }
  return false;
}

/** Applies time limits. Returns true when something changed. */
export function tick(g, pack, now) {
  const over = (start) => now - start >= LIMIT_MS + GRACE_MS;
  let changed = false;
  if (g.phase === 'playing') {
    g.players.forEach((p, slot) => {
      if (p.status === 'question' && over(p.startedAt)) { record(g, pack, slot, -1); changed = true; }
      // The last answer needs no tap to finish, so an abandoned phone can't hold up the round.
      if (p.status === 'feedback' && p.q === PER_ROUND - 1 && now - p.startedAt >= LIMIT_MS + 6000) {
        p.status = 'finished'; changed = true;
      }
    });
    settleRound(g);
  } else if (g.phase === 'tie' && over(g.tie.startedAt)) {
    g.tie.answers = g.tie.answers.map((a) => a ?? { choice: -1, ms: LIMIT_MS, correct: false });
    settleTie(g, pack);
    changed = true;
  }
  return changed;
}

/** Everything one phone is allowed to know. Never includes an unanswered question's answer. */
export function viewFor(g, pack, slot) {
  const p = g.players[slot];
  const me = { slot, name: p.name, code: g.code };
  const round = { n: g.round + 1, title: pack.rounds[g.round].title, how: pack.rounds[g.round].how, points: pack.rounds[g.round].points };
  const strip = ({ text, image, options }) => ({ text, image, options });
  switch (g.phase) {
    case 'lobby': return { ...me, screen: 'lobby' };
    case 'intro': return { ...me, screen: 'intro', round };
    case 'playing': {
      if (p.status === 'finished') return { ...me, screen: 'finished', round };
      const q = question(g, pack, slot);
      const base = { ...me, screen: p.status, round, key: `${g.round}-${p.q}`, q: p.q, question: strip(q) };
      if (p.status === 'question') return base;
      const a = p.answers[g.round][p.q];
      return { ...base, choice: a.choice, correct: a.correct, answer: q.answer, note: q.note };
    }
    case 'done': return { ...me, screen: 'finished', round };
    case 'reveal': return { ...me, screen: 'reveal', round, right: p.answers[g.round].filter((a) => a.correct).length, total: scores(g, pack)[slot] };
    case 'tieIntro': return { ...me, screen: 'tieIntro' };
    case 'tie':
      if (g.tie.answers[slot]) return { ...me, screen: 'tieWait' };
      return { ...me, screen: 'question', tie: true, key: `t${g.tie.n}`, question: strip(tieQuestion(g, pack)) };
    case 'tieResult': {
      const q = tieQuestion(g, pack), a = g.tie.answers[slot];
      return { ...me, screen: 'tieResult', question: strip(q), choice: a.choice, correct: a.correct, answer: q.answer, note: q.note };
    }
    default: return { ...me, screen: 'final', won: g.winner === slot, joint: g.winner === -1, total: scores(g, pack)[slot] };
  }
}

export function startedAt(g, slot) {
  return g.phase === 'tie' ? g.tie.startedAt : g.players[slot].startedAt;
}
