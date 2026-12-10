// Bringing scores in: importing a file as a new score, recognizing a photo or
// PDF (with a choice of how), and patching the open score with re-imported
// pages ("用匯入修正": replace measures or insert them). Imported scores are
// kept as modules so they can be patched in again without recognizing twice.
import { create } from 'zustand';
import { actions } from '../legato/library';
import { parseLegato } from '../legato/format';
import {
  importFile,
  isScoreImage,
  pendingRecognition,
  resumeRecognition,
  type ImportOutcome,
  type Route,
} from '../legato/importer';
import { OMR_URL } from '../legato/omr';
import { insertScore, joinScores, scoreVoices, spliceScore } from '../legato/splice';
import { loadModules, rememberModule, renameModule, saveModules, type ScoreModule } from '../legato/modules';
import { patchJob, patchWhere, type PatchJob, type VoiceMapPrompt } from '../app/patch';
import { headerNotes } from '../app/headerNotes';
import { getSrc, setSrc, updateLibrary, useLibrary } from './library';
import { recordUndo, setRange } from './editor';
import { closePanel, openPanel, toast } from './ui';
import { t as tr } from '../i18n';

type Mode = 'replace' | 'insert';
type Where = 'start' | 'before' | 'end';

interface ImporterState {
  /** The file being recognized (its name), or null. */
  importing: string | null;
  /** What the recognizer says it is doing. */
  progress: string;
  /** A photo waiting for the person to pick how it is recognized. */
  routeFile: File | null;
  /** Patch pages that still need a recognition route for their photos. */
  routePatch: File[] | null;
  /** Re-imported parts that don't line up with the score: which goes where. */
  voiceMap: VoiceMapPrompt | null;
  modules: ScoreModule[];
  /** A module being renamed. */
  moduleDraft: { id: string; name: string } | null;
  /** The patch panel ("用匯入修正") and its form. */
  railOpen: boolean;
  mode: Mode;
  from: string;
  to: string;
  where: Where;
  before: string;
  /** Files chosen for the patch, in page order. */
  files: File[];
  /** A file is being dragged over the patch drop area. */
  hot: boolean;
  /** A file is being dragged over the page. */
  dragging: boolean;
}

function stored<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : fallback;
  } catch {
    return fallback;
  }
}

function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable */
  }
}

export const useImporter = create<ImporterState>()(() => ({
  importing: null,
  progress: '',
  routeFile: null,
  routePatch: null,
  voiceMap: null,
  modules: (() => {
    try {
      return loadModules();
    } catch {
      return [];
    }
  })(),
  moduleDraft: null,
  railOpen: false,
  mode: stored('legato:patchMode', ['replace', 'insert'], 'replace'),
  from: '',
  to: '',
  where: stored('legato:insertWhere', ['start', 'before', 'end'], 'start'),
  before: '',
  files: [],
  hot: false,
  dragging: false,
}));

const set = useImporter.setState;
const get = useImporter.getState;

// The patch job waiting for its import to finish, and the running import's abort switch.
let pendingPatch: PatchJob | null = null;
let abort: AbortController | null = null;
// Escape / blur both end a rename: Escape cancels, so the blur after it must not save.
let skipModuleName = false;

const setProgress = (progress: string) => set({ progress });
const addScore = (text: string) => updateLibrary((l) => actions.addScore(l, l.current.projectId, text));

// ---------- Form ----------

export const setPatchMode = (mode: Mode) => {
  set({ mode });
  remember('legato:patchMode', mode);
};
export const setInsertWhere = (where: Where) => {
  set({ where });
  remember('legato:insertWhere', where);
};
export const setPatchFrom = (from: string) => set({ from });
export const setPatchTo = (to: string) => set({ to });
export const setInsertBefore = (before: string) => set({ before });
export const setPatchHot = (hot: boolean) => set({ hot });
export const setModuleDraft = (moduleDraft: ImporterState['moduleDraft']) => set({ moduleDraft });

