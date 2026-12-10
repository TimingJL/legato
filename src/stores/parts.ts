// Part scores: showing and playing only some voices ("只看 Bass"、"Bass + Piano").
// Saved part scores are kept per score; which one is showing is remembered
// per score too, and comes back when that score is opened again.
import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import {
  loadPartStore,
  loadPartView,
  newPartId,
  sameVoiceSet,
  savePartStore,
  savePartView,
  voiceIndexes,
  type PartScore,
} from '../legato/parts';
import { useLibrary } from './library';
import { useScore } from './score';

interface PartsState {
  /** Saved part scores, by score id. */
  saved: Record<string, PartScore[]>;
  /** The saved part score showing, if any. */
  partId: string | null;
  /** Voices picked by hand (by name); [] shows none, null shows all. */
  customVoices: string[] | null;
}

const EMPTY: PartScore[] = [];
const currentId = () => useLibrary.getState().lib.current.scoreId;
const voiceNames = () => useScore.getState().parsed.score.voices.map((v) => v.name);

/** What was showing last time for this score. */
function viewFor(scoreId: string, saved: Record<string, PartScore[]>): Pick<PartsState, 'partId' | 'customVoices'> {
  const view = loadPartView(scoreId);
  if (view && 'id' in view && (saved[scoreId] ?? []).some((p) => p.id === view.id)) {
    return { partId: view.id, customVoices: null };
  }
  if (view && 'voices' in view) return { partId: null, customVoices: view.voices };
  return { partId: null, customVoices: null };
}

export const useParts = create<PartsState>()(() => {
  const saved = loadPartStore();
  return { saved, ...viewFor(currentId(), saved) };
});

const set = useParts.setState;
const get = useParts.getState;

/** The open score's saved part scores. */
export const useSavedParts = () => useParts((s) => s.saved[currentId()] ?? EMPTY);

/**
 * The voices to show and play (indexes into the score), or null for all.
 * An empty list means none were picked.
 */
export function partVoicesOf(state: PartsState, scoreId: string, voices: { name: string }[]): number[] | null {
  const { partId, customVoices } = state;
  if (!partId && customVoices !== null && customVoices.length === 0) return [];
  const wanted = partId
    ? ((state.saved[scoreId] ?? EMPTY).find((p) => p.id === partId)?.voices ?? [])
    : (customVoices ?? []);
  if (!wanted.length) return null;
  const idx = voiceIndexes(wanted, voices);
  if (!idx.length) return [];
  return idx.length === voices.length ? null : idx;
}

/** partVoicesOf for the open score; the same array while the answer is the same. */
export function usePartVoices(): number[] | null {
  const scoreId = useLibrary((s) => s.lib.current.scoreId);
  const voices = useScore((s) => s.parsed.score.voices);
  return useParts(useShallow((s) => partVoicesOf(s, scoreId, voices)));
}

/** Show a saved part score, or (null) every voice. */
export function choosePart(id: string | null): void {
  set({ partId: id, customVoices: null });
  savePartView(currentId(), id ? { id } : null);
}

/** Show these voices (by name): all, none, a saved part score that matches, or this pick. */
export function chooseVoices(names: string[]): void {
  const scoreId = currentId();
  if (names.length === voiceNames().length) return choosePart(null);
  if (names.length === 0) {
    set({ partId: null, customVoices: [] });
    savePartView(scoreId, { voices: [] });
    return;
  }
  const match = (get().saved[scoreId] ?? EMPTY).find((p) => sameVoiceSet(p.voices, names));
  if (match) return choosePart(match.id);
  set({ partId: null, customVoices: names });
  savePartView(scoreId, { voices: names });
}

/** Add or take away one voice from what is showing. */
export function togglePartVoice(index: number): void {
  const names = voiceNames();
  const current = partVoicesOf(get(), currentId(), names.map((name) => ({ name }))) ?? names.map((_, i) => i);
  const next = current.includes(index) ? current.filter((i) => i !== index) : [...current, index].sort((a, b) => a - b);
  chooseVoices(next.map((i) => names[i]));
}

function saveFor(scoreId: string, list: PartScore[]) {
  const saved = { ...get().saved, [scoreId]: list };
  savePartStore(saved);
  set({ saved });
}

/** Save the voices showing now as a named part score, and show it. */
export function savePart(label: string, voices: number[]): void {
  const scoreId = currentId();
  const names = voiceNames();
  const part: PartScore = { id: newPartId(), name: label, voices: voices.map((i) => names[i]) };
  saveFor(scoreId, [...(get().saved[scoreId] ?? EMPTY), part]);
  choosePart(part.id);
}

export function deletePart(id: string): void {
  const scoreId = currentId();
  saveFor(scoreId, (get().saved[scoreId] ?? EMPTY).filter((p) => p.id !== id));
  if (get().partId === id) choosePart(null);
}

/** Opening another score brings back what was showing for it. Call once at start-up. */
export function connectPartsToLibrary(): () => void {
  return useLibrary.subscribe((state, prev) => {
    const id = state.lib.current.scoreId;
    if (id !== prev.lib.current.scoreId) set(viewFor(id, get().saved));
  });
}
