// Imported scores kept so they can be inserted again without recognizing the file twice.
import { scoreTitle } from './library';
import { t as tr } from '../i18n';


export interface ScoreModule {
  id: string;
  name: string;
  src: string;
  updatedAt: number;
}

const KEY = 'legato:modules';
const LIMIT = 40;

export function loadModules(): ScoreModule[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as ScoreModule[];
    return Array.isArray(list) ? list.filter((m) => m && m.id && m.src) : [];
  } catch {
    return [];
  }
}

export function saveModules(list: ScoreModule[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* storage full or unavailable */
  }
}

/** Remember this text unless the same score is already saved. */
export function rememberModule(list: ScoreModule[], src: string, name?: string): ScoreModule[] {
  if (!src.trim() || list.some((m) => m.src === src)) return list;
  const next: ScoreModule = {
    id: Math.random().toString(36).slice(2, 10),
    name: (name || scoreTitle(src) || tr("匯入的譜")).slice(0, 80),
    src,
    updatedAt: Date.now(),
  };
  return [next, ...list].slice(0, LIMIT);
}

/** Rename one saved import. An empty name leaves the list unchanged. */
export function renameModule(list: ScoreModule[], id: string, name: string): ScoreModule[] {
  const trimmed = name.trim().slice(0, 80);
  if (!trimmed) return list;
  let changed = false;
  const next = list.map((m) => {
    if (m.id !== id || m.name === trimmed) return m;
    changed = true;
    return { ...m, name: trimmed, updatedAt: Date.now() };
  });
  return changed ? next : list;
}