export function addPatchFiles(list: ArrayLike<File>): void {
  const next = Array.from(list);
  if (next.length) set((s) => ({ files: [...s.files, ...next] }));
}

export function movePatchFile(index: number, dir: -1 | 1): void {
  set((s) => {
    const to = index + dir;
    if (to < 0 || to >= s.files.length) return s;
    const files = s.files.slice();
    const [item] = files.splice(index, 1);
    files.splice(to, 0, item);
    return { files };
  });
}

export const removePatchFile = (index: number) => set((s) => ({ files: s.files.filter((_, j) => j !== index) }));

/** Open the patch panel, with the practice range (if any) filled in. */
export function openPatch(range: { from: number; to: number } | null): void {
  if (range) set({ from: String(range.from), to: String(range.to), before: String(range.from) });
  set({ railOpen: true });
}

export function closePatch(): void {
  set({ railOpen: false, hot: false, files: [], moduleDraft: null });
}

// ---------- Modules ----------

export function keepModule(text: string): void {
  const prev = get().modules;
  const next = rememberModule(prev, text);
  if (next === prev) return;
  saveModules(next);
  set({ modules: next });
}

export function dropModule(id: string): void {
  const modules = get().modules.filter((m) => m.id !== id);
  saveModules(modules);
  set((s) => ({ modules, moduleDraft: s.moduleDraft?.id === id ? null : s.moduleDraft }));
}

export function cancelModuleName(): void {
  skipModuleName = true;
  set({ moduleDraft: null });
}

export function commitModuleName(): void {
  if (skipModuleName) {
    skipModuleName = false;
    return;
  }
  const draft = get().moduleDraft;
  set({ moduleDraft: null });
  const name = draft?.name.trim();
  if (!draft || !name) return;
  const prev = get().modules;
  const next = renameModule(prev, draft.id, name);
  if (next === prev) return;
  saveModules(next);
  set({ modules: next });
}

/** Scores imported before modules existed still live in the library: keep them once. */
export function seedModulesFromLibrary(): void {
  try {
    if (localStorage.getItem('legato:modules') !== null) return;
  } catch {
    return;
  }
  let next: ScoreModule[] = [];
  for (const project of useLibrary.getState().lib.projects) {
    for (const score of project.scores) next = rememberModule(next, score.src);
  }
  saveModules(next);
  set({ modules: next });
}

// ---------- Patching ----------

const patched = (job: PatchJob, brought: number) =>
  toast(tr("已用匯入{p0}，放進 {brought} 小節。⌘Z 或 Ctrl+Z 可以復原。", { p0: patchWhere(job), brought }));

/**
 * Put imported text into the open score as the waiting patch job says.
 * Returns false when there was no job (so the text becomes a new score).
 */
function finishPatch(text: string): boolean {
  const job = pendingPatch;
  pendingPatch = null;
  if (!job) return false;
  keepModule(text);
  const result = job.mode === 'insert' ? insertScore(getSrc(), text, job.at) : spliceScore(getSrc(), text, job.from, job.to);
  if (result.ok) {
    recordUndo();
    setSrc(result.src);
    setRange(null);
    patched(job, result.brought);
    return true;
  }
  if (result.mappable) {
    const base = scoreVoices(getSrc());
    const incoming = scoreVoices(text);
    set({
      voiceMap: {
        text,
        job,
        reason: result.reason,
        base,
        incoming,
        mapping: incoming.map((_, i) => (i < base.length ? i : -1)),
      },
    });
    return true;
  }
  addScore(text);
  toast(tr("{reason}已另外存成一份新的譜。", { reason: result.reason }));
  return true;
}

/** Keep a re-import that couldn't be patched in as a score of its own. */
export function keepImported(prompt: VoiceMapPrompt, reason = prompt.reason): void {
  set({ voiceMap: null });
  addScore(prompt.text);
  toast(tr("{reason}已另外存成一份新的譜。", { reason }));
}

