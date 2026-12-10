// Edits made on the staff, and the keys that drive them while editing.
import { type Dispatch, type SetStateAction } from 'react';
import { t as tr } from '../i18n';
import { toast } from './uiStore';
import { DURATIONS } from '../components/EditToolbar';
import { DRUMS, drumByKey, drumByStep, drumStep, isDrums } from '../legato/drums';
import * as E from '../legato/edit';
import type { Env, Sel } from '../legato/edit';
import { parseLegato, removeVoice } from '../legato/format';
import { findInstrument } from '../legato/instruments';
import type { Player } from '../legato/player';
import { DEFAULT_TRANSPOSITION } from '../legato/transpositions';
import { DEFAULT_PRACTICE, type Practice } from './preferences';

export function createStaffEdit(opts: {
  playing: boolean;
  player: () => Player;
  env: Env;
  setPending: Dispatch<SetStateAction<Sel | null>>;
  src: string;
  sel: Sel | null;
  history: {
    record: (step: { src: string; sel: Sel | null }) => void;
    undo: (step: { src: string; sel: Sel | null }) => { src: string; sel: Sel | null } | undefined;
    redo: (step: { src: string; sel: Sel | null }) => { src: string; sel: Sel | null } | undefined;
  };
  setSrc: (next: string | ((src: string) => string)) => void;
  setSel: Dispatch<SetStateAction<Sel | null>>;
  setPicked: Dispatch<SetStateAction<Sel[]>>;
  setPractice: Dispatch<SetStateAction<Practice[]>>;
  score: Env['parsed']['score'];
  ev: Env;
  curSel: Sel | null;
  inputDur: number;
  setInputDur: Dispatch<SetStateAction<number>>;
  selDrums: boolean;
  pickedLive: Sel[];
  selIsNote: boolean;
}) {
  const {
    playing, player, env, setPending, src, sel, history, setSrc, setSel, setPicked,
    setPractice, score, ev, curSel, inputDur, setInputDur, selDrums, pickedLive, selIsNote,
  } = opts;
  // ---------- Editing on the staff ----------

  const preview = (at: E.Sel | null, envNow: E.Env = env) => {
    if (!at || playing) return;
    const inst = envNow.parsed.score.voices[at.voice]?.instrument ?? 'piano';
    if (isDrums(inst)) {
      // Sound every drum on the beat.
      for (const st of E.stepsOf(envNow, at)) {
        const d = drumByStep(st);
        if (d) void player().preview(at.voice, inst, d.gm).catch(() => {});
      }
      return;
    }
    const shift = envNow.parsed.score.transpose;
    const pitches = E.pitchesOf(envNow, at);
    if (pitches.length) {
      for (const p of pitches) void player().preview(at.voice, inst, E.midiOf(p.d, p.alter) + shift).catch(() => {});
      return;
    }
    const midi = E.pitchOf(envNow, at);
    if (midi === null) return;
    void player().preview(at.voice, inst, midi + shift).catch(() => {});
  };

  /** Apply an edit: record undo, update the text, select, and sound the note. */
  const apply = (edit: E.Edit | null, sound: boolean | E.Sel = false, keepPending = false) => {
    if (!keepPending) setPending(null);
    if (!edit || edit.src === src) {
      if (edit) setSel(edit.sel);
      return;
    }
    history.record({ src, sel });
    setSrc(edit.src);
    setSel(edit.sel);
    if (sound) {
      const parsedNext = parseLegato(edit.src);
      preview(sound === true ? edit.sel : sound, { src: edit.src, parsed: parsedNext, ctx: E.contextOf(parsedNext) });
    }
  };

  const undo = () => {
    const prev = history.undo({ src, sel });
    if (!prev) return;
    setSrc(prev.src);
    setSel(prev.sel);
    setPicked([]);
  };
  const redo = () => {
    const next = history.redo({ src, sel });
    if (!next) return;
    setSrc(next.src);
    setSel(next.sel);
    setPicked([]);
  };

  const edit = {
    // A digit turns the selected note into that note and moves on to the next,
    // so a melody can be typed straight through; at the end it adds new notes.
    degree: (n: number) => {
      if (!curSel) {
        toast(tr("先點一個音，或按「＋」新增一個音"));
        return;
      }
      // Drum parts: the digit picks a drum (its staff position) instead of a scale degree.
      const drum = selDrums && n > 0 ? drumByKey(n) : undefined;
      if (selDrums && n > 0 && !drum) return;
      const fixed = drum ? drumStep(drum) : undefined;
      if (curSel.after) {
        const r = E.insertDegree(ev, curSel, n, inputDur, fixed);
        apply(r && r.sel ? { ...r, sel: { ...r.sel, after: true } } : r, r?.sel ?? false);
        return;
      }
      apply(E.replaceDegree(ev, curSel, n, inputDur, fixed), { voice: curSel.voice, at: curSel.at });
    },
    // Drum parts: add or remove a drum on the selected beat (e.g. kick + hi-hat).
    layer: (n: number) => {
      const drum = drumByKey(n);
      if (!curSel || curSel.after || !drum) return;
      apply(E.toggleChordStep(ev, curSel, drumStep(drum), inputDur), { voice: curSel.voice, at: curSel.at });
    },
    // A piano key (sounding pitch) sets the selected note, like a digit; with
    // Shift it adds or removes that key in the selected chord.
    piano: (midi: number, chord: boolean) => {
      const inst = score.voices[curSel?.voice ?? 0]?.instrument ?? 'piano';
      if (!playing) void player().preview(curSel?.voice ?? 0, inst, midi).catch(() => {});
      if (!curSel) {
        toast(tr("先點一個音，或按「＋」新增一個音"));
        return;
      }
      if (selDrums) return;
      const p = E.spellMidi(midi - score.transpose, E.keyAt(ev, curSel));
      if (chord && !curSel.after) {
        apply(E.toggleChordPitch(ev, curSel, p, inputDur));
        return;
      }
      if (curSel.after) {
        const r = E.insertDegree(ev, curSel, 1, inputDur, p.d, p.alter);
        apply(r && r.sel ? { ...r, sel: { ...r.sel, after: true } } : r);
        return;
      }
      apply(E.replaceDegree(ev, curSel, 1, inputDur, p.d, p.alter));
    },
    // Add or remove one note of the selected chord, by staff position.
    chordTone: (d: number) => {
      if (!curSel || curSel.after || selDrums) return;
      const p = E.pitchAtStep(ev, curSel, d);
      const r = E.toggleChordPitch(ev, curSel, p, inputDur);
      apply(r);
      if (r && !playing) void player().preview(curSel.voice, score.voices[curSel.voice]?.instrument ?? 'piano', E.midiOf(p.d, p.alter) + score.transpose).catch(() => {});
    },
    // "+" adds a blank note after the selection (or at the end) and selects it.
    add: () => {
      const r = E.insertDegree(ev, curSel && { voice: curSel.voice, at: curSel.at }, 0, inputDur);
      apply(r);
      if (r?.sel) setPending(r.sel);
    },
    semitone: (dir: 1 | -1) => {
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
      setInputDur(d);
      if (selIsNote && curSel) apply(E.setDuration(ev, curSel, d), false, true);
    },
    dot: () => {
      const base = selIsNote ? (E.durationOf(ev, curSel) ?? inputDur) : inputDur;
      const dotted = DURATIONS.some((x) => Math.abs(x.value * 1.5 - base) < 1e-9);
      const d = dotted ? base / 1.5 : base * 1.5;
      setInputDur(d);
      if (selIsNote && curSel) apply(E.setDuration(ev, curSel, d), false, true);
    },
    tie: () => curSel && apply(E.toggleTie(ev, curSel)),
    decoration: (name: string) => curSel && apply(E.toggleDecoration(ev, curSel, name)),
    // Delete turns a note into a rest of the same length (the measure keeps its
    // beats). At the end cursor it removes the last typed note, like Backspace in text.
    remove: () => {
      if (!curSel) return;
      if (curSel.after) apply(E.deleteNote(ev, curSel));
      else apply(E.clearNote(ev, curSel));
    },
    // Backspace keeps deleting backwards, like in text.
    backspace: () => {
      if (!curSel) return;
      if (curSel.after) apply(E.deleteNote(ev, curSel));
      else apply(E.backspace(ev, curSel));
    },
    move: (dir: 1 | -1) => {
      const next = curSel ? E.step(ev, curSel, dir) : E.lastSel(env);
      if (next) {
        setSel(next);
        preview(next);
      }
    },
    voice: (dir: 1 | -1) => {
      const next = curSel ? E.otherVoice(ev, curSel, dir) : E.lastSel(env);
      if (next) {
        setSel(next);
        preview(next);
      }
    },
    // A new part (e.g. for an orchestra), filled with rests to line up with the others.
    addVoice: (id: string) => {
      const inst = findInstrument(id);
      if (!inst) return;
      const names = new Set(score.voices.map((v) => v.name));
      let name = inst.label.replace(/\s*[（(].*[）)]\s*/, '');
      for (let n = 2; names.has(name); n++) name = `${inst.label.replace(/\s*[（(].*[）)]\s*/, '')} ${n}`;
      const r = E.addVoice(env, { name, instrument: id, clef: inst.clef, transposition: DEFAULT_TRANSPOSITION[id] });
      apply(r);
      toast(tr("已新增聲部「{name}」", { name: name }));
    },
    removeVoice: () => curSel && deleteVoice(curSel.voice),
    keyFrom: (key: string | null) => {
      const m = curSel && E.measureOf(env, curSel);
      if (!m) return;
      const r = E.setKeyFrom(env, m, key, curSel);
      if (!r) return;
      apply(r);
      toast(key ? tr("從第 {m} 小節開始改成 {replace} 的調號", { m: m, replace: key.replace('b', '♭').replace('#', '♯') }) : tr("已取消第 {m} 小節的換調", { m: m }));
    },
    undo,
    redo,
  };

  /** Delete a whole voice (undoable). */
  function deleteVoice(i: number) {
    const v = score.voices[i];
    if (!v || score.voices.length <= 1) return;
    apply({ src: removeVoice(src, i), sel: null });
    setPractice((prev) => score.voices.map((_, j) => prev[j] ?? DEFAULT_PRACTICE).filter((_, j) => j !== i));
    toast(tr("已刪除聲部「{name}」，按 ⌘Z / Ctrl+Z 可以復原", { name: v.name }));
  }

  const DUR_KEYS: Record<string, number> = { w: 1, h: 1 / 2, q: 1 / 4, e: 1 / 8, s: 1 / 16 };

  /** Handle a key in edit mode; returns true when it was used. */
  const editKey = (e: KeyboardEvent): boolean => {
    const mod = e.metaKey || e.ctrlKey;
    // Drum parts: 1–9 pick a drum, Shift+digit layers it onto the beat.
    const digit = e.code.match(/^(?:Digit|Numpad)(\d)$/)?.[1];
    if (selDrums && digit && !mod && !e.altKey) {
      if (e.shiftKey) edit.layer(Number(digit));
      else edit.degree(Number(digit));
      return true;
    }
    if (/^[0-7]$/.test(e.key) && !mod && !e.altKey) {
      edit.degree(Number(e.key));
      return true;
    }
    if ((e.key === '+' || e.key === '=') && !mod && !e.altKey) {
      edit.add();
      return true;
    }
    switch (e.key) {
      case 'ArrowUp':
      case 'ArrowDown': {
        const dir = e.key === 'ArrowUp' ? 1 : -1;
        if (e.altKey) edit.voice(dir === 1 ? -1 : 1);
        else if (mod) edit.octave(dir);
        else edit.semitone(dir);
        return true;
      }
      case 'ArrowLeft':
        edit.move(-1);
        return true;
      case 'ArrowRight':
        edit.move(1);
        return true;
      case 'Backspace':
        edit.backspace();
        return true;
      case 'Delete':
        edit.remove();
        return true;
      case '.':
        edit.dot();
        return true;
      case '-':
        edit.tie();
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
      edit.duration(d);
      return true;
    }
    return false;
  };

  return { preview, apply, undo, redo, edit, editKey, deleteVoice };
}
