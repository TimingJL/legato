// Editing the score from the staff, the toolbar, the piano and the keyboard.
// Every command reads the stores when it runs, so it always acts on the
// score and selection as they are now; `useEditTarget` gives components the
// same picture for drawing.
import { useShallow } from 'zustand/react/shallow';
import * as E from '../legato/edit';
import { parseLegato } from '../legato/format';
import { DRUMS, drumByKey, drumByStep, drumStep, isDrums } from '../legato/drums';
import { findInstrument } from '../legato/instruments';
import { DEFAULT_TRANSPOSITION } from '../legato/transpositions';
import { DURATIONS } from '../components/EditToolbar';
import { deleteVoice } from '../app/voices';
import { previewNote } from '../playback/engine';
import { applyEdit, redo, setInputDur, setPending, setPicked, setSel, undo, useEditor } from '../stores/editor';
import { usePlayback } from '../stores/playback';
import { useScore } from '../stores/score';
import { toast } from '../stores/ui';
import { t as tr } from '../i18n';

const NEUTRAL_KEY = { alters: [0, 0, 0, 0, 0, 0, 0], doLetter: 0 };

/** The score and the selection, as editing sees them. */
export interface EditTarget {
  env: E.Env;
  /** The same, with the key the digits are read in (fixed do, or none for drums). */
  ev: E.Env;
  /** The selection, if it still points at the text (it can go stale when the text is edited directly). */
  curSel: E.Sel | null;
  /** Picked notes that are still notes. */
  pickedLive: E.Sel[];
  /** A note or chord is selected (not a rest, not the end cursor). */
  selIsNote: boolean;
  selDrums: boolean;
}

function targetOf(src: string, parsed: E.Env['parsed'], sel: E.Sel | null, picked: E.Sel[], fixedDo: boolean): EditTarget {
  const env: E.Env = { src, parsed, ctx: E.contextOf(parsed) };
  const curSel = sel && E.validSel(env, sel) ? sel : null;
  const pickedLive = picked.filter((s) => {
    const kind = E.kindOf(env, s);
    return E.validSel(env, s) && (kind === 'note' || kind === 'chord');
  });
  const selKind = curSel && !curSel.after ? E.kindOf(env, curSel) : null;
  const selDrums = !!curSel && isDrums(parsed.score.voices[curSel.voice]?.instrument);
  const ev: E.Env = selDrums ? { ...env, ctx: { ...env.ctx, key: NEUTRAL_KEY } } : { ...env, ctx: { ...env.ctx, fixedDo } };
  return { env, ev, curSel, pickedLive, selIsNote: !!curSel && (selKind === 'note' || selKind === 'chord'), selDrums };
}

/** What editing acts on right now (for commands). */
export function editTarget(): EditTarget {
  const { src, parsed } = useScore.getState();
  const { sel, picked, solfege } = useEditor.getState();
  return targetOf(src, parsed, sel, picked, solfege === 'fixed');
}

/** What editing acts on, for drawing (re-renders when it changes). */
export function useEditTarget(): EditTarget {
  const { src, parsed } = useScore(useShallow((s) => ({ src: s.src, parsed: s.parsed })));
  const { sel, picked, solfege } = useEditor(useShallow((e) => ({ sel: e.sel, picked: e.picked, solfege: e.solfege })));
  return targetOf(src, parsed, sel, picked, solfege === 'fixed');
}

/** Sound the note (or chord, or drums) at a place, unless the score is playing. */
export function preview(at: E.Sel | null, envNow: E.Env = editTarget().env): void {
  if (!at || usePlayback.getState().playing) return;
  const inst = envNow.parsed.score.voices[at.voice]?.instrument ?? 'piano';
  if (isDrums(inst)) {
    for (const st of E.stepsOf(envNow, at)) {
      const d = drumByStep(st);
      if (d) previewNote(at.voice, inst, d.gm);
    }
    return;
  }
  const shift = envNow.parsed.score.transpose;
  const pitches = E.pitchesOf(envNow, at);
  if (pitches.length) {
    for (const p of pitches) previewNote(at.voice, inst, E.midiOf(p.d, p.alter) + shift);
    return;
  }
  const midi = E.pitchOf(envNow, at);
  if (midi !== null) previewNote(at.voice, inst, midi + shift);
}

/** Apply an edit (undoable), and sound the note it selects if asked. */
export function apply(edit: E.Edit | null, sound: boolean | E.Sel = false, keepPending = false): void {
  if (!applyEdit(edit, keepPending) || !edit) return;
  if (sound) {
    const parsed = parseLegato(edit.src);
    preview(sound === true ? edit.sel : sound, { src: edit.src, parsed, ctx: E.contextOf(parsed) });
  }
}

const inputDur = () => useEditor.getState().inputDur;
const voicesNow = () => useScore.getState().parsed.score.voices;
const transposeNow = () => useScore.getState().parsed.score.transpose;
const needNote = () => toast(tr("先點一個音，或按「＋」新增一個音"));