export function setVoiceMapping(i: number, target: number): void {
  set((s) => {
    if (!s.voiceMap) return s;
    const mapping = s.voiceMap.mapping.slice();
    if (target >= 0) {
      const other = mapping.indexOf(target);
      if (other >= 0 && other !== i) mapping[other] = -1;
    }
    mapping[i] = target;
    return { voiceMap: { ...s.voiceMap, mapping } };
  });
}

export function applyVoiceMap(): void {
  const voiceMap = get().voiceMap;
  if (!voiceMap) return;
  if (!voiceMap.mapping.some((n) => n >= 0)) {
    toast(tr("請至少對上一個聲部。"));
    return;
  }
  const { job, text, mapping } = voiceMap;
  const result =
    job.mode === 'insert'
      ? insertScore(getSrc(), text, job.at, mapping)
      : spliceScore(getSrc(), text, job.from, job.to, mapping);
  if (!result.ok) return keepImported(voiceMap, result.reason);
  set({ voiceMap: null });
  recordUndo();
  setSrc(result.src);
  setRange(null);
  patched(job, result.brought);
}

// ---------- Importing ----------

/** Show the busy banner while `work` runs (cancellable), then add the score it produces. */
async function track(name: string, work: (signal: AbortSignal) => Promise<ImportOutcome>): Promise<void> {
  const controller = new AbortController();
  abort = controller;
  set({ importing: name, progress: '' });
  let outcome: ImportOutcome;
  try {
    outcome = await work(controller.signal);
  } catch (err) {
    set({ importing: null });
    pendingPatch = null;
    toast(controller.signal.aborted ? tr("已取消辨識《{name}》", { name }) : tr((err as Error).message));
    return;
  } finally {
    abort = null;
  }
  set({ importing: null });
  if (finishPatch(outcome.text)) return;
  keepModule(outcome.text);
  addScore(outcome.text);
  const n = headerNotes(outcome.text).length + parseLegato(outcome.text).errors.length;
  const message = n ? tr("{message}（有 {n} 個提醒）", { message: outcome.message, n }) : outcome.message;
  toast(tr(message), n ? { label: tr("查看"), run: () => openPanel('notes') } : undefined);
}

export const cancelImport = () => abort?.abort();

const runImport = (file: File, route?: Route) =>
  track(file.name, (signal) => importFile(file, setProgress, route, signal));

/** Import a file as a new score. A photo can go to Audiveris or to an AI: ask which first. */
export async function importScoreFile(file: File): Promise<void> {
  if (get().importing) return;
  if (OMR_URL && isScoreImage(file)) {
    set({ routeFile: file });
    return;
  }
  await runImport(file);
}

/** Recognize the patch pages one after another, join them, and patch them in. */
async function runPatch(files: File[], route?: Route): Promise<void> {
  const controller = new AbortController();
  abort = controller;
  set({ progress: '' });
  const texts: string[] = [];
  try {
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      set({
        importing:
          files.length > 1 ? tr("第 {p0}/{length} 個《{name}》", { p0: i + 1, length: files.length, name: file.name }) : file.name,
      });
      const outcome = await importFile(file, setProgress, isScoreImage(file) ? route : undefined, controller.signal);
      texts.push(outcome.text);
    }
  } catch (err) {
    set({ importing: null });
    pendingPatch = null;
    toast(controller.signal.aborted ? tr("已取消辨識") : tr((err as Error).message));
    return;
  } finally {
    abort = null;
  }
  set({ importing: null });
  let text = texts[0] ?? '';
  if (texts.length > 1) {
    const joined = joinScores(texts);
    if (!joined.ok) {
      pendingPatch = null;
      texts.forEach(keepModule);
      updateLibrary((l) => texts.reduce((acc, part) => actions.addScore(acc, acc.current.projectId, part), l));
      toast(tr("{reason}這 {length} 個檔案已另外各存成一份新的譜。", { reason: joined.reason, length: texts.length }));
      return;
    }
    text = joined.src;
  }
  finishPatch(text);
}

