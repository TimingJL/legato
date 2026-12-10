// Importing a file, fixing a passage with imported pages, and the saved modules
// those imports become. The busy banner, the recognition route, and the voice
// mapping dialog all belong to this one session.
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { t as tr } from '../i18n';
import { parseLegato } from '../legato/format';
import { headerNotes } from './headerNotes';
import { importFile, isScoreImage, pendingRecognition, resumeRecognition, type ImportOutcome, type Route } from '../legato/importer';
import type { Library } from '../legato/library';
import { actions } from '../legato/library';
import { loadModules, rememberModule, renameModule, saveModules, type ScoreModule } from '../legato/modules';
import { OMR_URL } from '../legato/omr';
import { patchJob, patchWhere, type PatchJob, type VoiceMapPrompt } from './patch';
import { insertScore, joinScores, scoreVoices, spliceScore } from '../legato/splice';
import { useStoredChoice } from './hooks';
import { closeDialog, openDialog, toast } from './uiStore';
import type { Sel } from '../legato/edit';

export function useImportSession(opts: {
  projects: Library['projects'];
  srcRef: { current: string };
  sel: Sel | null;
  record: (step: { src: string; sel: Sel | null }) => void;
  setSrc: (next: string | ((s: string) => string)) => void;
  setLib: Dispatch<SetStateAction<Library>>;
  setRange: (range: { from: number; to: number } | null) => void;
  totalMeasures: number;
  activeRange: { from: number; to: number } | null;
}) {
  const {
    projects,
    srcRef,
    sel,
    record,
    setSrc,
    setLib,
    setRange,
    totalMeasures,
    activeRange,
  } = opts;

  const [importing, setImporting] = useState<string | null>(null);
  const [importProgress, setImportProgress] = useState('');
  const importAbortRef = useRef<AbortController | null>(null);
  const [routeFile, setRouteFile] = useState<File | null>(null);
  const [routePatch, setRoutePatch] = useState<File[] | null>(null);
  const patchRef = useRef<PatchJob | null>(null);
  const patchInputRef = useRef<HTMLInputElement>(null);
  const [patchMode, setPatchMode] = useStoredChoice('legato:patchMode', ['replace', 'insert'], 'replace');
  const [patchFrom, setPatchFrom] = useState('');
  const [patchTo, setPatchTo] = useState('');
  const [insertWhere, setInsertWhere] = useStoredChoice('legato:insertWhere', ['start', 'before', 'end'], 'start');
  const [insertBefore, setInsertBefore] = useState('');
  const [patchHot, setPatchHot] = useState(false);
  const [patchFiles, setPatchFiles] = useState<File[]>([]);
  const [modules, setModules] = useState<ScoreModule[]>(loadModules);
  const [modulesOpen, setModulesOpen] = useState(false);
  const modulesOpenRef = useRef(false);
  modulesOpenRef.current = modulesOpen;
  const [moduleDraft, setModuleDraft] = useState<{ id: string; name: string } | null>(null);
  const skipModuleName = useRef(false);
  const [voiceMap, setVoiceMap] = useState<VoiceMapPrompt | null>(null);
  const [dragging, setDragging] = useState(false);

  // Scores imported before modules existed still live in the library. Keep them once.
  useEffect(() => {
    if (localStorage.getItem('legato:modules') !== null) return;
    let next: ScoreModule[] = [];
    for (const project of projects) {
      for (const score of project.scores) next = rememberModule(next, score.src);
    }
    saveModules(next);
    setModules(next);
  }, [projects]);

  const closePatch = () => {
    modulesOpenRef.current = false;
    setModulesOpen(false);
    setPatchHot(false);
    setPatchFiles([]);
    setModuleDraft(null);
  };
  const addPatchFiles = (list: ArrayLike<File>) => {
    const next = Array.from(list);
    if (next.length) setPatchFiles((cur) => [...cur, ...next]);
  };
  const movePatchFile = (index: number, dir: -1 | 1) => {
    setPatchFiles((cur) => {
      const to = index + dir;
      if (to < 0 || to >= cur.length) return cur;
      const next = cur.slice();
      const [item] = next.splice(index, 1);
      next.splice(to, 0, item);
      return next;
    });
  };

  useEffect(() => {
    if (!routeFile && !routePatch) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      patchRef.current = null;
      setRouteFile(null);
      setRoutePatch(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [routeFile, routePatch]);

  const keepModule = (text: string) => {
    setModules((prev) => {
      const next = rememberModule(prev, text);
      if (next !== prev) saveModules(next);
      return next;
    });
  };

  const rememberScore = () => {
    record({ src: srcRef.current, sel });
  };

  const finishPatch = (text: string) => {
    const patch = patchRef.current;
    patchRef.current = null;
    if (!patch) return false;
    keepModule(text);
    const result =
      patch.mode === 'insert'
        ? insertScore(srcRef.current, text, patch.at)
        : spliceScore(srcRef.current, text, patch.from, patch.to);
    if (result.ok) {
      rememberScore();
      setSrc(result.src);
      setRange(null);
      toast(tr('已用匯入{p0}，放進 {brought} 小節。⌘Z 或 Ctrl+Z 可以復原。', { p0: patchWhere(patch), brought: result.brought }));
      return true;
    }
    if (result.mappable) {
      const base = scoreVoices(srcRef.current);
      const incoming = scoreVoices(text);
      setVoiceMap({
        text,
        job: patch,
        reason: result.reason,
        base,
        incoming,
        mapping: incoming.map((_, i) => (i < base.length ? i : -1)),
      });
      return true;
    }
    setLib((l) => actions.addScore(l, l.current.projectId, text));
    toast(tr('{reason}已另外存成一份新的譜。', { reason: result.reason }));
    return true;
  };

  const keepImported = (prompt: VoiceMapPrompt, reason = prompt.reason) => {
    setVoiceMap(null);
    setLib((l) => actions.addScore(l, l.current.projectId, prompt.text));
    toast(tr('{reason}已另外存成一份新的譜。', { reason }));
  };

  const applyVoiceMap = () => {
    if (!voiceMap) return;
    if (!voiceMap.mapping.some((n) => n >= 0)) {
      toast(tr('請至少對上一個聲部。'));
      return;
    }
    const result =
      voiceMap.job.mode === 'insert'
        ? insertScore(srcRef.current, voiceMap.text, voiceMap.job.at, voiceMap.mapping)
        : spliceScore(srcRef.current, voiceMap.text, voiceMap.job.from, voiceMap.job.to, voiceMap.mapping);
    if (!result.ok) {
      keepImported(voiceMap, result.reason);
      return;
    }
    setVoiceMap(null);
    rememberScore();
    setSrc(result.src);
    setRange(null);
    toast(tr('已用匯入{p0}，放進 {brought} 小節。⌘Z 或 Ctrl+Z 可以復原。', { p0: patchWhere(voiceMap.job), brought: result.brought }));
  };

  useEffect(() => {
    if (!voiceMap) return;
    const prompt = voiceMap;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setVoiceMap(null);
      setLib((l) => actions.addScore(l, l.current.projectId, prompt.text));
      toast(tr('{reason}已另外存成一份新的譜。', { reason: prompt.reason }));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [voiceMap, setLib]);

  const track = async (name: string, work: (signal: AbortSignal) => Promise<ImportOutcome>) => {
    const abort = new AbortController();
    importAbortRef.current = abort;
    setImporting(name);
    setImportProgress('');
    let outcome: ImportOutcome;
    try {
      outcome = await work(abort.signal);
    } catch (err) {
      setImporting(null);
      patchRef.current = null;
      toast(abort.signal.aborted ? tr('已取消辨識《{name}》', { name }) : tr((err as Error).message));
      return;
    } finally {
      importAbortRef.current = null;
    }
    setImporting(null);
    if (finishPatch(outcome.text)) return;
    keepModule(outcome.text);
    setLib((l) => actions.addScore(l, l.current.projectId, outcome.text));
    const n = headerNotes(outcome.text).length + parseLegato(outcome.text).errors.length;
    const message = n ? tr('{message}（有 {n} 個提醒）', { message: outcome.message, n }) : outcome.message;
    const shown = tr(message);
    toast(shown, n ? { label: tr('查看'), run: () => openDialog('notes') } : undefined);
  };

  const runImport = (file: File, route?: Route) =>
    track(file.name, (signal) => importFile(file, setImportProgress, route, signal));

  const runPatch = async (files: File[], route?: Route) => {
    const abort = new AbortController();
    importAbortRef.current = abort;
    setImportProgress('');
    const texts: string[] = [];
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setImporting(files.length > 1 ? tr('第 {p0}/{length} 個《{name}》', { p0: i + 1, length: files.length, name: file.name }) : file.name);
        const outcome = await importFile(file, setImportProgress, isScoreImage(file) ? route : undefined, abort.signal);
        texts.push(outcome.text);
      }
    } catch (err) {
      setImporting(null);
      patchRef.current = null;
      toast(abort.signal.aborted ? tr('已取消辨識') : tr((err as Error).message));
      return;
    } finally {
      importAbortRef.current = null;
    }
    setImporting(null);
    let text = texts[0] ?? '';
    if (texts.length > 1) {
      const joined = joinScores(texts);
      if (!joined.ok) {
        patchRef.current = null;
        texts.forEach(keepModule);
        setLib((l) => texts.reduce((acc, part) => actions.addScore(acc, acc.current.projectId, part), l));
        toast(tr('{reason}這 {length} 個檔案已另外各存成一份新的譜。', { reason: joined.reason, length: texts.length }));
        return;
      }
      text = joined.src;
    }
    finishPatch(text);
  };

  const onImport = async (file: File) => {
    if (importing) return;
    // An image can go to Audiveris (clean scans) or to an AI (casual photos): ask.
    if (OMR_URL && isScoreImage(file)) {
      setRouteFile(file);
      return;
    }
    await runImport(file);
  };

  const chooseRoute = (route: Route) => {
    const batch = routePatch;
    const file = routeFile;
    setRouteFile(null);
    setRoutePatch(null);
    const files = batch ?? (file ? [file] : []);
    if (!files.length) return;
    // The built-in AI recognizer only exists on the dev server; online, use the person's own AI chat.
    if (route === 'ai' && !import.meta.env.DEV) {
      patchRef.current = null;
      if (batch && batch.length > 1) {
        toast(tr('線上版的 AI 轉換一次只能處理一個檔案。請改用自動辨識，或一次修正一頁。'));
        return;
      }
      openDialog('external');
      toast(tr('照著步驟複製指令，再把《{name}》拖進 AI 對話', { name: files[0].name }));
      return;
    }
    if (batch) void runPatch(batch, route);
    else void runImport(file!, route);
  };

  const beginPatch = () => {
    const files = patchFiles;
    if (files.length === 0 || importing) return;
    const job = patchJob(patchMode, patchFrom, patchTo, insertWhere, insertBefore, totalMeasures);
    if (!job.ok) {
      toast(tr(job.reason));
      return;
    }
    patchRef.current = job.job;
    closePatch();
    if (OMR_URL && files.some(isScoreImage)) {
      setRoutePatch(files);
      return;
    }
    void runPatch(files);
  };

  const beginModule = (mod: ScoreModule) => {
    if (importing) return;
    const job = patchJob(patchMode, patchFrom, patchTo, insertWhere, insertBefore, totalMeasures);
    if (!job.ok) {
      toast(tr(job.reason));
      return;
    }
    patchRef.current = job.job;
    closePatch();
    finishPatch(mod.src);
  };

  const dropModule = (id: string) => {
    setModules((prev) => {
      const next = prev.filter((m) => m.id !== id);
      saveModules(next);
      return next;
    });
    setModuleDraft((cur) => (cur?.id === id ? null : cur));
  };

  const cancelModuleName = () => {
    skipModuleName.current = true;
    setModuleDraft(null);
  };

  const commitModuleName = () => {
    if (skipModuleName.current) {
      skipModuleName.current = false;
      return;
    }
    const draft = moduleDraft;
    setModuleDraft(null);
    if (!draft) return;
    const name = draft.name.trim();
    if (!name) return;
    setModules((prev) => {
      const next = renameModule(prev, draft.id, name);
      if (next !== prev) saveModules(next);
      return next;
    });
  };

  const openPatch = () => {
    if (activeRange) {
      setPatchFrom(String(activeRange.from));
      setPatchTo(String(activeRange.to));
      setInsertBefore(String(activeRange.from));
    }
    setModulesOpen(true);
  };

  const onImportRef = useRef(onImport);
  onImportRef.current = onImport;
  const trackRef = useRef(track);
  trackRef.current = track;
  const resumedRef = useRef(false);
  useEffect(() => {
    if (resumedRef.current) return; // dev StrictMode runs effects twice
    resumedRef.current = true;
    const job = pendingRecognition();
    if (job) void trackRef.current(job.name, (signal) => resumeRecognition(job, setImportProgress, signal));
  }, []);

  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (modulesOpenRef.current) return;
      depth++;
      setDragging(true);
    };
    const onOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const onLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const onDrop = (e: DragEvent) => {
      const dropped = Array.from(e.dataTransfer?.files ?? []);
      if (!dropped.length) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      if (modulesOpenRef.current) {
        if ((e.target as Element | null)?.closest?.('.patch-drop')) return;
        setPatchFiles((cur) => [...cur, ...dropped]);
        setPatchHot(false);
        return;
      }
      const file = e.dataTransfer?.files[0];
      if (file) {
        closeDialog('library');
        void onImportRef.current(file);
      }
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
  }, []);

  return {
    importing,
    importProgress,
    importAbortRef,
    routeFile,
    setRouteFile,
    routePatch,
    setRoutePatch,
    patchRef,
    patchInputRef,
    patchMode,
    setPatchMode,
    patchFrom,
    setPatchFrom,
    patchTo,
    setPatchTo,
    insertWhere,
    setInsertWhere,
    insertBefore,
    setInsertBefore,
    patchHot,
    setPatchHot,
    patchFiles,
    setPatchFiles,
    modules,
    modulesOpen,
    modulesOpenRef,
    moduleDraft,
    setModuleDraft,
    voiceMap,
    setVoiceMap,
    dragging,
    addPatchFiles,
    movePatchFile,
    closePatch,
    onImport,
    chooseRoute,
    beginPatch,
    beginModule,
    dropModule,
    cancelModuleName,
    commitModuleName,
    openPatch,
    keepModule,
    keepImported,
    applyVoiceMap,
  };
}
