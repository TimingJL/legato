// Which voices are on screen: a saved part, a custom subset, or the whole score.

import { useMemo, useRef, useState } from 'react';
import type { Score } from '../legato/format';
import type { Library } from '../legato/library';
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

const EMPTY_PARTS: PartScore[] = [];

export function useParts(lib: Library, score: Score) {
  const [partStore, setPartStore] = useState(loadPartStore);
  const [partId, setPartId] = useState<string | null>(() => {
    const view = loadPartView(lib.current.scoreId);
    if (!view || !('id' in view)) return null;
    return (partStore[lib.current.scoreId] ?? []).some((p) => p.id === view.id) ? view.id : null;
  });
  const [customVoices, setCustomVoices] = useState<string[] | null>(() => {
    const view = loadPartView(lib.current.scoreId);
    return view && 'voices' in view ? view.voices : null;
  });
  const partStoreRef = useRef(partStore);
  partStoreRef.current = partStore;
  const scoreId = lib.current.scoreId;

  const scoreParts = partStore[scoreId] ?? EMPTY_PARTS;
  const partCleared = !partId && customVoices !== null && customVoices.length === 0;
  const wantedKey = partId
    ? (scoreParts.find((p) => p.id === partId)?.voices.join('\0') ?? '')
    : customVoices && customVoices.length
      ? customVoices.join('\0')
      : '';
  const partVoices = useMemo(() => {
    if (partCleared) return [];
    if (!wantedKey) return null;
    const idx = voiceIndexes(wantedKey.split('\0'), score.voices);
    if (!idx.length) return [];
    if (idx.length === score.voices.length) return null;
    return idx;
  }, [partCleared, wantedKey, score.voices]);
  const partVoicesRef = useRef<number[] | null>(null);
  partVoicesRef.current = partVoices;

  const choosePart = (id: string | null) => {
    setPartId(id);
    setCustomVoices(null);
    savePartView(scoreId, id ? { id } : null);
  };

  const chooseVoices = (names: string[]) => {
    if (names.length === score.voices.length) {
      choosePart(null);
      return;
    }
    if (names.length === 0) {
      setPartId(null);
      setCustomVoices([]);
      savePartView(scoreId, { voices: [] });
      return;
    }
    const match = scoreParts.find((p) => sameVoiceSet(p.voices, names));
    if (match) {
      choosePart(match.id);
      return;
    }
    setPartId(null);
    setCustomVoices(names);
    savePartView(scoreId, { voices: names });
  };

  const togglePartVoice = (index: number) => {
    const current = partVoices ?? score.voices.map((_, i) => i);
    const next = current.includes(index) ? current.filter((i) => i !== index) : [...current, index].sort((a, b) => a - b);
    chooseVoices(next.map((i) => score.voices[i].name));
  };

  const savePart = (label: string) => {
    if (!partVoices) return;
    const part: PartScore = {
      id: newPartId(),
      name: label,
      voices: partVoices.map((i) => score.voices[i].name),
    };
    setPartStore((prev) => {
      const next = { ...prev, [scoreId]: [...(prev[scoreId] ?? []), part] };
      savePartStore(next);
      return next;
    });
    choosePart(part.id);
  };

  const deletePart = (id: string) => {
    setPartStore((prev) => {
      const next = { ...prev, [scoreId]: (prev[scoreId] ?? []).filter((p) => p.id !== id) };
      savePartStore(next);
      return next;
    });
    if (partId === id) choosePart(null);
  };

  return {
    partStoreRef,
    partId,
    setPartId,
    setCustomVoices,
    scoreParts,
    partVoices,
    partVoicesRef,
    scoreId,
    choosePart,
    chooseVoices,
    togglePartVoice,
    savePart,
    deletePart,
  };
}