/** The patch form as a job, or a toast saying what is missing. */
function readJob(totalMeasures: number): PatchJob | null {
  const { mode, from, to, where, before } = get();
  const job = patchJob(mode, from, to, where, before, totalMeasures);
  if (job.ok) return job.job;
  toast(tr(job.reason));
  return null;
}

/** Start patching with the chosen files. */
export function beginPatch(totalMeasures: number): void {
  const { files, importing } = get();
  if (files.length === 0 || importing) return;
  const job = readJob(totalMeasures);
  if (!job) return;
  pendingPatch = job;
  closePatch();
  if (OMR_URL && files.some(isScoreImage)) {
    set({ routePatch: files });
    return;
  }
  void runPatch(files);
}

/** Patch with a module imported earlier (no recognition). */
export function beginModule(mod: ScoreModule, totalMeasures: number): void {
  if (get().importing) return;
  const job = readJob(totalMeasures);
  if (!job) return;
  pendingPatch = job;
  closePatch();
  finishPatch(mod.src);
}

/** The person picked how to recognize the waiting photo(s). */
export function chooseRoute(route: Route): void {
  const { routePatch: batch, routeFile: file } = get();
  set({ routeFile: null, routePatch: null });
  const files = batch ?? (file ? [file] : []);
  if (!files.length) return;
  // The built-in AI recognizer only exists on the dev server; online, use the person's own AI chat.
  if (route === 'ai' && !import.meta.env.DEV) {
    pendingPatch = null;
    if (batch && batch.length > 1) {
      toast(tr("線上版的 AI 轉換一次只能處理一個檔案。請改用自動辨識，或一次修正一頁。"));
      return;
    }
    openPanel('externalAi');
    toast(tr("照著步驟複製指令，再把《{name}》拖進 AI 對話", { name: files[0].name }));
    return;
  }
  if (batch) void runPatch(batch, route);
  else void runImport(file!, route);
}

/** Close the route question without importing. */
export function closeRoute(): void {
  pendingPatch = null;
  set({ routeFile: null, routePatch: null });
}

/** A score made with the person's own AI chat. */
export function addExternalScore(text: string, message: string): void {
  keepModule(text);
  addScore(text);
  toast(tr(message));
}

/** A recognition still waiting on the server from before a reload: keep waiting for it. */
export function resumePendingRecognition(): void {
  const job = pendingRecognition();
  if (job) void track(job.name, (signal) => resumeRecognition(job, setProgress, signal));
}

/**
 * Drop a file anywhere on the page to import it (or, with the patch panel
 * open, to add it to the patch). Call once at start-up.
 */
export function connectDragAndDrop(): () => void {
  let depth = 0;
  const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
  const onEnter = (e: DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (get().railOpen) return;
    depth++;
    set({ dragging: true });
  };
  const onOver = (e: DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  };
  const onLeave = (e: DragEvent) => {
    if (!hasFiles(e)) return;
    depth = Math.max(0, depth - 1);
    if (depth === 0) set({ dragging: false });
  };
  const onDrop = (e: DragEvent) => {
    const dropped = Array.from(e.dataTransfer?.files ?? []);
    if (!dropped.length) return;
    e.preventDefault();
    depth = 0;
    set({ dragging: false });
    if (get().railOpen) {
      if ((e.target as Element | null)?.closest?.('.patch-drop')) return;
      set((s) => ({ files: [...s.files, ...dropped], hot: false }));
      return;
    }
    closePanel('library');
    void importScoreFile(dropped[0]);
  };
  window.addEventListener('dragenter', onEnter);
  window.addEventListener('dragover', onOver);
  window.addEventListener('dragleave', onLeave);
  window.addEventListener('drop', onDrop);
  return () => {
    window.removeEventListener('dragenter', onEnter);
    window.removeEventListener('dragover', onOver);
    window.removeEventListener('dragleave', onLeave);
    window.removeEventListener('drop', onDrop);
  };
}

/** A question about an import is on screen (keyboard shortcuts on the score wait). */
export function importDialogOpen(): boolean {
  const { routeFile, routePatch, voiceMap } = get();
  return !!(routeFile || routePatch || voiceMap);
}