/** Sound a chord tone, named by staff position. */
function soundTone(voice: number, p: E.Pitch): void {
  if (usePlayback.getState().playing) return;
  previewNote(voice, voicesNow()[voice]?.instrument ?? 'piano', E.midiOf(p.d, p.alter) + transposeNow());
}

export const commands = {
  // A digit turns the selected note into that note and moves on to the next,
  // so a melody can be typed straight through; at the end it adds new notes.
  degree: (n: number) => {
    const { ev, curSel, selDrums } = editTarget();
    if (!curSel) return needNote();
    // Drum parts: the digit picks a drum (its staff position) instead of a scale degree.
    const drum = selDrums && n > 0 ? drumByKey(n) : undefined;
    if (selDrums && n > 0 && !drum) return;
    const fixed = drum ? drumStep(drum) : undefined;
    if (curSel.after) {
      const r = E.insertDegree(ev, curSel, n, inputDur(), fixed);
      apply(r && r.sel ? { ...r, sel: { ...r.sel, after: true } } : r, r?.sel ?? false);
      return;
    }
    apply(E.replaceDegree(ev, curSel, n, inputDur(), fixed), { voice: curSel.voice, at: curSel.at });
  },
  // Drum parts: add or remove a drum on the selected beat (e.g. kick + hi-hat).
  layer: (n: number) => {
    const { ev, curSel } = editTarget();
    const drum = drumByKey(n);
    if (!curSel || curSel.after || !drum) return;
    apply(E.toggleChordStep(ev, curSel, drumStep(drum), inputDur()), { voice: curSel.voice, at: curSel.at });
  },
  // A piano key (sounding pitch) sets the selected note, like a digit; with
  // Shift it adds or removes that key in the selected chord.
  piano: (midi: number, chord: boolean) => {
    const { ev, curSel, selDrums } = editTarget();
    const inst = voicesNow()[curSel?.voice ?? 0]?.instrument ?? 'piano';
    if (!usePlayback.getState().playing) previewNote(curSel?.voice ?? 0, inst, midi);
    if (!curSel) return needNote();
    if (selDrums) return;
    const p = E.spellMidi(midi - transposeNow(), E.keyAt(ev, curSel));
    if (chord && !curSel.after) return apply(E.toggleChordPitch(ev, curSel, p, inputDur()));
    if (curSel.after) {
      const r = E.insertDegree(ev, curSel, 1, inputDur(), p.d, p.alter);
      apply(r && r.sel ? { ...r, sel: { ...r.sel, after: true } } : r);
      return;
    }
    apply(E.replaceDegree(ev, curSel, 1, inputDur(), p.d, p.alter));
  },
  // Add or remove one note of the selected chord, by staff position.
  chordTone: (d: number) => {
    const { ev, curSel, selDrums } = editTarget();
    if (!curSel || curSel.after || selDrums) return;
    const p = E.pitchAtStep(ev, curSel, d);
    const r = E.toggleChordPitch(ev, curSel, p, inputDur());
    apply(r);
    if (r) soundTone(curSel.voice, p);
  },
  // "+" adds a blank note after the selection (or at the end) and selects it.
  add: () => {
    const { ev, curSel } = editTarget();
    const r = E.insertDegree(ev, curSel && { voice: curSel.voice, at: curSel.at }, 0, inputDur());
    apply(r);
    if (r?.sel) setPending(r.sel);
  },
  semitone: (dir: 1 | -1) => {
    const { ev, curSel, pickedLive, selDrums } = editTarget();
    if (pickedLive.length) {
      const r = E.shiftSemitones(ev, pickedLive, dir);
      if (!r) return;
      apply({ src: r.src, sel: null }, r.sels[0] ?? false);
      setPicked(r.sels);
      return;
    }
    if (!curSel) return;
    if (!selDrums) return apply(E.semitone(ev, curSel, dir), true);
    // Drum parts: ↑↓ switch to the next / previous drum of the kit.
    const steps = E.stepsOf(ev, curSel);
    if (steps.length !== 1) return;
    const i = DRUMS.findIndex((d) => drumStep(d) === steps[0]);
    const next = DRUMS[(i + (dir > 0 ? 1 : DRUMS.length - 1)) % DRUMS.length];
    apply(E.setStep(ev, curSel, drumStep(next)), true);
  },
  octave: (dir: 1 | -1) => {
    const { ev, curSel, pickedLive, selDrums } = editTarget();
    if (pickedLive.length) {
      const r = E.shiftOctaves(ev, pickedLive, dir);
      if (!r) return;
      apply({ src: r.src, sel: null }, r.sels[0] ?? false);
      setPicked(r.sels);
      return;
    }
    if (curSel && !selDrums) apply(E.octave(ev, curSel, dir), true);
  },
  // Picking a length sets it for new notes and, when a note is selected
  // (not the "after the end" cursor), changes that note too.
  duration: (d: number) => {
    const { ev, curSel, selIsNote } = editTarget();
    setInputDur(d);
    if (selIsNote && curSel) apply(E.setDuration(ev, curSel, d), false, true);
  },
  dot: () => {
    const { ev, curSel, selIsNote } = editTarget();
    const base = selIsNote ? (E.durationOf(ev, curSel) ?? inputDur()) : inputDur();
    const dotted = DURATIONS.some((x) => Math.abs(x.value * 1.5 - base) < 1e-9);
    const d = dotted ? base / 1.5 : base * 1.5;
    setInputDur(d);
    if (selIsNote && curSel) apply(E.setDuration(ev, curSel, d), false, true);
  },
  tie: () => {
    const { ev, curSel } = editTarget();
    if (curSel) apply(E.toggleTie(ev, curSel));
  },
  decoration: (name: string) => {
    const { ev, curSel } = editTarget();
    if (curSel) apply(E.toggleDecoration(ev, curSel, name));
  },
  // Delete turns a note into a rest of the same length (the measure keeps its
  // beats). At the end cursor it removes the last typed note, like Backspace in text.
  remove: () => {
    const { ev, curSel } = editTarget();
    if (!curSel) return;
    apply(curSel.after ? E.deleteNote(ev, curSel) : E.clearNote(ev, curSel));
  },
  // Backspace keeps deleting backwards, like in text.
  backspace: () => {
    const { ev, curSel } = editTarget();
    if (!curSel) return;
    apply(curSel.after ? E.deleteNote(ev, curSel) : E.backspace(ev, curSel));
  },
  move: (dir: 1 | -1) => {
    const { env, ev, curSel } = editTarget();
    const next = curSel ? E.step(ev, curSel, dir) : E.lastSel(env);
    if (!next) return;
    setSel(next);
    preview(next);
  },
  voice: (dir: 1 | -1) => {
    const { env, ev, curSel } = editTarget();
    const next = curSel ? E.otherVoice(ev, curSel, dir) : E.lastSel(env);
    if (!next) return;
    setSel(next);
    preview(next);
  },
  // A new part (e.g. for an orchestra), filled with rests to line up with the others.
  addVoice: (id: string) => {
    const inst = findInstrument(id);
    if (!inst) return;
    const base = inst.label.replace(/\s*[（(].*[）)]\s*/, '');
    const names = new Set(voicesNow().map((v) => v.name));
    let name = base;
    for (let n = 2; names.has(name); n++) name = `${base} ${n}`;
    apply(E.addVoice(editTarget().env, { name, instrument: id, clef: inst.clef, transposition: DEFAULT_TRANSPOSITION[id] }));
    toast(tr("已新增聲部「{name}」", { name }));
  },
  removeVoice: () => {
    const { curSel } = editTarget();
    if (curSel) deleteVoice(curSel.voice);
  },
  keyFrom: (key: string | null) => {
    const { env, curSel } = editTarget();
    const m = curSel && E.measureOf(env, curSel);
    if (!m) return;
    const r = E.setKeyFrom(env, m, key, curSel);
    if (!r) return;
    apply(r);
    toast(
      key
        ? tr("從第 {m} 小節開始改成 {replace} 的調號", { m, replace: key.replace('b', '♭').replace('#', '♯') })
        : tr("已取消第 {m} 小節的換調", { m }),
    );
  },
  undo,
  redo,
};

