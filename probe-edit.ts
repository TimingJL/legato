import { parseLegato } from './src/legato/format';
import * as E from './src/legato/edit';

const head = `# Test
key: G
meter: 4/4
unit: 1/4

## S treble
`;
const envOf = (src: string): E.Env => {
  const parsed = parseLegato(src);
  return { src, parsed, ctx: E.contextOf(parsed) };
};
const body = (src: string) => src.slice(head.length).trim();
const selAt = (env: E.Env, n: number): E.Sel => {
  const toks = E.voiceTokens(env.parsed, 0, env.ctx).filter(E.isMusic);
  return { voice: 0, at: toks[n].abs };
};
const show = (label: string, r: E.Edit | null) => console.log(label.padEnd(34), r ? body(r.src) : 'null');

const key = E.keySig('G');
console.log('spell 66 in G:', E.spellMidi(66, key), ' (F#4 → d=31 alter 1)');
console.log('spell 70 in G:', E.spellMidi(70, key), ' (Bb4 or A#4)');
console.log('spell 61 in F:', E.spellMidi(61, E.keySig('F')), ' (Db4)');

let src = head + 'G A B c | d e f g |\n';
let env = envOf(src);
console.log('start'.padEnd(34), body(src));
show('moveSteps note0 +1 (G→A)', E.moveSteps(env, selAt(env, 0), 1));
show('moveSteps note1 +2 (A→C)', E.moveSteps(env, selAt(env, 1), 2));
show('move e(5) +1 → f (F# in key)', E.moveSteps(env, selAt(env, 5), 1));
show('add B to G (chord)', E.toggleChordPitch(env, selAt(env, 0), { d: 34, alter: 0 }));
show('add F# to c (written f, no acc)', E.toggleChordPitch(env, selAt(env, 3), { d: 38, alter: 1 }));
show('add Bb (needs flat)', E.toggleChordPitch(env, selAt(env, 0), { d: 34, alter: -1 }));

// Chord edits
src = head + '[GB] A ^c c | d4 |\n';
env = envOf(src);
console.log('start'.padEnd(34), body(src));
show('remove B from [GB]', E.toggleChordPitch(env, selAt(env, 0), { d: 34, alter: 0 }));
show('semitone up [GB]', E.semitone(env, selAt(env, 0), 1));
show('octave up [GB]', E.octave(env, selAt(env, 0), 1));
show('moveSteps [GB] -1', E.moveSteps(env, selAt(env, 0), -1));
// Changing ^c keeps the next c natural (needs =c)
show('^c → d via moveSteps', E.moveSteps(env, selAt(env, 2), 1));
console.log('pitchesOf [GB]:', E.pitchesOf(env, selAt(env, 0)));

// Rest → note via chord toggle, and piano replace with an alteration
src = head + 'z A B c | d4 |\n';
env = envOf(src);
show('rest + Bb', E.toggleChordPitch(env, selAt(env, 0), { d: 34, alter: -1 }, 1 / 4));
show('replace A with C#5 (piano)', E.replaceDegree(env, selAt(env, 1), 1, 1 / 4, 35, 1));
const last = { ...selAt(env, 4), after: true };
show('insert Eb5 after end', E.insertDegree(env, last, 1, 1 / 4, 37, -1));
