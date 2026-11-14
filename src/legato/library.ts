// Projects and scores, stored in this browser's localStorage.
import { ODE_TO_JOY } from './examples';
import { t as tr } from '../i18n';


export interface ScoreDoc {
  id: string;
  src: string;
  updatedAt: number;
}

export interface Project {
  id: string;
  name: string;
  scores: ScoreDoc[];
}

export interface Library {
  projects: Project[];
  current: { projectId: string; scoreId: string };
}

const KEY = 'legato:library';
const LEGACY_KEY = 'legato:score';

export const NEW_SCORE = `# ${tr("新的譜")}
key: C
meter: 4/4
tempo: 90

## ${tr("旋律")} {instrument: piano}
C D E F | G2 G2 | A A A A | G4 |]
`;

export function uid(): string {
  return Math.random().toString(36).slice(2, 10);
}

export function scoreTitle(src: string): string {
  const m = src.match(/^#\s+(.+)$/m);
  return m ? m[1].trim() : tr("未命名的譜");
}

function fresh(firstSrc: string): Library {
  const score: ScoreDoc = { id: uid(), src: firstSrc, updatedAt: Date.now() };
  const project: Project = { id: uid(), name: tr("我的第一個專案"), scores: [score] };
  return { projects: [project], current: { projectId: project.id, scoreId: score.id } };
}

export function loadLibrary(): Library {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const lib = JSON.parse(raw) as Library;
      if (lib.projects?.length) return ensureCurrent(lib);
    }
    return fresh(localStorage.getItem(LEGACY_KEY) || ODE_TO_JOY);
  } catch {
    return fresh(ODE_TO_JOY);
  }
}

export function saveLibrary(lib: Library) {
  try {
    localStorage.setItem(KEY, JSON.stringify(lib));
  } catch {
    /* storage unavailable or full */
  }
}

/** Make sure `current` points at a score that exists. */
export function ensureCurrent(lib: Library): Library {
  if (lib.projects.length === 0) return fresh(NEW_SCORE);
  const p = lib.projects.find((x) => x.id === lib.current?.projectId);
  if (p?.scores.some((s) => s.id === lib.current.scoreId)) return lib;
  const project = p && p.scores.length ? p : lib.projects.find((x) => x.scores.length);
  if (!project) {
    const score: ScoreDoc = { id: uid(), src: NEW_SCORE, updatedAt: Date.now() };
    const first = { ...lib.projects[0], scores: [score] };
    return {
      projects: [first, ...lib.projects.slice(1)],
      current: { projectId: first.id, scoreId: score.id },
    };
  }
  return { ...lib, current: { projectId: project.id, scoreId: project.scores[0].id } };
}

export function currentScore(lib: Library): ScoreDoc {
  const p = lib.projects.find((x) => x.id === lib.current.projectId)!;
  return p.scores.find((s) => s.id === lib.current.scoreId)!;
}

function mapProject(lib: Library, projectId: string, fn: (p: Project) => Project): Library {
  return { ...lib, projects: lib.projects.map((p) => (p.id === projectId ? fn(p) : p)) };
}

/**
 * A score in the library that a shared one is "the same" as: one with the very
 * same text, else one with the same title (an earlier copy, maybe edited since).
 */
export function findShared(
  lib: Library,
  src: string,
): { projectId: string; scoreId: string; title: string; same: boolean } | null {
  const all = lib.projects.flatMap((p) => p.scores.map((s) => ({ projectId: p.id, s })));
  const same = all.find(({ s }) => s.src === src);
  if (same) return { projectId: same.projectId, scoreId: same.s.id, title: scoreTitle(src), same: true };
  const title = scoreTitle(src);
  const named = all.find(({ s }) => scoreTitle(s.src) === title);
  return named ? { projectId: named.projectId, scoreId: named.s.id, title, same: false } : null;
}

export const actions = {
  updateCurrentSrc(lib: Library, src: string): Library {
    const { projectId, scoreId } = lib.current;
    return mapProject(lib, projectId, (p) => ({
      ...p,
      scores: p.scores.map((s) => (s.id === scoreId ? { ...s, src, updatedAt: Date.now() } : s)),
    }));
  },

  /** Put new text into a score (e.g. a shared version over an older copy) and open it. */
  replaceScore(lib: Library, projectId: string, scoreId: string, src: string): Library {
    const next = mapProject(lib, projectId, (p) => ({
      ...p,
      scores: p.scores.map((s) => (s.id === scoreId ? { ...s, src, updatedAt: Date.now() } : s)),
    }));
    return { ...next, current: { projectId, scoreId } };
  },

  open(lib: Library, projectId: string, scoreId: string): Library {
    return { ...lib, current: { projectId, scoreId } };
  },

  addScore(lib: Library, projectId: string, src = NEW_SCORE): Library {
    const score: ScoreDoc = { id: uid(), src, updatedAt: Date.now() };
    const next = mapProject(lib, projectId, (p) => ({ ...p, scores: [...p.scores, score] }));
    return { ...next, current: { projectId, scoreId: score.id } };
  },

  duplicateScore(lib: Library, projectId: string, scoreId: string): Library {
    const p = lib.projects.find((x) => x.id === projectId);
    const s = p?.scores.find((x) => x.id === scoreId);
    if (!s) return lib;
    const title = scoreTitle(s.src);
    const src = s.src.replace(/^#\s+.+$/m, tr("# {title}（副本）", { title: title }));
    return actions.addScore(lib, projectId, src);
  },

  deleteScore(lib: Library, projectId: string, scoreId: string): Library {
    const next = mapProject(lib, projectId, (p) => ({
      ...p,
      scores: p.scores.filter((s) => s.id !== scoreId),
    }));
    return ensureCurrent(next);
  },

  addProject(lib: Library, name = tr("新專案")): Library {
    const score: ScoreDoc = { id: uid(), src: NEW_SCORE, updatedAt: Date.now() };
    const project: Project = { id: uid(), name, scores: [score] };
    return { projects: [...lib.projects, project], current: { projectId: project.id, scoreId: score.id } };
  },

  renameProject(lib: Library, projectId: string, name: string): Library {
    return mapProject(lib, projectId, (p) => ({ ...p, name: name.trim() || p.name }));
  },

  deleteProject(lib: Library, projectId: string): Library {
    return ensureCurrent({ ...lib, projects: lib.projects.filter((p) => p.id !== projectId) });
  },
};
