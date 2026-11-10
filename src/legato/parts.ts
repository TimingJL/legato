// Part layouts the user makes for one score ("只看 Bass"、"Bass + Piano").
// Stored beside the library, keyed by score id, so the score text itself stays the full score.

export interface PartScore {
  id: string;
  name: string;
  /** Voice names, matched against the score. Missing names are skipped. */
  voices: string[];
}

const STORE_KEY = 'legato:parts';
const VIEW_KEY = 'legato:partView';

export function newPartId(): string {
  return Math.random().toString(36).slice(2, 10);
}

export function loadPartStore(): Record<string, PartScore[]> {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return {};
    return clean(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function savePartStore(store: Record<string, PartScore[]>) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(store));
  } catch {
    /* storage unavailable or full */
  }
}

/** A remembered view: a saved part, or a one-off set of voice names. */
export type PartView = { id: string } | { voices: string[] };

export function loadPartView(scoreId: string): PartView | null {
  try {
    const all = JSON.parse(localStorage.getItem(VIEW_KEY) || '{}') as Record<string, unknown>;
    const value = all[scoreId];
    if (typeof value === 'string' && value) return { id: value };
    if (value && typeof value === 'object' && Array.isArray((value as { voices?: unknown }).voices)) {
      const voices = (value as { voices: unknown[] }).voices.filter(
        (v): v is string => typeof v === 'string' && v.trim() !== '',
      );
      return { voices };
    }
    return null;
  } catch {
    return null;
  }
}

export function savePartView(scoreId: string, view: PartView | null) {
  try {
    const all = JSON.parse(localStorage.getItem(VIEW_KEY) || '{}') as Record<string, unknown>;
    if (view) all[scoreId] = view;
    else delete all[scoreId];
    localStorage.setItem(VIEW_KEY, JSON.stringify(all));
  } catch {
    /* storage unavailable or full */
  }
}

/** Same names, ignoring order. Duplicate names still have to match one for one. */
export function sameVoiceSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const left = [...b];
  for (const name of a) {
    const i = left.indexOf(name);
    if (i < 0) return false;
    left.splice(i, 1);
  }
  return true;
}

/** Indexes of `wanted` names that still exist, in score order. */
export function voiceIndexes(wanted: string[], voices: { name: string }[]): number[] {
  const used = new Set<number>();
  const out: number[] = [];
  for (const name of wanted) {
    const i = voices.findIndex((v, idx) => !used.has(idx) && v.name === name);
    if (i >= 0) {
      used.add(i);
      out.push(i);
    }
  }
  out.sort((a, b) => a - b);
  return out;
}

/** Names in a saved part that this score no longer has. */
export function missingVoices(wanted: string[], voices: { name: string }[]): string[] {
  const left = voices.map((v) => v.name);
  const missing: string[] = [];
  for (const name of wanted) {
    const i = left.indexOf(name);
    if (i < 0) missing.push(name);
    else left.splice(i, 1);
  }
  return missing;
}

function clean(data: unknown): Record<string, PartScore[]> {
  if (!data || typeof data !== 'object') return {};
  const out: Record<string, PartScore[]> = {};
  for (const [scoreId, list] of Object.entries(data as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue;
    const parts: PartScore[] = [];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const p = item as Partial<PartScore>;
      if (typeof p.id !== 'string' || typeof p.name !== 'string' || !Array.isArray(p.voices)) continue;
      const voices = p.voices.filter((v): v is string => typeof v === 'string' && v.trim() !== '').map((v) => v.trim());
      const name = p.name.trim();
      if (!name || voices.length === 0) continue;
      parts.push({ id: p.id, name, voices });
    }
    if (parts.length) out[scoreId] = parts;
  }
  return out;
}
