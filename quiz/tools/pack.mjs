// Lock or unlock a question pack from the command line.
//   node quiz/tools/pack.mjs open quiz/pack.json questions.json   (never commit questions.json)
//   node quiz/tools/pack.mjs seal questions.json quiz/pack.json
// The passphrase comes from the QUIZ_PASS environment variable.
import { readFile, writeFile } from 'node:fs/promises';
import { openPack, sealPack, validatePack } from '../js/pack.js';

const [mode, from, to] = process.argv.slice(2), pass = process.env.QUIZ_PASS;
if (!['open', 'seal'].includes(mode) || !from || !to || !pass) {
  console.error('Usage: QUIZ_PASS=... node pack.mjs open|seal <from> <to>');
  process.exit(1);
}
const input = JSON.parse(await readFile(from, 'utf8'));
if (mode === 'seal') {
  const bad = validatePack(input);
  if (bad.length) { console.error(bad.join('\n')); process.exit(1); }
}
await writeFile(to, JSON.stringify(mode === 'open' ? await openPack(input, pass) : await sealPack(input, pass)));