export type Commands = typeof commands;

const DUR_KEYS: Record<string, number> = { w: 1, h: 1 / 2, q: 1 / 4, e: 1 / 8, s: 1 / 16 };

/** Handle a key in edit mode; returns true when it was used. */
export function editKey(e: KeyboardEvent): boolean {
  const { curSel, pickedLive, selDrums } = editTarget();
  const mod = e.metaKey || e.ctrlKey;
  // Drum parts: 1–9 pick a drum, Shift+digit layers it onto the beat.
  const digit = e.code.match(/^(?:Digit|Numpad)(\d)$/)?.[1];
  if (selDrums && digit && !mod && !e.altKey) {
    if (e.shiftKey) commands.layer(Number(digit));
    else commands.degree(Number(digit));
    return true;
  }
  if (/^[0-7]$/.test(e.key) && !mod && !e.altKey) {
    commands.degree(Number(e.key));
    return true;
  }
  if ((e.key === '+' || e.key === '=') && !mod && !e.altKey) {
    commands.add();
    return true;
  }
  switch (e.key) {
    case 'ArrowUp':
    case 'ArrowDown': {
      const dir = e.key === 'ArrowUp' ? 1 : -1;
      if (e.altKey) commands.voice(dir === 1 ? -1 : 1);
      else if (mod) commands.octave(dir);
      else commands.semitone(dir);
      return true;
    }
    case 'ArrowLeft':
      commands.move(-1);
      return true;
    case 'ArrowRight':
      commands.move(1);
      return true;
    case 'Backspace':
      commands.backspace();
      return true;
    case 'Delete':
      commands.remove();
      return true;
    case '.':
      commands.dot();
      return true;
    case '-':
      commands.tie();
      return true;
    case 'Escape':
      if (pickedLive.length) {
        setPicked([]);
        return true;
      }
      if (curSel) {
        setSel(null);
        return true;
      }
      return false;
  }
  const d = DUR_KEYS[e.key.toLowerCase()];
  if (d && !mod && !e.altKey) {
    commands.duration(d);
    return true;
  }
  return false;
}
