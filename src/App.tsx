import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import abcjs, { type ClickListener, type TuneObject } from 'abcjs';
import { duplicateVoice, moveVoice, parseLegato, removeVoice, renameVoice, setTranspose, setVoiceAttr, toAbc, type BarNumbers } from './legato/format';
import { VoiceMenu } from './components/VoiceMenu';
import { ExternalAi } from './components/ExternalAi';
import { ExportDialog } from './components/ExportDialog';
import { DRUMS, drumByKey, drumByStep, drumStep, isDrums } from './legato/drums';
import {
  DownloadIcon,
  ShareIcon,
  FocusIcon,
  GearIcon,
  MenuIcon,
  MoonIcon,
  PauseIcon,
  PlayIcon,
  SpinnerIcon,
  StopIcon,
  SunIcon,
  SlidersIcon,
} from './components/Icons';
import { findInstrument, instrumentGroups } from './legato/instruments';
import { Player, type VoiceMix } from './legato/player';
import {
  copyShareUrl,
  hasSharedScore,
  LONG_LINK,
  saveExpiry,
  savedExpiry,
  scoreFromLocation,
  scoreFromShortLink,
  sharedScoreId,
  shareUrl,
  type SharedLink,
} from './legato/share';
import { formatExpiry, type ShareExpiry } from './legato/shareExpiry';
import { ShareMenu } from './components/ShareMenu';
import { QrDialog } from './components/QrDialog';
import { notePlace } from './legato/notePlace';
import { checkScore } from './legato/validate';
import { recheck } from './legato/recheck';
import { MoreMenu } from './components/MoreMenu';
import { ScoreToolsMenu } from './components/ScoreToolsMenu';
import './components/SettingsTabs.css';
import { keyName, keyOptions, parseKey, transposeTo } from './legato/keys';
import { DEFAULT_TRANSPOSITION, TRANSPOSITIONS } from './legato/transpositions';
import {
  actions,
  findShared,
  currentScore,
  ensureCurrent,
  loadLibrary,
  saveLibrary,
  scoreTitle,
  type Library,
} from './legato/library';
import { downloadScore, fileTitle } from './legato/download';
import { Drawer } from './components/Drawer';
import { ModuleRail } from './components/ModuleRail';
import {
  importFile,
  isScoreImage,
  pendingRecognition,
  resumeRecognition,
  type ImportOutcome,
  type Route,
} from './legato/importer';
import { OMR_URL } from './legato/omr';
import { measureCount, measureStarts } from './legato/measures';
import { deleteMeasures, insertScore, joinScores, scoreVoices, spliceScore } from './legato/splice';
import { loadModules, rememberModule, renameModule, saveModules, type ScoreModule } from './legato/modules';
import { Metronome, beatsInScore, beatsPerBar, placeAt } from './legato/metronome';
import { MetronomeDialog } from './components/MetronomeDialog';
import { PartMenu } from './components/PartMenu';
import {
  loadPartStore,
  loadPartView,
  newPartId,
  sameVoiceSet,
  savePartStore,
  savePartView,
  voiceIndexes,
  type PartScore,
} from './legato/parts';
import { centerLyrics, closestLyric, drawOverlay } from './legato/overlay';
import { applyTheme, effectiveTheme, loadTheme, systemPrefersDark, type ThemeChoice } from './legato/theme';
import { LibraryDrawer } from './components/LibraryDrawer';
import { NotePopover } from './components/NotePopover';
import { EditToolbar, DURATIONS } from './components/EditToolbar';
import { PianoKeys } from './components/PianoKeys';
import { ScoreInfoDialog } from './components/ScoreInfoDialog';
import { fixWrappedFields } from './legato/abcFix';
import * as E from './legato/edit';
import './App.css';
import { lang, setLang, t as tr } from './i18n';


const MIN_BPM = 20;

function storedNum(key: string, fallback: number, min: number, max: number): number {
  const n = Number(localStorage.getItem(key));
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n) : fallback;
}
function storedChoice<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  const value = localStorage.getItem(key);
  return (allowed as readonly string[]).includes(value ?? '') ? (value as T) : fallback;
}
const MAX_BPM = 300;

interface Practice {
  volume: number;
  muted: boolean;
  solo: boolean;
}
const DEFAULT_PRACTICE: Practice = { volume: 0.8, muted: false, solo: false };
const EMPTY_PARTS: PartScore[] = [];

function initialLibrary(): Library {
  return loadLibrary();
}

const THEME_OPTIONS: { id: ThemeChoice; label: string }[] = [
  { id: 'system', label: tr("自動") },
  { id: 'light', label: tr("淺色") },
  { id: 'dark', label: tr("深色") },
];

const BARS_KEY = 'legato:barnumbers';
const BAR_OPTIONS: { id: BarNumbers; label: string }[] = [
  { id: 'every', label: tr("每小節") },
  { id: 'line', label: tr("每行開頭") },
  { id: 'none', label: tr("不顯示") },
];

// How measures are laid out in lines: fit the screen, as the text is written, or N per line.
type Layout = 'auto' | 'source' | number;
const LAYOUT_KEY = 'legato:layout';
const LAYOUT_COUNTS = [2, 3, 4, 5, 6, 8];
function initialLayout(): Layout {
  try {
    const v = localStorage.getItem(LAYOUT_KEY);
    if (v === 'source') return v;
    if (LAYOUT_COUNTS.includes(Number(v))) return Number(v);
  } catch {
    /* storage unavailable */
  }
  return 'auto';
}
/** abcjs `lineBreaks`: break after every `n`th measure (0-based measure indexes). */
const breaksEvery = (n: number) => Array.from({ length: 2000 }, (_, i) => (i + 1) * n - 1);

function initialBars(): BarNumbers {
  try {
    const v = localStorage.getItem(BARS_KEY);
    if (v === 'every' || v === 'line' || v === 'none') return v;
  } catch {
    /* storage unavailable */
  }
  return 'every';
}

// Where people can reach the maker (shown in the settings drawer).

// abcjs's default line width (px); wider when a line's content needs more.
const DEFAULT_STAFFWIDTH = 740;

// Zoom levels. 100% shows the score at half the pane's width; the rest scale from there.
const ZOOM_KEY = 'legato:zoom-v2';
const ZOOM_STEPS = [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const PANE_FRACTION_AT_100 = 0.5;
/**
 * How wide a "fit the screen" page gets, in CSS pixels: centred, a comfortable
 * reading width; full, the whole window (up to where lines get hard to follow).
 */
type PageWidth = 'center' | 'full';

/** The settings drawer is split into tabs: playing, the voices, how the page looks, the source text. */
type SettingsTab = 'practice' | 'voices' | 'layout' | 'more';
const SETTINGS_TABS: { id: SettingsTab; label: string }[] = [
  { id: 'practice', label: tr("播放") },
  { id: 'voices', label: tr("聲部") },
  { id: 'layout', label: tr("版面") },
  { id: 'more', label: tr("原始文字") },
];
const SETTINGS_TAB_KEY = 'legato:settings-tab';
function initialSettingsTab(): SettingsTab {
  try {
    const v = localStorage.getItem(SETTINGS_TAB_KEY);
    return SETTINGS_TABS.some((t) => t.id === v) ? (v as SettingsTab) : 'practice';
  } catch {
    return 'practice';
  }
}
const PAGE_WIDTH_KEY = 'legato:page-width';
const PAGE_MAX_WIDTH: Record<PageWidth, number> = { center: 1100, full: 1800 };
function initialPageWidth(): PageWidth {
  try {
    return localStorage.getItem(PAGE_WIDTH_KEY) === 'full' ? 'full' : 'center';
  } catch {
    return 'center';
  }
}

function initialZoom(): number {
  try {
    const v = Number(localStorage.getItem(ZOOM_KEY));
    if (ZOOM_STEPS.includes(v)) return v;
  } catch {
    /* storage unavailable */
  }
  return 1;
}

function stepZoom(z: number, dir: 1 | -1): number {
  const i = ZOOM_STEPS.findIndex((s) => s >= z - 1e-9);
  const at = i < 0 ? ZOOM_STEPS.length - 1 : i;
  return ZOOM_STEPS[Math.min(ZOOM_STEPS.length - 1, Math.max(0, at + dir))];
}

/** Plain-language notes at the top of a score (`// …`), before the title. */
function headerNotes(src: string): string[] {
  const notes: string[] = [];
  for (const raw of src.split('\n')) {
    const line = raw.trim();
    if (!line) {
      if (notes.length) break;
      continue;
    }
    if (!line.startsWith('//')) break;
    const text = line.replace(/^\/\/\s*/, '').trim();
    if (text) notes.push(text);
  }
  return notes;
}

/** The text without one of the leading `//` reminder lines (matched by its text). */
function dropHeaderNote(src: string, keep: (text: string) => boolean): string {
  const lines = src.split('\n');
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i++;
  const out = lines.slice(0, i);
  for (; i < lines.length && lines[i].trim().startsWith('//'); i++) {
    if (keep(lines[i].trim().replace(/^\/\/\s*/, '').trim())) out.push(lines[i]);
  }
  return [...out, ...lines.slice(i)].join('\n');
}

/** A reminder that a measure has the wrong number of beats (it can be fixed in place). */
const isBeatNote = (text: string) => /第\s*\d+\s*小節是\s*[\d.]+\s*拍|has [\d.]+ beats/.test(text);

/** The text without the leading `//` lines that `headerNotes` reads. */
function dropHeaderNotes(src: string): string {
  const lines = src.split('\n');
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i++;
  const start = i;
  while (i < lines.length && lines[i].trim().startsWith('//')) i++;
  if (i === start) return src;
  while (i < lines.length && !lines[i].trim()) i++;
  return [...lines.slice(0, start), ...lines.slice(i)].join('\n');
}

function wholeNumber(raw: string): number | null {
  if (!raw.trim()) return null;
  const n = Number(raw);
  return Number.isInteger(n) ? n : null;
}

function patchJob(
  mode: 'replace' | 'insert',
  fromRaw: string,
  toRaw: string,
  where: 'start' | 'before' | 'end',
  beforeRaw: string,
  total: number,
): { ok: true; job: PatchJob } | { ok: false; reason: string } {
  if (mode === 'replace') {
    const from = wholeNumber(fromRaw);
    const to = wholeNumber(toRaw);
    if (from === null || to === null) return { ok: false, reason: tr("請填要取代第幾小節到第幾小節。") };
    if (total < 1) return { ok: false, reason: tr("這份譜還沒有小節，可以改成插入。") };
    if (from < 1 || to > total) return { ok: false, reason: tr("這份譜只有 {total} 小節。", { total: total }) };
    if (to < from) return { ok: false, reason: tr("開始的小節要在結束的小節前面。") };
    return { ok: true, job: { mode: 'replace', from, to } };
  }
  if (where === 'start') return { ok: true, job: { mode: 'insert', at: 1, where } };
  if (where === 'end') return { ok: true, job: { mode: 'insert', at: total + 1, where } };
  const at = wholeNumber(beforeRaw);
  if (at === null) return { ok: false, reason: tr("請填要插在第幾小節之前。") };
  if (at < 1 || at > total + 1) return { ok: false, reason: tr("請填 1 到 {p0}。{p1} 就是最後面。", { p0: total + 1, p1: total + 1 }) };
  return { ok: true, job: { mode: 'insert', at, where } };
}

type PatchJob =
  | { mode: 'replace'; from: number; to: number }
  | { mode: 'insert'; at: number; where: 'start' | 'before' | 'end' };

type VoiceMapPrompt = {
  text: string;
  job: PatchJob;
  reason: string;
  base: { name: string; clef: string }[];
  incoming: { name: string; clef: string }[];
  mapping: number[];
};

const CLEF_LABEL: Record<string, string> = {
  treble: tr("高音譜號"),
  bass: tr("低音譜號"),
  alto: tr("中音譜號"),
  tenor: tr("次中音譜號"),
  'treble-8': tr("高音譜號（低八度）"),
  'bass-8': tr("低音譜號（低八度）"),
  perc: tr("打擊"),
};

function clefLabel(clef: string): string {
  return CLEF_LABEL[clef] ?? clef;
}

function patchWhere(job: PatchJob): string {
  if (job.mode === 'replace') {
    return tr("取代{p0}", { p0: job.from === job.to ? tr("第 {from} 小節", { from: job.from }) : tr("第 {from}–{to} 小節", { from: job.from, to: job.to }) });
  }
  if (job.where === 'start') return tr("插在最前面");
  if (job.where === 'end') return tr("插在最後面");
  return tr("插在第 {at} 小節之前", { at: job.at });
}

export default function App() {
  const [lib, setLib] = useState<Library>(initialLibrary);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  // A library score other than the open one, when exporting from the library.
  const [exportOther, setExportOther] = useState<{ id: string; src: string } | null>(null);
  const [concert, setConcert] = useState(false);
  const [barNumbers, setBarNumbers] = useState<BarNumbers>(initialBars);
  const [layout, setLayout] = useState<Layout>(initialLayout);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>(initialSettingsTab);
  const pickSettingsTab = (t: SettingsTab) => {
    setSettingsTab(t);
    try {
      localStorage.setItem(SETTINGS_TAB_KEY, t);
    } catch {
      /* storage unavailable */
    }
  };
  const [pageWidth, setPageWidthState] = useState<PageWidth>(initialPageWidth);
  const setPageWidth = (w: PageWidth) => {
    setPageWidthState(w);
    try {
      localStorage.setItem(PAGE_WIDTH_KEY, w);
    } catch {
      /* storage unavailable */
    }
  };
  // With the "fit the screen" layout: how wide to draw a line (SVG units at 100%).
  const [fitWidth, setFitWidth] = useState(DEFAULT_STAFFWIDTH);
  const [theme, setTheme] = useState<ThemeChoice>(loadTheme);
  // Re-render when the system theme flips while following it.
  const [, setSystemDark] = useState(systemPrefersDark);
  // Practice tempo in quarter notes per minute; null follows the score's tempo.
  const [bpmOverride, setBpmOverride] = useState<number | null>(null);
  const [bpmDraft, setBpmDraft] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  // Clicks with the score. Remembered. Solo practice uses the same switch.
  const [clickOn, setClickOn] = useState(() => localStorage.getItem('legato:metronome') === '1');
  // Clicking a note sounds it. On unless it was turned off. Editing and reading share this.
  const [hearClick, setHearClick] = useState(() => localStorage.getItem('legato:hearClick') !== '0');
  // Plays every note at one loudness, ignoring pp/ff/fp. Remembered.
  const [evenDynamics, setEvenDynamicsState] = useState(() => localStorage.getItem('legato:evenDynamics') === '1');
  // Set when the switch is flipped, so a change mid-playback restarts from the same spot.
  const dynamicsSwitched = useRef(false);
  const setEvenDynamics = (next: boolean) => {
    dynamicsSwitched.current = true;
    setEvenDynamicsState(next);
    try {
      localStorage.setItem('legato:evenDynamics', next ? '1' : '0');
    } catch {
      /* storage unavailable */
    }
  };
  const setHear = (next: boolean) => {
    setHearClick(next);
    try {
      localStorage.setItem('legato:hearClick', next ? '1' : '0');
    } catch {
      /* storage unavailable */
    }
  };
  const [metroSolo, setMetroSolo] = useState(false);
  const [metroOpen, setMetroOpen] = useState(false);
  const [metroBpm, setMetroBpm] = useState(() => storedNum('legato:metroBpm', 100, 30, 300));
  const [metroBeats, setMetroBeats] = useState(() => storedNum('legato:metroBeats', 4, 1, 12));
  const [place, setPlace] = useState<{ measure: number; beat: number } | null>(null);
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
  // Position (whole notes) where playback was paused, or null when stopped.
  const [pausedAt, setPausedAt] = useState<number | null>(null);
  // Practice range in measure numbers (inclusive), and whether to loop it.
  // Practice selection in measure numbers (inclusive), like a text selection.
  const [range, setRange] = useState<{ from: number; to: number } | null>(null);
  // Notes inside a Shift-drag box, so they can move up or down an octave together.
  const [picked, setPicked] = useState<E.Sel[]>([]);
  // Playback start point (the "caret"), set by clicking a note.
  const [caret, setCaret] = useState<{ whole: number; measure: number; startChar: number } | null>(null);
  // Touch screens have no Shift key: the next tap extends the selection instead.
  const [extendNext, setExtendNext] = useState(false);
  const [zoom, setZoom] = useState(initialZoom);
  const [loopRange, setLoopRange] = useState(false);
  const [loading, setLoading] = useState(false);
  const [practice, setPractice] = useState<Practice[]>([]);
  const [tune, setTune] = useState<TuneObject | null>(null);
  const [toast, setToast] = useState('');
  // A button on the toast; shown only with the message it was set for.
  const [toastAction, setToastAction] = useState<{ for: string; label: string; run: () => void } | null>(null);
  const [notesOpen, setNotesOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const closeInfo = useCallback(() => setInfoOpen(false), []);
  // While playing: keep scrolling the score to the notes being played.
  // Playback follows the lit notes unless the listener turns it off.
  const [follow, setFollow] = useState(true);
  const followRef = useRef(false);
  followRef.current = follow;
  const [importing, setImporting] = useState<string | null>(null);
  const [importProgress, setImportProgress] = useState('');
  const importAbortRef = useRef<AbortController | null>(null);
  // An image waiting for the person to pick how it is recognized.
  const [routeFile, setRouteFile] = useState<File | null>(null);
  // A correction batch that still needs a recognition route for its photos.
  const [routePatch, setRoutePatch] = useState<File[] | null>(null);
  // Editing on the staff: on/off, the selected note, and the length new notes get.
  const [editing, setEditing] = useState(false);
  // Phones: 100% fills the screen width (half of a phone is too small to tap notes).
  const [narrow, setNarrow] = useState(() => window.matchMedia?.('(max-width: 700px)').matches ?? false);
  useEffect(() => {
    const mq = window.matchMedia?.('(max-width: 700px)');
    if (!mq) return;
    const on = () => setNarrow(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  const [sel, setSel] = useState<E.Sel | null>(null);
  // A note added with "+" that has no pitch yet (a rest drawn dashed until a digit fills it).
  const [pending, setPending] = useState<E.Sel | null>(null);
  // Voice waiting for a second click to confirm deletion (settings drawer).
  const [confirmVoice, setConfirmVoice] = useState<number | null>(null);
  // Menu opened by clicking a voice name on the score.
  const [externalOpen, setExternalOpen] = useState(false);
  const [voiceMenu, setVoiceMenu] = useState<{ voice: number; left: number; top: number } | null>(null);
  const [inputDur, setInputDur] = useState(1 / 4);
  const undoRef = useRef<{ src: string; sel: E.Sel | null }[]>([]);
  const redoRef = useRef<{ src: string; sel: E.Sel | null }[]>([]);
  const [hist, setHist] = useState(0);
  const noteHist = () => setHist((n) => n + 1);

  const scoreRef = useRef<HTMLDivElement>(null);
  const scoreWrapRef = useRef<HTMLDivElement>(null);
  // The selected note's drawn parts, for the box that floats over it while editing.
  const [selEls, setSelElsState] = useState<Element[]>([]);
  // The marking effect runs on every render: only store a list that changed, or it would never settle.
  const setSelEls = useCallback((next: Element[]) => {
    setSelElsState((prev) => (prev.length === next.length && prev.every((x, i) => x === next[i]) ? prev : next));
  }, []);
  // The tune that is on screen right now. Effects that run in the same commit as a
  // re-render must use this, not the `tune` state (which still holds the old one).
  const tuneRef = useRef<TuneObject | null>(null);
  // Last selection the view scrolled for: only a move to another note scrolls.
  const scrolledFor = useRef('');
  const playerRef = useRef<Player | null>(null);
  const timingRef = useRef<InstanceType<typeof abcjs.TimingCallbacks> | null>(null);
  const metroRef = useRef<Metronome | null>(null);
  const clickOnRef = useRef(clickOn);
  clickOnRef.current = clickOn;
  const partVoicesRef = useRef<number[] | null>(null);
  const partStoreRef = useRef(partStore);
  partStoreRef.current = partStore;
  const metro = () => (metroRef.current ??= new Metronome());
  // Notes lit up during playback, per voice: a held note stays lit until that
  // voice moves on, however much the other voices move meanwhile.
  const highlighted = useRef(new Map<number, Element[]>());
  // Whether abcjs reported the current click as a click on a note (reset on
  // every press; a click that isn't clears the selection).
  const noteClicked = useRef(false);
  // A finger tap is delivered twice (touch, then a synthetic mouseup). The second
  // one would see the range as already chosen and clear it.
  const touchAt = useRef(0);
  // Where the pointer went down, and whether it actually moved. abcjs measures a
  // drag in its own coordinates, which are wrong for a click on the lyric, so a
  // stationary click otherwise changes the pitch.
  const pressRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const marqueeRef = useRef(false);
  const clickRef = useRef<
    (c: { whole: number; measure: number; startChar: number; shift: boolean; dragStep: number }) => void
  >(() => {});
  // What the hover-to-add-a-chord-note handler needs from the latest render.
  const chordRef = useRef<{ pitches: E.Pitch[]; name: (d: number) => string; add: (d: number) => void }>({
    pitches: [],
    name: () => '',
    add: () => {},
  });

  const src = currentScore(lib).src;
  const srcRef = useRef(src);
  srcRef.current = src;
  const patchRef = useRef<PatchJob | null>(null);
  const patchInputRef = useRef<HTMLInputElement>(null);
  // Digit keys: fixed notes (1 = C … 7 = B) or degrees of the key (簡譜 movable do).
  const [solfege, setSolfege] = useState<'fixed' | 'movable'>(() => storedChoice('legato:solfege', ['fixed', 'movable'], 'fixed'));
  useEffect(() => {
    try {
      localStorage.setItem('legato:solfege', solfege);
    } catch {
      /* private window: keep it for this visit */
    }
  }, [solfege]);
  const [patchMode, setPatchMode] = useState<'replace' | 'insert'>(() => storedChoice('legato:patchMode', ['replace', 'insert'], 'replace'));
  const [patchFrom, setPatchFrom] = useState('');
  const [patchTo, setPatchTo] = useState('');
  const [insertWhere, setInsertWhere] = useState<'start' | 'before' | 'end'>(() =>
    storedChoice('legato:insertWhere', ['start', 'before', 'end'], 'start'),
  );
  const [insertBefore, setInsertBefore] = useState('');
  useEffect(() => localStorage.setItem('legato:patchMode', patchMode), [patchMode]);
  useEffect(() => localStorage.setItem('legato:insertWhere', insertWhere), [insertWhere]);
  const [patchHot, setPatchHot] = useState(false);
  const [patchFiles, setPatchFiles] = useState<File[]>([]);
  const [modules, setModules] = useState<ScoreModule[]>(loadModules);
  const [modulesOpen, setModulesOpen] = useState(false);
  const modulesOpenRef = useRef(false);
  modulesOpenRef.current = modulesOpen;
  const [moduleDraft, setModuleDraft] = useState<{ id: string; name: string } | null>(null);
  const skipModuleName = useRef(false);
  const [voiceMap, setVoiceMap] = useState<VoiceMapPrompt | null>(null);
  // Scores imported before modules existed still live in the library. Keep them once.
  useEffect(() => {
    if (localStorage.getItem('legato:modules') !== null) return;
    let next: ScoreModule[] = [];
    for (const project of lib.projects) {
      for (const score of project.scores) next = rememberModule(next, score.src);
    }
    saveModules(next);
    setModules(next);
  }, [lib.projects]);
  const setSrc = useCallback(
    (next: string | ((s: string) => string)) =>
      setLib((l) =>
        actions.updateCurrentSrc(l, typeof next === 'function' ? next(currentScore(l).src) : next),
      ),
    [],
  );

  const parsed = useMemo(() => parseLegato(src, { concert, barNumbers }), [src, concert, barNumbers]);
  const notes = useMemo(() => headerNotes(src), [src]);
  const title = scoreTitle(src);
  useEffect(() => {
    document.title = title ? `${title} – Legato` : 'Legato';
  }, [title]);
  const { score } = parsed;
  const env: E.Env = useMemo(() => ({ src, parsed, ctx: E.contextOf(parsed) }), [src, parsed]);
  const bpm = bpmOverride ?? score.tempo;
  const origKey = useMemo(() => parseKey(score.key), [score.key]);
  const currentKeyName = origKey ? keyName(origKey.pc + score.transpose, origKey.minor) : score.key;

  // Persist the library; drop a shared-link hash once it has been imported.
  const fromOtherTab = useRef(false);
  useEffect(() => {
    // Don't echo another tab's change back; with different open scores the tabs would ping-pong.
    if (fromOtherTab.current) fromOtherTab.current = false;
    else saveLibrary(lib);
  }, [lib]);
  useEffect(() => applyTheme(theme), [theme]);
  useEffect(() => {
    try {
      localStorage.setItem(ZOOM_KEY, String(zoom));
    } catch {
      /* storage unavailable */
    }
  }, [zoom]);
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const onChange = () => setSystemDark(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(BARS_KEY, barNumbers);
    } catch {
      /* storage unavailable */
    }
  }, [barNumbers]);
  useEffect(() => {
    try {
      localStorage.setItem(LAYOUT_KEY, String(layout));
    } catch {
      /* storage unavailable */
    }
  }, [layout]);
  // Another tab changed the library: take its data, keep this tab's open score.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== 'legato:library' || !e.newValue) return;
      fromOtherTab.current = true;
      setLib((mine) => {
        const theirs = loadLibrary();
        return ensureCurrent({ ...theirs, current: mine.current });
      });
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);
  // A shared score that matches one already in the library by title: ask what to do.
  const [shareChoice, setShareChoice] = useState<{
    src: string;
    match: { projectId: string; scoreId: string; title: string };
  } | null>(null);
  const libRef = useRef(lib);
  libRef.current = lib;
  /** A score from a share link: add it, open the copy already here, or ask. */
  const receiveShared = (shared: string) => {
    const match = findShared(libRef.current, shared);
    if (!match) {
      setLib((l) => actions.addScore(l, l.current.projectId, shared));
      setToast(tr("已把分享的譜加到你的譜庫"));
    } else if (match.same) {
      setLib((l) => actions.open(l, match.projectId, match.scoreId));
      setToast(tr("這份譜已經在你的譜庫裡了，直接幫你打開"));
    } else setShareChoice({ src: shared, match });
  };
  const receiveSharedRef = useRef(receiveShared);
  receiveSharedRef.current = receiveShared;

  useEffect(() => {
    const clearHash = () =>
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    // Opening a shared link, or pasting one into an already-open tab (which only changes the hash).
    const onHash = () => {
      if (!hasSharedScore()) return;
      const reading = scoreFromLocation();
      clearHash();
      void reading.then((shared) => {
        if (shared) receiveSharedRef.current(shared);
        else setToast(tr("這個分享連結打不開，可能被截斷了。請對方改傳檔案。"));
      });
    };
    onHash();
    // A short link (/s/<id>): fetch the stored score, then go back to the plain address.
    const id = sharedScoreId();
    if (id) {
      window.history.replaceState(null, '', '/' + window.location.search);
      scoreFromShortLink(id)
        .then((shared) => receiveSharedRef.current(shared))
        .catch((e: Error) => setToast(tr(e.message)));
    }
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Keep one practice row per voice.
  useEffect(() => {
    setPractice((prev) => score.voices.map((_, i) => prev[i] ?? DEFAULT_PRACTICE));
  }, [score.voices.length]);

  const mix: VoiceMix[] = useMemo(
    () => score.voices.map((v, i) => ({ instrument: v.instrument, ...(practice[i] ?? DEFAULT_PRACTICE) })),
    [score.voices, practice],
  );

  const scoreParts = partStore[lib.current.scoreId] ?? EMPTY_PARTS;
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
  partVoicesRef.current = partVoices;
  const sheet = useMemo(() => {
    if (partVoices && partVoices.length === 0) return { abc: '', lineMap: parsed.lineMap, offsets: [] as number[], empty: true };
    if (partVoices == null) return { abc: parsed.abc, lineMap: parsed.lineMap, offsets: parsed.writtenOffsets, empty: false };
    const view = toAbc(score, { concert, barNumbers, voices: partVoices });
    return {
      abc: view.abc,
      lineMap: view.lineMap,
      offsets: partVoices.map((i) => view.writtenOffsets[i] ?? 0),
      empty: false,
    };
  }, [partVoices, parsed.abc, parsed.lineMap, parsed.writtenOffsets, score, concert, barNumbers]);
  const heardMix = useMemo(
    () =>
      partVoices
        ? partVoices.map((i) => mix[i] ?? { instrument: score.voices[i]?.instrument ?? 'piano', ...DEFAULT_PRACTICE })
        : mix,
    [partVoices, mix, score.voices],
  );

  // Render the score.
  useEffect(() => {
    const root = scoreRef.current;
    if (!root) return;
    if (sheet.empty) {
      root.replaceChildren();
      tuneRef.current = null;
      setTune(null);
      return;
    }
    // "Fit the screen": abcjs picks the line breaks for a line as wide as the pane
    // (zoom changes that width). Otherwise the layout is fixed and zoom just scales
    // the whole picture (see the .score width below).
    const lines =
      layout === 'auto'
        ? { wrap: { minSpacing: 1.8, maxSpacing: 2.7, minSpacingLimit: 1.6, preferredMeasuresPerLine: 0 } }
        : typeof layout === 'number'
          ? // One list of break points per section of the tune.
            { lineBreaks: [breaksEvery(layout)] as unknown as number[] }
          : {};
    const reflowed =
      layout === 'source' ? {} : {
            afterParsing: (tune: TuneObject) => {
              fixWrappedFields(tune, sheet.abc);
              return tune;
            },
          };
    const render = (staffwidth: number) => abcjs.renderAbc(root, sheet.abc, {
      ...lines,
      ...reflowed,
      staffwidth,
      responsive: 'resize',
      add_classes: true,
      visualTranspose: score.transpose,
      paddingtop: 8,
      paddingbottom: 8,
      // abcjs's own click highlight is replaced by our caret and selection.
      selectionColor: 'currentColor',
      // While editing, notes can be dragged up and down; abcjs reports how far on release.
      dragging: editing,
      // abcjs passes the mouse event as a 6th argument its typings leave out.
      clickListener: ((el: unknown, _tune: number, classes: string, _analysis: unknown, drag: unknown, ev?: MouseEvent) => {
        if (ev?.type === 'mouseup' && performance.now() - touchAt.current < 800) {
          noteClicked.current = true;
          return;
        }
        if (marqueeRef.current) {
          root.querySelectorAll('[selectable][transform]').forEach((x) => x.removeAttribute('transform'));
          root.querySelector('svg')?.classList.remove('abcjs-dragging-in-progress');
          noteClicked.current = true;
          return;
        }
        const abc = el as unknown as { currentTrackWholeNotes?: number | number[]; startChar?: number };
        // Only a mouse drag that really moved the pointer changes the pitch.
        // On touch screens the same gesture scrolls the page. A click on the
        // words reports a bogus distance, so it must not count as a drag either.
        let step = (drag as { step?: number } | undefined)?.step ?? 0;
        // Command (Mac) or Ctrl (Windows) belongs to the note box, not a pitch drag.
        if (ev instanceof MouseEvent && (ev.metaKey || ev.ctrlKey)) {
          if (step) root.querySelectorAll('[selectable][transform]').forEach((x) => x.removeAttribute('transform'));
          step = 0;
        }
        const dragged = step !== 0 && ev instanceof MouseEvent && ev.type === 'mouseup' && pressRef.current?.moved;
        if (!dragged) {
          if (step) root.querySelectorAll('[selectable][transform]').forEach((x) => x.removeAttribute('transform'));
          step = 0;
        }
        root.querySelector('svg')?.classList.remove('abcjs-dragging-in-progress');
        // A click on the words: overlapping syllables would otherwise select whichever
        // character was painted last. A drag still belongs to the note that was grabbed.
        let chosen = abc;
        let noteClasses = classes;
        const svg = root.querySelector('svg');
        const lyric = step || !(ev instanceof MouseEvent) || !svg ? null : closestLyric(svg, ev.clientX, ev.clientY);
        const lyricNote = lyric?.closest('.abcjs-note');
        if (lyricNote) {
          const index = Number(lyricNote.getAttribute('data-index'));
          const list = (tuneRef.current as unknown as { getSelectableArray?: () => { svgEl: Element; absEl?: { abcelem?: typeof abc } }[] } | null)?.getSelectableArray?.();
          const found = list?.[index];
          if (found?.svgEl === lyricNote && found.absEl?.abcelem) {
            chosen = found.absEl.abcelem;
            noteClasses = lyricNote.getAttribute('class') ?? classes;
          }
        }
        // With repeats a note has several positions; use the first one.
        const whole = Array.isArray(chosen.currentTrackWholeNotes) ? chosen.currentTrackWholeNotes[0] : chosen.currentTrackWholeNotes;
        const mm = noteClasses.match(/abcjs-mm(\d+)/);
        if (typeof whole !== 'number' || !mm) return;
        const shift = !!ev?.shiftKey;
        noteClicked.current = true;
        clickRef.current({ whole, measure: Number(mm[1]) + 1, startChar: chosen.startChar ?? -1, shift, dragStep: step });
      }) as unknown as ClickListener,
    });
    let width = layout === 'auto' ? fitWidth : DEFAULT_STAFFWIDTH;
    let [t] = render(width);
    // abcjs doesn't squeeze a line that holds more than fits (e.g. 7 dense measures
    // on one line): the overflow is drawn past the right edge and clipped. Widen the
    // page by however much the content needs and draw again (re-layout can shift
    // things a little, so check again, a few times at most); the zoom then scales
    // the whole page to the pane. There is no upper limit: any score fits.
    for (let tries = 0; tries < 2; tries++) {
      const svg = root.querySelector('svg');
      const view = svg?.viewBox?.baseVal;
      if (!svg || !view?.width) break;
      const box = svg.getBBox();
      const right = box.x + box.width;
      if (right <= view.width + 1) break;
      width = Math.ceil(width * ((right + 24) / view.width));
      [t] = render(width);
    }
    // abcjs spreads notes to fill the line, so something (a last lyric syllable, a
    // closing bar line) can still stick out a little. Grow the drawing's visible area
    // to cover everything, and keep abcjs's aspect-ratio box in step with it.
    const svg = root.querySelector('svg');
    const view = svg?.viewBox?.baseVal;
    if (svg && view?.width) {
      const box = svg.getBBox();
      const x = Math.min(view.x, box.x - 4);
      const y = Math.min(view.y, box.y - 4);
      const w = Math.max(view.x + view.width, box.x + box.width + 6) - x;
      const h = Math.max(view.y + view.height, box.y + box.height + 6) - y;
      if (x < view.x || y < view.y || w > view.width + 0.5 || h > view.height + 0.5) {
        svg.setAttribute('viewBox', `${x} ${y} ${w} ${h}`);
        const host = svg.parentElement;
        if (host?.classList.contains('abcjs-container')) host.style.paddingBottom = `${(h / w) * 100}%`;
      }
    }
    // Dragging makes abcjs focus notes and move them with the arrow keys itself;
    // the arrow keys already have their own meaning here.
    root.querySelectorAll('[selectable][tabindex]').forEach((x) => x.removeAttribute('tabindex'));
    // setUpAudio annotates each note with its position, which makes click-to-play work.
    t.setUpAudio({});
    const drawn = root.querySelector('svg');
    if (drawn) centerLyrics(drawn);
    tuneRef.current = t;
    setTune(t);
  }, [sheet.abc, sheet.empty, score.transpose, editing, layout, fitWidth]);

  // "Fit the screen": follow the pane's width (and the zoom) to know how wide a line is.
  useEffect(() => {
    const box = scoreRef.current?.parentElement;
    if (layout !== 'auto' || !box) return;
    const measure = () => {
      // abcjs adds 15 units of padding on each side; steps of 16 avoid redrawing for tiny changes.
      const w = Math.max(300, Math.round((box.clientWidth / zoom - 30) / 16) * 16);
      setFitWidth(w);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    return () => ro.disconnect();
  }, [layout, zoom]);

  const player = () => (playerRef.current ??= new Player());

  const clearHighlight = () => {
    highlighted.current.forEach((els) => els.forEach((e) => e.classList.remove('playing', 'playing-rest')));
    highlighted.current.clear();
  };

  // Bring the lit notes into view. `onlyIfNeeded`: leave the view alone while they
  // are comfortably visible (used while following, so the page doesn't jitter).
  const scrollToPlaying = useCallback(
    (onlyIfNeeded: boolean) =>
      scrollToEls([...highlighted.current.values()].flat().filter((e) => e.isConnected), onlyIfNeeded),
    [],
  );
  /** Bring these score elements into view (the pane, or the page on phones). */
  const scrollToEls = (els: Element[], onlyIfNeeded: boolean) => {
    const pane = scoreRef.current?.closest<HTMLElement>('.score-pane');
    if (!els.length || !pane) return false;
    const rs = els.map((e) => e.getBoundingClientRect());
    const top = Math.min(...rs.map((r) => r.top));
    const bottom = Math.max(...rs.map((r) => r.bottom));
    const left = Math.min(...rs.map((r) => r.left));
    const right = Math.max(...rs.map((r) => r.right));
    // On phones the page scrolls instead of the score pane.
    const inPane = pane.scrollHeight > pane.clientHeight + 1;
    const pr = pane.getBoundingClientRect();
    const bar = pane.querySelector('.score-bar')?.getBoundingClientRect().height ?? 0;
    const viewTop = (inPane ? pr.top : Math.max(pr.top, 0)) + bar;
    const viewBottom = inPane ? pr.bottom : window.innerHeight;
    const h = viewBottom - viewTop;
    const fitsV = top >= viewTop && bottom <= viewTop + h * 0.85;
    const fitsH = left >= pr.left && right <= pr.right;
    const dy = onlyIfNeeded && fitsV ? 0 : (top + bottom) / 2 - (viewTop + h * 0.4);
    const dx = onlyIfNeeded && fitsH ? 0 : fitsH ? 0 : (left + right) / 2 - (pr.left + pr.right) / 2;
    if (inPane) {
      if (dx || dy) pane.scrollBy({ top: dy, left: dx, behavior: 'smooth' });
    } else {
      if (dy) window.scrollBy({ top: dy, behavior: 'smooth' });
      if (dx) pane.scrollBy({ left: dx, behavior: 'smooth' });
    }
    return true;
  };

  // Stop the sound and the highlighting; keeps the paused position.
  // `keepLit` leaves the current notes lit, to show where playback paused.
  const halt = useCallback((keepLit = false) => {
    playerRef.current?.stop();
    timingRef.current?.stop();
    metroRef.current?.stop();
    setMetroSolo(false);
    if (!keepLit) clearHighlight();
    setPlaying(false);
    setLoading(false);
  }, []);

  // Full stop: the next play starts from the beginning (or the range start).
  const stop = useCallback(() => {
    halt();
    setPausedAt(null);
  }, [halt]);

  const starts = useMemo(() => (tune ? measureStarts(tune) : [0]), [tune]);
  const totalMeasures = measureCount(starts);
  const activeRange =
    range && totalMeasures > 0
      ? {
          from: Math.min(Math.max(1, range.from), totalMeasures),
          to: Math.min(Math.max(range.from, range.to), totalMeasures),
        }
      : null;
  const rangeWhole = activeRange
    ? { from: starts[activeRange.from - 1], to: starts[activeRange.to] }
    : null;
  // Blue selection band over measures; the clicked start note turns blue
  // (in edit mode the edit selection colors it instead).
  useEffect(() => {
    const root = scoreRef.current;
    if (!root || !tune) return;
    drawOverlay(root, activeRange, null);
    root.querySelectorAll('.legato-caret-note').forEach((el) => el.classList.remove('legato-caret-note'));
    if (!caret || editing) return;
    const el = tune.getElementFromChar(caret.startChar) as unknown as { abselem?: { elemset?: SVGElement[] } } | null;
    el?.abselem?.elemset?.forEach((x) => x.classList.add('legato-caret-note'));
  }, [tune, activeRange?.from, activeRange?.to, caret, editing]);

  // Voice names on the score open the voice menu.
  useEffect(() => {
    const root = scoreRef.current;
    if (!root) return;
    const onClick = (e: MouseEvent) => {
      const el = (e.target as Element | null)?.closest('.abcjs-voice-name');
      const v = el?.getAttribute('class')?.match(/(?:^|\s)abcjs-v(\d+)/);
      if (!el || !v) return;
      const listed = partVoicesRef.current;
      const voice = listed ? listed[Number(v[1])] : Number(v[1]);
      if (voice === undefined) return;
      e.stopPropagation();
      const r = el.getBoundingClientRect();
      setVoiceMenu({ voice, left: r.left, top: r.bottom + 6 });
    };
    root.addEventListener('click', onClick, true);
    return () => root.removeEventListener('click', onClick, true);
  }, []);

  // Fade the voices that are not being heard (others while "只聽這部", or muted ones),
  // so the eye follows the ear.
  const silentKey = mix
    .map((m, i) => ((mix.some((x) => x.solo) && !m.solo) || m.muted ? i : -1))
    .filter((i) => i >= 0)
    .join(',');
  useEffect(() => {
    const svg = scoreRef.current?.querySelector('svg');
    if (!svg) return;
    const silent = new Set(silentKey ? silentKey.split(',').map(Number) : []);
    const listed = partVoicesRef.current;
    for (const el of svg.querySelectorAll('[class*="abcjs-v"]')) {
      const v = el.getAttribute('class')?.match(/(?:^|\s)abcjs-v(\d+)/);
      if (!v) continue;
      const voice = listed ? listed[Number(v[1])] : Number(v[1]);
      const dim = voice !== undefined && silent.has(voice);
      // Bar numbers sit inside the top staff's bar lines: fade the line, keep the number readable.
      if (el.classList.contains('abcjs-bar') && el.querySelector('.abcjs-bar-number')) {
        el.classList.remove('legato-dim');
        for (const part of el.children) {
          if (!part.classList.contains('abcjs-bar-number')) part.classList.toggle('legato-dim', dim);
        }
        continue;
      }
      if (el.classList.contains('abcjs-bar-number')) continue;
      el.classList.toggle('legato-dim', dim);
    }
  }, [tune, silentKey, partVoices]);

  // onEnd runs later; read the latest range and loop setting through a ref.
  const loopRef = useRef({ rangeWhole, loop: loopRange });
  loopRef.current = { rangeWhole, loop: loopRange };
  const caretRef = useRef<number | null>(null);
  caretRef.current = caret?.whole ?? null;

  // Switching scores: stop and reset practice settings.
  const scoreId = lib.current.scoreId;
  useEffect(() => {
    stop();
    setBpmOverride(null);
    setPractice([]);
    setRange(null);
    setCaret(null);
    setSel(null);
    setVoiceMenu(null);
    undoRef.current = [];
    redoRef.current = [];
    setHist((n) => n + 1);
    const view = loadPartView(scoreId);
    const known = view && 'id' in view && (partStoreRef.current[scoreId] ?? []).some((p) => p.id === view.id);
    if (known && view && 'id' in view) {
      setPartId(view.id);
      setCustomVoices(null);
    } else if (view && 'voices' in view) {
      setPartId(null);
      setCustomVoices(view.voices);
    } else {
      setPartId(null);
      setCustomVoices(null);
    }
  }, [scoreId, stop]);

  // A different part is a different page: stop, and drop a caret that pointed into the old drawing.
  const partSig = partVoices == null ? '*' : partVoices.join(',');
  const partSeen = useRef(false);
  useEffect(() => {
    if (!partSeen.current) {
      partSeen.current = true;
      return;
    }
    halt();
    setPausedAt(null);
    setCaret(null);
    setSel(null);
  }, [partSig, halt]);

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

  const play = useCallback(
    async (fromWhole?: number) => {
      if (!tune) return;
      // A fresh start (the play button, not a resume or a loop) follows again.
      const fresh = fromWhole === undefined;
      const r = loopRef.current.rangeWhole;
      const from = fromWhole ?? r?.from ?? caretRef.current ?? 0;
      // Inside (or before) the practice range: stop at its end.
      const to = r && from < r.to - 1e-9 ? r.to : undefined;
      halt();
      setPausedAt(null);
      setLoading(true);
      const qpm = bpm;
      let started: boolean;
      try {
        started = await player().play({
          tune,
          mix: heardMix,
          tempo: qpm,
          transpose: score.transpose,
          writtenOffsets: sheet.offsets,
          fromWhole: from,
          toWhole: to,
          evenDynamics,
          onEnd: () => {
            const { rangeWhole: cur, loop } = loopRef.current;
            if (loop && cur && to !== undefined) {
              void playRef.current(cur.from);
              return;
            }
            timingRef.current?.stop();
            clearHighlight();
            setPlaying(false);
          },
        });
      } catch (err) {
        setLoading(false);
        setToast(tr("載入音色失敗：{message}", { message: (err as Error).message }));
        return;
      }
      // Stopped, or another play started, while the instruments loaded.
      if (!started) return;
      setLoading(false);
      setPlaying(true);
      if (fresh) setFollow(true);
      if (clickOnRef.current) {
        const timeline = player().timeline();
        if (timeline) {
          const end = to ?? starts[starts.length - 1] ?? from;
          metro().follow(
            timeline.ctx,
            beatsInScore(starts, score.meter, from, end),
            (w) => timeline.startedAt + (w - timeline.offsetWhole) * timeline.secPerWhole,
          );
        }
      }

      // abcjs counts this tempo in the meter's beat (a half note in 2/2, a dotted
      // quarter in 6/8), while the audio counts quarter notes.
      const beatBpm = qpm / (4 * tune.getBeatLength());
      const timing = new abcjs.TimingCallbacks(tune, {
        qpm: beatBpm,
        eventCallback: (ev) => {
          if (!ev?.elements) {
            clearHighlight();
            return undefined;
          }
          // Don't run the highlight past the end of the selection while the audio wraps around.
          if (to !== undefined && ev.milliseconds >= ((to * 240) / qpm) * 1000 - 5) {
            clearHighlight();
            return undefined;
          }
          // Each group is one note (or rest) starting now: it replaces what was lit
          // in its own voice only. Rests light up too, so a resting part can
          // still see where it is (and count its way to its entry).
          for (const group of ev.elements) {
            const first = group[0];
            if (!first) continue;
            const v = Number(first.getAttribute('class')?.match(/(?:^|\s)abcjs-v(\d+)/)?.[1] ?? -1);
            highlighted.current.get(v)?.forEach((e) => e.classList.remove('playing', 'playing-rest'));
            const cls = first.classList.contains('abcjs-rest') ? 'playing-rest' : 'playing';
            group.forEach((el) => el.classList.add(cls));
            highlighted.current.set(v, [...group]);
          }
          if (followRef.current) scrollToPlaying(true);
          return undefined;
        },
      });
      // The constructor rounds qpm down to a whole number (66.7 → 66 in 6/8), which drifts.
      if (!Number.isInteger(beatBpm)) {
        (timing as unknown as { qpm: number }).qpm = beatBpm;
        timing.replaceTarget(tune);
      }
      timingRef.current = timing;
      const fromSeconds = (from * 240) / qpm;
      window.setTimeout(() => timing.start(fromSeconds, 'seconds'), player().leadIn() * 1000);
    },
    [tune, heardMix, bpm, score.meter, score.transpose, sheet.offsets, starts, halt, scrollToPlaying, evenDynamics],
  );

  // Scrolling the score by hand stops following. Looking around before play
  // does not, so the next playback still starts by following.
  useEffect(() => {
    if (!follow || !playing) return;
    const off = () => setFollow(false);
    window.addEventListener('wheel', off, { passive: true });
    window.addEventListener('touchmove', off, { passive: true });
    return () => {
      window.removeEventListener('wheel', off);
      window.removeEventListener('touchmove', off);
    };
  }, [follow, playing]);
  const playRef = useRef(play);
  playRef.current = play;

  // Switching dynamics while playing: carry on from the same spot with the new loudness.
  useEffect(() => {
    if (!dynamicsSwitched.current) return;
    dynamicsSwitched.current = false;
    if (playing) void playRef.current(playerRef.current?.position() ?? 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [evenDynamics]);

  const pause = () => {
    const pos = playerRef.current?.position() ?? 0;
    halt(true);
    setPausedAt(pos);
  };

  // Click: put the caret on the note. Shift+click (or the touch "extend" button):
  // select whole measures from the caret's measure to the clicked one.
  clickRef.current = ({ whole, measure, startChar, shift, dragStep }) => {
    if (marqueeRef.current) return;
    setPicked([]);
    if (!shift && !extendNext) {
      const hit = E.abcToSrc(sheet.lineMap, startChar);
      if (hit && editing) {
        // Dragged down by `dragStep` lines and spaces (drum parts don't move this way).
        if (dragStep && !isDrums(score.voices[hit.voice]?.instrument)) {
          const moved = E.moveSteps(env, hit, -dragStep);
          if (moved) {
            apply(moved, hearClick ? hit : false);
            return;
          }
        }
        setSel(hit);
      }
      // Reading and editing both sound the note, unless that was turned off.
      // While the score is already playing, the click just moves the start point.
      if (hit && hearClick) preview(hit);
    }
    if ((shift || extendNext) && caret) {
      const sel = { from: Math.min(caret.measure, measure), to: Math.max(caret.measure, measure) };
      setRange(sel);
      setExtendNext(false);
      loopRef.current = { ...loopRef.current, rangeWhole: { from: starts[sel.from - 1], to: starts[sel.to] } };
      if (playerRef.current?.playing) void play(starts[sel.from - 1]);
      return;
    }
    setCaret({ whole, measure, startChar });
    setRange(null);
    setExtendNext(false);
    loopRef.current = { ...loopRef.current, rangeWhole: null };
    setPausedAt(null);
    clearHighlight();
    if (playerRef.current?.playing) void play(whole);
  };

  const clearSelection = () => {
    setRange(null);
    setExtendNext(false);
  };

  /**
   * A reminder points at measures (and maybe parts): select those measures, as
   * a range ready to loop, scroll there, and flash the notes it is about.
   */
  const goToNote = (text: string, delay = 60) => {
    const place = notePlace(text, score.voices.map((v) => v.name));
    if (!place) return;
    const from = Math.min(place.from, starts.length - 1);
    const to = Math.min(Math.max(place.to, from), starts.length - 1);
    setNotesOpen(false);
    setCaret(null);
    setExtendNext(false);
    setRange({ from, to });
    loopRef.current = { ...loopRef.current, rangeWhole: { from: starts[from - 1], to: starts[to] } };
    // After the dialog closes and the range is drawn.
    window.setTimeout(() => {
      const svg = scoreRef.current?.querySelector('svg');
      if (!svg) return;
      const listed = partVoicesRef.current;
      const shown = (vi: number) => (listed ? listed.indexOf(vi) : vi);
      const staffs = place.voices.map(shown).filter((v) => v >= 0);
      const inRange = (el: Element) => {
        const mm = Number(el.getAttribute('class')?.match(/(?:^|\s)abcjs-mm(\d+)/)?.[1] ?? -1) + 1;
        return mm >= from && mm <= to;
      };
      const all = [...svg.querySelectorAll('.abcjs-note, .abcjs-rest')].filter(inRange);
      const named = all.filter((el) => staffs.some((v) => el.classList.contains(`abcjs-v${v}`)));
      const lit = named.length ? named : all;
      if (!lit.length) return;
      scrollToEls(lit, false);
      lit.forEach((el) => el.classList.remove('legato-flash'));
      void (lit[0] as SVGElement).getBoundingClientRect(); // restart the animation
      lit.forEach((el) => el.classList.add('legato-flash'));
      window.setTimeout(() => lit.forEach((el) => el.classList.remove('legato-flash')), 2600);
    }, delay);
  };

  /**
   * Every "wrong number of beats" reminder at once, as one change (one undo).
   * Reminders of other kinds need a look at the original, so they stay.
   */
  const fixAllNotes = () => {
    const names = score.voices.map((v) => v.name);
    let next = src;
    const done = new Set<string>();
    for (const text of notes.filter(isBeatNote)) {
      const place = notePlace(text, names);
      const voice = place?.voices[0];
      if (!place || voice === undefined) continue;
      const parsedNext = parseLegato(next);
      const edit = E.fitMeasureLength({ src: next, parsed: parsedNext, ctx: E.contextOf(parsedNext) }, voice, place.from);
      done.add(text); // fixed now, or already fine
      if (edit) next = edit.src;
    }
    if (!done.size) return;
    const still = new Set(checkScore(next).map((i) => i.message));
    next = dropHeaderNote(next, (line) => !done.has(line) && (!/^Music Line:/.test(line) || still.has(line)));
    apply({ src: next, sel: null });
    setNotesOpen(false);
    setToast(
      tr("已把 {n} 個拍數不對的小節調整成剛好一小節，請對照原譜（按 ⌘Z / Ctrl+Z 可以復原）", { n: done.size }),
    );
  };

  /** Apply the import rules again to this score as it is (no re-import), as one undoable change. */
  const recheckScore = () => {
    const r = recheck(src);
    setNotesOpen(false);
    const fixed = [
      r.triplets ? tr("{n} 個被讀壞的三連音", { n: r.triplets }) : '',
      r.measures ? tr("{n} 個小節的拍數", { n: r.measures }) : '',
      r.dynamics ? tr("{n} 個重複的記號", { n: r.dynamics }) : '',
      r.hairpins ? tr("{n} 個漸強漸弱", { n: r.hairpins }) : '',
      r.trills ? tr("{n} 個人聲聲部的顫音（tr）", { n: r.trills }) : '',
    ].filter(Boolean);
    if (r.src !== src) apply({ src: r.src, sel: null });
    setToast(
      (fixed.length ? tr("已修正 {list}", { list: fixed.join('、') }) : tr("沒有可以自動修正的地方")) +
        (r.left ? tr("；還有 {n} 個地方要對照原譜，列在提醒裡", { n: r.left }) : tr("；沒有其他提醒了")) +
        (r.src !== src ? tr("（按 ⌘Z / Ctrl+Z 可以復原）") : ''),
    );
  };

  /** "Measure 116 has 4⅓ beats": reshape that measure to fit, drop the reminder, and show it. */
  const fixNote = (text: string) => {
    const place = notePlace(text, score.voices.map((v) => v.name));
    const voice = place?.voices[0];
    if (!place || voice === undefined) return;
    const edit = E.fitMeasureLength(env, voice, place.from);
    if (!edit) {
      setToast(tr("這一小節的拍數已經對了"));
      return;
    }
    // Drop this reminder, and the parser's own warnings the fix made go away.
    const still = new Set(checkScore(edit.src).map((i) => i.message));
    const next = dropHeaderNote(edit.src, (line) => line !== text && (!/^Music Line:/.test(line) || still.has(line)));
    apply({ src: next, sel: null });
    setToast(
      tr("已把 {voice} 第 {measure} 小節調整成剛好一小節，請對照原譜（按 ⌘Z / Ctrl+Z 可以復原）", {
        voice: score.voices[voice].name,
        measure: place.from,
      }),
    );
    goToNote(text, 400);
  };

  const cutMeasures = () => {
    if (!activeRange) return;
    const result = deleteMeasures(src, activeRange.from, activeRange.to);
    if (!result.ok) {
      setToast(tr(result.reason));
      return;
    }
    if (playing) halt();
    undoRef.current.push({ src, sel });
    redoRef.current = [];
    noteHist();
    setSrc(result.src);
    setSel(null);
    setCaret(null);
    setRange(null);
    setExtendNext(false);
    setPausedAt(null);
    const span = activeRange.from === activeRange.to ? tr("第 {from} 小節", { from: activeRange.from }) : tr("第 {from}–{to} 小節", { from: activeRange.from, to: activeRange.to });
    setToast(tr("已刪除{span}。", { span: span }));
  };

  // Screen movement of the current press. abcjs's own drag distance is not usable
  // (a click on a lyric looks like a long drag), so pitch changes only follow this.
  useEffect(() => {
    const root = scoreRef.current;
    if (!root) return;
    const down = (e: PointerEvent) => {
      if (e.button !== 0) return;
      pressRef.current = { x: e.clientX, y: e.clientY, moved: false };
    };
    const move = (e: PointerEvent) => {
      const p = pressRef.current;
      if (!p || p.moved) return;
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 6) p.moved = true;
    };
    root.addEventListener('pointerdown', down);
    root.addEventListener('pointermove', move);
    return () => {
      root.removeEventListener('pointerdown', down);
      root.removeEventListener('pointermove', move);
    };
  }, [tune]);

  // A click on the score's empty space (not on a note) lets go of everything:
  // the range, the start point, and the note being edited.
  const emptyClickRef = useRef<() => void>(() => {});
  emptyClickRef.current = () => {
    if (range || extendNext) {
      clearSelection();
      loopRef.current = { ...loopRef.current, rangeWhole: null };
    }
    if (caret) setCaret(null);
    if (curSel) setSel(null);
    if (picked.length) setPicked([]);
  };
  useEffect(() => {
    const onClick = (me: MouseEvent) => {
      if (me.shiftKey || me.button !== 0) return;
      if (!(me.target as Element | null)?.closest?.('.score-pane')) return;
      // abcjs picks the note nearest the pointer, so the target alone can't tell:
      // it reports note clicks (on mouseup) before the click event.
      if (noteClicked.current || marqueeRef.current) {
        marqueeRef.current = false;
        return;
      }
      const t = me.target as Element | null;
      if (t?.closest('button, a, input, select, textarea, .abcjs-voice-name, .zoom, .chord-ghost, .score-bar, [role="toolbar"]')) return;
      // Don't undo a text selection drag (e.g. copying lyrics).
      if (window.getSelection()?.toString()) return;
      emptyClickRef.current();
    };
    const onDown = () => (noteClicked.current = false);
    const markTouch = () => {
      touchAt.current = performance.now();
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('click', onClick);
    window.addEventListener('touchend', markTouch, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('click', onClick);
      window.removeEventListener('touchend', markTouch, true);
    };
  }, []);

  // Drag a box across the score. A plain drag selects the measures it covers.
  // Command (Mac) or Ctrl (Windows) selects only the notes inside the box.
  // Shift is left alone so Shift+click can still extend a measure range.
  // While editing, a sideways drag still selects measures. Command or Ctrl
  // selects the notes inside the box. A vertical drag on a note changes its pitch.
  const envRef = useRef(env);
  envRef.current = env;
  const lineMapRef = useRef(sheet.lineMap);
  lineMapRef.current = sheet.lineMap;
  useEffect(() => {
    const root = scoreRef.current;
    const pane = root?.closest<HTMLElement>('.score-pane');
    if (!root || !pane) return;
    let origin: { x: number; y: number; notes: boolean; pitch: boolean; touch: boolean } | null = null;
    let band: HTMLDivElement | null = null;
    let dragged = false;
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 || e.shiftKey) return;
      const t = e.target as Element | null;
      if (!t || !pane.contains(t)) return;
      if (t.closest('button, a, input, select, textarea, .score-bar, .zoom, .abcjs-voice-name, .note-pop')) return;
      const box = pane.getBoundingClientRect();
      if (e.clientX > box.left + pane.clientWidth || e.clientY > box.top + pane.clientHeight) return;
      const command = e.metaKey || e.ctrlKey;
      const onNote = !!t.closest('.abcjs-note, .abcjs-lyric');
      origin = {
        x: e.clientX,
        y: e.clientY,
        notes: command,
        pitch: editing && onNote && !command,
        touch: e.pointerType === 'touch',
      };
      dragged = false;
    };
    const onMove = (e: PointerEvent) => {
      if (!origin) return;
      const w = Math.abs(e.clientX - origin.x);
      const h = Math.abs(e.clientY - origin.y);
      // Straight up or down on a note changes its pitch. A sideways drag is a box.
      // Wait until the drag is clearly sideways, so a small dip at the start
      // does not give up on the box.
      if (origin.pitch) {
        if (!(w >= 8 && w > h)) return;
        origin.pitch = false;
        root.querySelectorAll('[selectable][transform]').forEach((x) => x.removeAttribute('transform'));
        root.querySelector('svg')?.classList.remove('abcjs-dragging-in-progress');
      }
      if (!dragged && w + h < (origin.touch ? 28 : 8)) return;
      dragged = true;
      marqueeRef.current = true;
      e.preventDefault();
      if (!band) {
        band = document.createElement('div');
        band.className = 'marquee';
        document.body.appendChild(band);
      }
      band.style.left = `${Math.min(origin.x, e.clientX)}px`;
      band.style.top = `${Math.min(origin.y, e.clientY)}px`;
      band.style.width = `${w}px`;
      band.style.height = `${h}px`;
    };
    const finish = (e: PointerEvent) => {
      if (!origin) return;
      const start = origin;
      origin = null;
      band?.remove();
      band = null;
      if (!dragged) return;
      const x1 = Math.min(start.x, e.clientX);
      const y1 = Math.min(start.y, e.clientY);
      const x2 = Math.max(start.x, e.clientX);
      const y2 = Math.max(start.y, e.clientY);
      const hits = (el: SVGGraphicsElement) => {
        const b = el.getBoundingClientRect();
        if (!b.width && !b.height) return false;
        return !(b.right < x1 || b.left > x2 || b.bottom < y1 || b.top > y2);
      };
      if (start.notes) {
        root.querySelectorAll('[selectable][transform]').forEach((x) => x.removeAttribute('transform'));
        root.querySelector('svg')?.classList.remove('abcjs-dragging-in-progress');
        const list = (tuneRef.current as unknown as {
          getSelectableArray?: () => { svgEl: Element; absEl?: { abcelem?: { startChar?: number } } }[];
        } | null)?.getSelectableArray?.();
        const sels: E.Sel[] = [];
        const seen = new Set<string>();
        for (const el of root.querySelectorAll<SVGGraphicsElement>('.abcjs-note')) {
          if (!hits(el)) continue;
          const found = list?.[Number(el.getAttribute('data-index'))];
          if (!found || found.svgEl !== el) continue;
          const startChar = found.absEl?.abcelem?.startChar;
          if (typeof startChar !== 'number') continue;
          const hit = E.abcToSrc(lineMapRef.current, startChar);
          if (!hit) continue;
          const kind = E.kindOf(envRef.current, hit);
          if (kind !== 'note' && kind !== 'chord') continue;
          const key = `${hit.voice}:${hit.at}`;
          if (seen.has(key)) continue;
          seen.add(key);
          sels.push(hit);
        }
        if (sels.length) {
          setPicked(sels);
          setRange(null);
          setCaret(null);
          setSel(null);
          setExtendNext(false);
          loopRef.current = { ...loopRef.current, rangeWhole: null };
        }
      } else {
        let from = Infinity;
        let to = -Infinity;
        const byLine = new Map<number, { min: number; max: number }>();
        // A measure counts when something of it has its middle inside the box.
        // Only grazing an edge does not: the parts the line above hangs down
        // (low notes, lyrics) would pull in measures from that line. Bar lines and
        // bar numbers are skipped: abcjs files the line and the number at the
        // start of measure 10 under measure 9.
        const centred = (el: SVGGraphicsElement) => {
          const b = el.getBoundingClientRect();
          if (!b.width && !b.height) return false;
          const cx = (b.left + b.right) / 2;
          const cy = (b.top + b.bottom) / 2;
          return cx >= x1 && cx <= x2 && cy >= y1 && cy <= y2;
        };
        for (const el of root.querySelectorAll<SVGGraphicsElement>('[class*="abcjs-mm"]')) {
          if (el.matches('.abcjs-bar, .abcjs-bar-number')) continue;
          if (!centred(el)) continue;
          const cls = el.getAttribute('class') ?? '';
          const m = cls.match(/(?:^|\s)abcjs-mm(\d+)/);
          if (!m) continue;
          const n = Number(m[1]) + 1;
          from = Math.min(from, n);
          to = Math.max(to, n);
          const line = Number(cls.match(/(?:^|\s)abcjs-l(\d+)/)?.[1] ?? 0);
          const span = byLine.get(line) ?? { min: n, max: n };
          byLine.set(line, { min: Math.min(span.min, n), max: Math.max(span.max, n) });
        }
        // Across several lines, read it like text: from the measure where the drag
        // started (on the top line) to where it ended (on the bottom line), not the
        // column the box happens to cover.
        if (byLine.size > 1) {
          const lines = [...byLine.keys()].sort((a, b) => a - b);
          const top = byLine.get(lines[0])!;
          const bottom = byLine.get(lines[lines.length - 1])!;
          const upper = start.y <= e.clientY ? start : { x: e.clientX, y: e.clientY };
          const lower = upper === start ? { x: e.clientX, y: e.clientY } : start;
          from = upper.x <= lower.x ? top.min : top.max;
          to = lower.x >= upper.x ? bottom.max : bottom.min;
        }
        if (from <= to) {
          root.querySelectorAll('[selectable][transform]').forEach((x) => x.removeAttribute('transform'));
          root.querySelector('svg')?.classList.remove('abcjs-dragging-in-progress');
          setPicked([]);
          setRange({ from, to });
          setCaret(null);
          setSel(null);
          setExtendNext(false);
        }
      }
      window.setTimeout(() => {
        marqueeRef.current = false;
      }, 80);
    };
    pane.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', finish);
    return () => {
      band?.remove();
      pane.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finish);
    };
  }, [editing, tune]);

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
    undoRef.current.push({ src, sel });
    if (undoRef.current.length > 200) undoRef.current.shift();
    redoRef.current = [];
    noteHist();
    setSrc(edit.src);
    setSel(edit.sel);
    if (sound) {
      const parsedNext = parseLegato(edit.src);
      preview(sound === true ? edit.sel : sound, { src: edit.src, parsed: parsedNext, ctx: E.contextOf(parsedNext) });
    }
  };

  const undo = () => {
    const prev = undoRef.current.pop();
    if (!prev) return;
    redoRef.current.push({ src, sel });
    noteHist();
    setSrc(prev.src);
    setSel(prev.sel);
    setPicked([]);
  };
  const redo = () => {
    const next = redoRef.current.pop();
    if (!next) return;
    undoRef.current.push({ src, sel });
    noteHist();
    setSrc(next.src);
    setSel(next.sel);
    setPicked([]);
  };

  // The selection can go stale when the text is edited directly.
  const curSel = sel && E.validSel(env, sel) ? sel : null;
  const pickedLive = picked.filter((s) => {
    const kind = E.kindOf(env, s);
    return E.validSel(env, s) && (kind === 'note' || kind === 'chord');
  });
  // A selected note (or chord) has its own length; a rest or the end cursor is
  // a place to type into, so the toolbar shows and sets the length for new notes.
  const selKind = curSel && !curSel.after ? E.kindOf(env, curSel) : null;
  const selIsNote = !!curSel && (selKind === 'note' || selKind === 'chord');
  // Drum parts have no key signature: edit them with a neutral key.
  const selDrums = !!curSel && isDrums(score.voices[curSel.voice]?.instrument);
  const ev: E.Env = selDrums
    ? { ...env, ctx: { ...env.ctx, key: { alters: [0, 0, 0, 0, 0, 0, 0], doLetter: 0 } } }
    : { ...env, ctx: { ...env.ctx, fixedDo: solfege === 'fixed' } };

  const edit = {
    // A digit turns the selected note into that note and moves on to the next,
    // so a melody can be typed straight through; at the end it adds new notes.
    degree: (n: number) => {
      if (!curSel) {
        setToast(tr("先點一個音，或按「＋」新增一個音"));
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
        setToast(tr("先點一個音，或按「＋」新增一個音"));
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
      if (selIsNote) apply(E.setDuration(ev, curSel, d), false, true);
    },
    dot: () => {
      const base = selIsNote ? (E.durationOf(ev, curSel) ?? inputDur) : inputDur;
      const dotted = DURATIONS.some((x) => Math.abs(x.value * 1.5 - base) < 1e-9);
      const d = dotted ? base / 1.5 : base * 1.5;
      setInputDur(d);
      if (selIsNote) apply(E.setDuration(ev, curSel, d), false, true);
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
      setToast(tr("已新增聲部「{name}」", { name: name }));
    },
    removeVoice: () => curSel && deleteVoice(curSel.voice),
    keyFrom: (key: string | null) => {
      const m = curSel && E.measureOf(env, curSel);
      if (!m) return;
      const r = E.setKeyFrom(env, m, key, curSel);
      if (!r) return;
      apply(r);
      setToast(key ? tr("從第 {m} 小節開始改成 {replace} 的調號", { m: m, replace: key.replace('b', '♭').replace('#', '♯') }) : tr("已取消第 {m} 小節的換調", { m: m }));
    },
    undo,
    redo,
  };
  const selMeasure = curSel ? E.measureOf(env, curSel) : null;
  const keyHere = selMeasure ? { measure: selMeasure, ...E.keyInfoAt(env, selMeasure) } : undefined;
  // The key the selected note reads in (a key change part-way through counts).
  const selKey = curSel ? parseKey(E.keyNameAt(env, curSel)) : origKey;
  chordRef.current = {
    pitches: E.pitchesOf(ev, curSel),
    // Named as it sounds, like the piano keys.
    name: (d) => {
      if (!curSel) return '';
      const p = E.pitchAtStep(ev, curSel, d);
      const s = score.transpose ? E.spellMidi(E.midiOf(p.d, p.alter) + score.transpose, E.keyAt(ev, curSel)) : p;
      const acc = s.alter > 0 ? '♯'.repeat(s.alter) : '♭'.repeat(-s.alter);
      return `${'CDEFGAB'[((s.d % 7) + 7) % 7]}${acc}${Math.floor(s.d / 7)}`;
    },
    add: edit.chordTone,
  };

  /** Delete a whole voice (undoable). */
  function deleteVoice(i: number) {
    const v = score.voices[i];
    if (!v || score.voices.length <= 1) return;
    apply({ src: removeVoice(src, i), sel: null });
    setPractice((prev) => withRows(prev).filter((_, j) => j !== i));
    setConfirmVoice(null);
    setToast(tr("已刪除聲部「{name}」，按 ⌘Z / Ctrl+Z 可以復原", { name: v.name }));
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

  // Mark the selected note on the staff.
  useEffect(() => {
    const root = scoreRef.current;
    if (!root) return;
    root
      .querySelectorAll('.legato-editsel, .legato-pending, .legato-editafter')
      .forEach((el) => el.classList.remove('legato-editsel', 'legato-pending', 'legato-editafter'));
    const shown = tuneRef.current;
    if (pickedLive.length && shown) {
      const all: Element[] = [];
      for (const s of pickedLive) {
        const c = E.srcToAbc(sheet.lineMap, s.at);
        if (c === null) continue;
        const el = shown.getElementFromChar(c) as unknown as { abselem?: { elemset?: SVGElement[] } } | null;
        for (const x of el?.abselem?.elemset ?? []) {
          x.classList.add('legato-editsel');
          all.push(x);
        }
      }
      setSelEls(all);
      return;
    }
    if (!editing || !curSel || !shown) {
      setSelEls([]);
      return;
    }
    const c = E.srcToAbc(sheet.lineMap, curSel.at);
    if (c === null) {
      setSelEls([]);
      return;
    }
    const el = shown.getElementFromChar(c) as unknown as { abselem?: { elemset?: SVGElement[] } } | null;
    const set = el?.abselem?.elemset ?? [];
    setSelEls(curSel.after ? [] : set);
    const isPending = pending?.voice === curSel.voice && pending.at === curSel.at;
    const cls = isPending ? 'legato-pending' : curSel.after ? 'legato-editafter' : 'legato-editsel';
    set.forEach((x) => x.classList.add(cls));
    // Keep the note visible below the sticky toolbar, scrolling only the score pane,
    // only when the selection moved to another note, and only as needed.
    const first = set[0] as Element | undefined;
    const pane = root.closest('.score-pane');
    const bar = pane?.querySelector('.score-bar');
    const key = `${curSel.voice}:${curSel.at}:${curSel.after ? 1 : 0}`;
    const moved = key !== scrolledFor.current;
    scrolledFor.current = key;
    if (moved && first?.isConnected && pane && bar) {
      const r = first.getBoundingClientRect();
      const top = bar.getBoundingClientRect().bottom + 12;
      const bottom = pane.getBoundingClientRect().bottom - 24;
      if (r.top < top) pane.scrollBy({ top: r.top - top, behavior: 'smooth' });
      else if (r.bottom > bottom) pane.scrollBy({ top: r.bottom - bottom, behavior: 'smooth' });
    }
  }, [tune, editing, curSel?.at, curSel?.voice, curSel?.after, pending, sheet.lineMap, pickedLive]);

  // Hovering above or below the selected note shows a faint note there, drawn on
  // the staff with ledger lines; clicking it adds that note to the chord (mouse
  // only: touch screens have no hover).
  useEffect(() => {
    const root = scoreRef.current;
    if (!root || !editing || !curSel || curSel.after || selDrums) return;
    const NS = 'http://www.w3.org/2000/svg';
    const STEP = 3.875; // one line-or-space in abcjs's SVG units
    let ghost: SVGGElement | null = null;
    let target: number | null = null;
    const hide = () => {
      target = null;
      ghost?.remove();
      ghost = null;
      root.classList.remove('chord-hover');
    };
    const heads = () =>
      [...root.querySelectorAll<SVGGraphicsElement>('.legato-editsel')].flatMap((g) =>
        g.matches('.abcjs-notehead') ? [g] : [...g.querySelectorAll<SVGGraphicsElement>('.abcjs-notehead')],
      );
    const onMove = (e: MouseEvent) => {
      // The words sit under the note. Hovering them is about selecting that note,
      // not about adding a chord tone on the staff.
      if ((e.target as Element | null)?.closest?.('.abcjs-lyric')) return hide();
      const hs = heads();
      const pitches = chordRef.current.pitches;
      const svg = hs[0]?.ownerSVGElement;
      const ctm = svg?.getScreenCTM();
      if (!hs.length || !pitches.length || !svg || !ctm || e.buttons) return hide();
      const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
      const boxes = hs.map((h) => h.getBBox());
      const left = Math.min(...boxes.map((b) => b.x));
      const right = Math.max(...boxes.map((b) => b.x + b.width));
      if (pt.x < left - 4 || pt.x > right + 4) return hide();
      // The lowest head is pitches[0]; count steps up from it.
      const lowIdx = boxes.reduce((a, b, i) => (b.y > boxes[a].y ? i : a), 0);
      const low = boxes[lowIdx];
      const lowEl = hs[lowIdx];
      const lowY = low.y + low.height / 2;
      const k = Math.round((lowY - pt.y) / STEP);
      if (Math.abs(k) > 14) return hide(); // stay near this staff
      const d = pitches[0].d + k;
      if (pitches.some((p) => p.d === d)) return hide();
      if (target === d && ghost) return;
      hide();
      target = d;
      root.classList.add('chord-hover');
      const y = lowY - k * STEP;

      // The staff this note sits on: of this system's staves, the nearest one.
      const line = hs[0].closest('[class*="abcjs-l"]')?.getAttribute('class')?.match(/abcjs-l(\d+)/)?.[1];
      const staves = [...svg.querySelectorAll<SVGGraphicsElement>(`.abcjs-staff${line ? `.abcjs-l${line}` : ''}`)].map((s) => s.getBBox());
      const dist = (b: DOMRect) => (lowY < b.y ? b.y - lowY : lowY > b.y + b.height ? lowY - b.y - b.height : 0);
      const staff = staves.sort((a, b) => dist(a) - dist(b))[0];

      const g = document.createElementNS(NS, 'g');
      g.setAttribute('class', 'chord-ghost');
      if (staff) {
        const top = staff.y;
        const bottom = staff.y + staff.height;
        const ledgers: number[] = [];
        for (let ly = top - 2 * STEP; ly >= y - STEP / 2; ly -= 2 * STEP) ledgers.push(ly);
        for (let ly = bottom + 2 * STEP; ly <= y + STEP / 2; ly += 2 * STEP) ledgers.push(ly);
        for (const ly of ledgers) {
          const l = document.createElementNS(NS, 'line');
          l.setAttribute('x1', String(low.x - 3));
          l.setAttribute('x2', String(low.x + low.width + 3));
          l.setAttribute('y1', String(ly));
          l.setAttribute('y2', String(ly));
          l.setAttribute('class', 'chord-ghost-ledger');
          g.appendChild(l);
        }
      }
      const head = lowEl.cloneNode(true) as SVGGraphicsElement;
      head.removeAttribute('class');
      head.setAttribute('class', 'chord-ghost-head');
      head.setAttribute('transform', `translate(0 ${y - lowY})`);
      g.appendChild(head);
      const label = document.createElementNS(NS, 'text');
      label.setAttribute('x', String(right + 5));
      label.setAttribute('y', String(y + 3));
      label.setAttribute('class', 'chord-ghost-label');
      label.textContent = `＋ ${chordRef.current.name(d)}`;
      g.appendChild(label);
      (lowEl.parentNode?.parentNode ?? svg).appendChild(g);
      ghost = g;
    };
    const onDown = (e: MouseEvent) => {
      if ((e.target as Element | null)?.closest?.('.abcjs-lyric')) return;
      // Only a click on the faint note itself adds it. Anywhere else, including
      // another note in the same column, must still select that note.
      if (target === null || e.button !== 0 || !(e.target as Element | null)?.closest?.('.chord-ghost')) return;
      e.preventDefault();
      e.stopPropagation();
      const d = target;
      hide();
      noteClicked.current = true; // not a click on empty space
      chordRef.current.add(d);
    };
    root.addEventListener('mousemove', onMove);
    root.addEventListener('mouseleave', hide);
    root.addEventListener('mousedown', onDown, true);
    const pane = root.closest('.score-pane');
    pane?.addEventListener('scroll', hide);
    return () => {
      root.removeEventListener('mousemove', onMove);
      root.removeEventListener('mouseleave', hide);
      root.removeEventListener('mousedown', onDown, true);
      pane?.removeEventListener('scroll', hide);
      hide();
    };
  }, [tune, editing, curSel?.at, curSel?.voice, curSel?.after, selDrums]);

  // Entering edit mode selects nothing, so the view stays put; typing without a
  // selection continues at the end of the first voice.
  const startEditing = () => setEditing(true);

  // Keyboard: Space plays/pauses, Esc clears the selection, then the caret.
  const keysRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keysRef.current = (e) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.closest('input, textarea, select, [contenteditable]') || t.closest('[role="dialog"]'))) return;
    if (settingsOpen || libraryOpen || exportOpen || notesOpen || infoOpen || routeFile || routePatch || voiceMap)
      return;
    // Undo / redo: Command+Z and Control+Z both step back. Shift, or Y, steps forward.
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();
    const undoKey = key === 'z' || key === 'y' || e.code === 'KeyZ' || e.code === 'KeyY';
    if (mod && undoKey) {
      e.preventDefault();
      if (key === 'y' || e.code === 'KeyY' || e.shiftKey) redo();
      else undo();
      return;
    }
    if (editing && editKey(e)) {
      e.preventDefault();
      return;
    }
    // Several notes picked (⌘/Ctrl-drag), outside edit mode too: ↑↓ a semitone, with ⌘/Ctrl an octave.
    if (!editing && pickedLive.length && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.altKey) {
      e.preventDefault();
      const dir = e.key === 'ArrowUp' ? 1 : -1;
      if (mod) edit.octave(dir);
      else edit.semitone(dir);
      return;
    }
    // A note clicked while reading: ← → go to the note before or after it in the same part, and sound it.
    if (!editing && caret && !pickedLive.length && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !mod && !e.altKey && !e.shiftKey) {
      const from = E.abcToSrc(sheet.lineMap, caret.startChar);
      const next = from && E.step(env, from, e.key === 'ArrowRight' ? 1 : -1);
      const abcChar = next && !next.after ? E.srcToAbc(sheet.lineMap, next.at) : null;
      const el =
        abcChar == null
          ? null
          : (tune?.getElementFromChar(abcChar) as unknown as {
              currentTrackWholeNotes?: number | number[];
              abselem?: { elemset?: SVGElement[] };
            } | null);
      const whole = Array.isArray(el?.currentTrackWholeNotes) ? el.currentTrackWholeNotes[0] : el?.currentTrackWholeNotes;
      const mm = el?.abselem?.elemset?.map((x) => x.getAttribute('class') ?? '').join(' ').match(/abcjs-mm(\d+)/);
      e.preventDefault();
      if (abcChar == null || typeof whole !== 'number' || !mm || !next) return;
      clickRef.current({ whole, measure: Number(mm[1]) + 1, startChar: abcChar, shift: false, dragStep: 0 });
      if (!hearClick) preview(next);
      el?.abselem?.elemset?.[0]?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      return;
    }
    if ((e.key === 'Backspace' || e.key === 'Delete') && activeRange && !editing) {
      e.preventDefault();
      cutMeasures();
      return;
    }
    if (e.code === 'Space') {
      e.preventDefault();
      if (playing) pause();
      else void play(pausedAt ?? undefined);
    } else if (e.key === 'Escape') {
      if (modulesOpenRef.current) {
        closePatch();
        return;
      }
      if (pickedLive.length) {
        setPicked([]);
        return;
      }
      if (range || extendNext) clearSelection();
      else if (caret) setCaret(null);
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keysRef.current(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Live mixer changes.
  useEffect(() => {
    playerRef.current?.setMix(mix);
  }, [mix]);

  // Tempo change while playing: continue from the current spot at the new tempo.
  const bpmRef = useRef(bpm);
  useEffect(() => {
    if (bpmRef.current === bpm) return;
    bpmRef.current = bpm;
    if (playerRef.current?.playing) void play(playerRef.current.position());
  }, [bpm, play]);

  useEffect(() => {
    if (!metroSolo) return;
    let cancel = false;
    void player().output().then((ctx) => {
      if (cancel || playerRef.current?.playing) return;
      metro().alone(ctx, metroBpm, metroBeats);
    });
    return () => {
      cancel = true;
    };
  }, [metroSolo, metroBpm, metroBeats]);

  useEffect(() => {
    localStorage.setItem('legato:metronome', clickOn ? '1' : '0');
    localStorage.setItem('legato:metroBpm', String(metroBpm));
    localStorage.setItem('legato:metroBeats', String(metroBeats));
  }, [clickOn, metroBpm, metroBeats]);

  useEffect(() => {
    if (!playing && !metroSolo) {
      setPlace(null);
      return;
    }
    let frame = 0;
    const tick = () => {
      const next = playing
        ? placeAt(playerRef.current?.position() ?? 0, starts, score.meter)
        : metroRef.current?.soloPlace();
      if (next) setPlace((prev) => (prev && prev.measure === next.measure && prev.beat === next.beat ? prev : next));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, metroSolo, starts, score.meter]);

  const setClicks = (next: boolean) => {
    setClickOn(next);
    if (!playing) return;
    if (!next) {
      metro().stop();
      return;
    }
    const timeline = player().timeline();
    if (!timeline) return;
    const from = player().position();
    const end = toOf(from);
    metro().follow(
      timeline.ctx,
      beatsInScore(starts, score.meter, from, end),
      (w) => timeline.startedAt + (w - timeline.offsetWhole) * timeline.secPerWhole,
    );
  };

  const toggleSolo = () => {
    if (metroSolo) {
      metro().stop();
      setMetroSolo(false);
      return;
    }
    if (playing) halt();
    setMetroSolo(true);
  };

  const toOf = (from: number) => {
    const rangeEnd = loopRef.current.rangeWhole;
    return rangeEnd && from < rangeEnd.to - 1e-9 ? rangeEnd.to : (starts[starts.length - 1] ?? from);
  };

  useEffect(() => () => stop(), [stop]);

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

  useEffect(() => {
    if (!notesOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setNotesOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [notesOpen]);

  useEffect(() => {
    if (!toast) return;
    const least = toastAction?.for === toast ? 7000 : 2500;
    const t = window.setTimeout(() => setToast(''), Math.max(least, toast.length * 120));
    return () => window.clearTimeout(t);
  }, [toast, toastAction]);

  const commitBpm = (value: number) => {
    setBpmDraft(null);
    if (!Number.isFinite(value)) return;
    const v = Math.round(Math.max(MIN_BPM, Math.min(MAX_BPM, value)));
    setBpmOverride(v === score.tempo ? null : v);
  };

  // Always build one row per voice: the stored list can be empty or short
  // (it is reset when switching scores), and a missing row means the defaults.
  const withRows = (prev: Practice[]) => score.voices.map((_, j) => prev[j] ?? DEFAULT_PRACTICE);

  const updatePractice = (i: number, patch: Partial<Practice>) =>
    setPractice((prev) => withRows(prev).map((p, j) => (j === i ? { ...p, ...patch } : p)));

  const focusVoice = (i: number) =>
    setPractice((prev) => withRows(prev).map((p, j) => ({ ...p, muted: false, solo: false, volume: j === i ? 1 : 0.2 })));

  const resetMix = () => setPractice(() => score.voices.map(() => DEFAULT_PRACTICE));

  const pickKey = (targetPc: number) => {
    if (!origKey) return;
    setSrc((s) => setTranspose(s, transposeTo(origKey.pc, targetPc)));
  };

  const transposeBy = (d: number) => {
    const next = Math.max(-12, Math.min(12, score.transpose + d));
    setSrc((s) => setTranspose(s, next));
  };

  const pickInstrument = (i: number, id: string) => {
    const voice = score.voices[i];
    const oldDefault = DEFAULT_TRANSPOSITION[voice.instrument] ?? 'C';
    const newDefault = DEFAULT_TRANSPOSITION[id] ?? 'C';
    setSrc((s) => {
      let next = setVoiceAttr(s, i, 'instrument', id);
      // Follow the instrument's usual transposition unless the user picked a different one.
      if (voice.transposition === oldDefault && newDefault !== oldDefault) {
        next = setVoiceAttr(next, i, 'in', newDefault === 'C' ? null : newDefault);
      }
      return next;
    });
  };

  const pickTransposition = (i: number, id: string) =>
    setSrc((s) => setVoiceAttr(s, i, 'in', id === 'C' ? null : id));

  // Sharing: a short link that stays open for the chosen time. One at a time:
  // pressing again while a link is being made does nothing.
  const [sharing, setSharing] = useState(false);
  const sharingRef = useRef(false);
  const [shareExpiry, setShareExpiryState] = useState<ShareExpiry>(savedExpiry);
  const setShareExpiry = (x: ShareExpiry) => {
    setShareExpiryState(x);
    saveExpiry(x);
  };
  const [shareMenu, setShareMenu] = useState<{ left: number; top: number } | null>(null);
  // The last link made, shown in the share menu while it's for this score and lifetime.
  const [lastLink, setLastLink] = useState<(SharedLink & { src: string; expiry: ShareExpiry }) | null>(null);

  const once = async (job: () => Promise<void>) => {
    if (sharingRef.current) return;
    sharingRef.current = true;
    setSharing(true);
    try {
      await job();
    } finally {
      sharingRef.current = false;
      setSharing(false);
    }
  };

  const closesNote = (link: SharedLink) =>
    link.expiresAt !== null
      ? tr("，{p0} 前有效", { p0: formatExpiry(link.expiresAt) })
      : link.url.length > LONG_LINK
        ? tr("，但短網址服務現在用不了，這條連結很長（{toLocaleString} 字），用 LINE 傳可能會被截斷。建議改用下載的「Legato 檔」傳檔案。", { toLocaleString: link.url.length.toLocaleString() })
        : tr("（短網址服務現在用不了，這是把譜放在連結裡的版本，不會過期）");

  const copyShare = (from = src, expiry = shareExpiry) =>
    once(async () => {
      try {
        const link = await copyShareUrl(from, expiry);
        setLastLink({ ...link, src: from, expiry });
        setToast(tr("分享連結已複製{p0}", { p0: closesNote(link) }));
      } catch {
        const link = await shareUrl(from, expiry);
        setLastLink({ ...link, src: from, expiry });
        window.history.replaceState(null, '', link.url);
        setToast(tr("連結已放到網址列，請手動複製{p0}", { p0: closesNote(link) }));
      }
    });

  // The link as a QR code, for a room to scan.
  const [qrLink, setQrLink] = useState<SharedLink | null>(null);
  const showQr = (expiry = shareExpiry) =>
    once(async () => {
      try {
        const link = await shareUrl(src, expiry);
        setLastLink({ ...link, src, expiry });
        setShareMenu(null);
        setQrLink(link);
      } catch {
        setToast(tr("產生連結失敗，請稍後再試"));
      }
    });

  const hasTransposing = score.voices.some((v) => v.transposition !== 'C');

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
        setToast(tr("線上版的 AI 轉換一次只能處理一個檔案。請改用自動辨識，或一次修正一頁。"));
        return;
      }
      setExternalOpen(true);
      setToast(tr("照著步驟複製指令，再把《{name}》拖進 AI 對話", { name: files[0].name }));
      return;
    }
    if (batch) void runPatch(batch, route);
    else void runImport(file!, route);
  };

  const runImport = (file: File, route?: Route) =>
    track(file.name, (signal) => importFile(file, setImportProgress, route, signal));

  const keepModule = (text: string) => {
    setModules((prev) => {
      const next = rememberModule(prev, text);
      if (next !== prev) saveModules(next);
      return next;
    });
  };

  const rememberScore = () => {
    undoRef.current.push({ src: srcRef.current, sel });
    if (undoRef.current.length > 200) undoRef.current.shift();
    redoRef.current = [];
    noteHist();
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
      setToast(tr("已用匯入{p0}，放進 {brought} 小節。⌘Z 或 Ctrl+Z 可以復原。", { p0: patchWhere(patch), brought: result.brought }));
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
    setToast(tr("{reason}已另外存成一份新的譜。", { reason: result.reason }));
    return true;
  };

  const keepImported = (prompt: VoiceMapPrompt, reason = prompt.reason) => {
    setVoiceMap(null);
    setLib((l) => actions.addScore(l, l.current.projectId, prompt.text));
    setToast(tr("{reason}已另外存成一份新的譜。", { reason: reason }));
  };

  const applyVoiceMap = () => {
    if (!voiceMap) return;
    if (!voiceMap.mapping.some((n) => n >= 0)) {
      setToast(tr("請至少對上一個聲部。"));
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
    setToast(tr("已用匯入{p0}，放進 {brought} 小節。⌘Z 或 Ctrl+Z 可以復原。", { p0: patchWhere(voiceMap.job), brought: result.brought }));
  };

  useEffect(() => {
    if (!voiceMap) return;
    const prompt = voiceMap;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setVoiceMap(null);
      setLib((l) => actions.addScore(l, l.current.projectId, prompt.text));
      setToast(tr("{reason}已另外存成一份新的譜。", { reason: prompt.reason }));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [voiceMap]);

  /** Show the busy banner while `work` runs (cancellable), then add the score it produces. */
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
      setToast(abort.signal.aborted ? tr("已取消辨識《{name}》", { name: name }) : tr((err as Error).message));
      return;
    } finally {
      importAbortRef.current = null;
    }
    setImporting(null);
    if (finishPatch(outcome.text)) return;
    keepModule(outcome.text);
    setLib((l) => actions.addScore(l, l.current.projectId, outcome.text));
    const n = headerNotes(outcome.text).length + parseLegato(outcome.text).errors.length;
    const message = n ? tr("{message}（有 {n} 個提醒）", { message: outcome.message, n: n }) : outcome.message;
    setToast(tr(message));
    setToastAction(n ? { for: message, label: tr("查看"), run: () => setNotesOpen(true) } : null);
  };

  const runPatch = async (files: File[], route?: Route) => {
    const abort = new AbortController();
    importAbortRef.current = abort;
    setImportProgress('');
    const texts: string[] = [];
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setImporting(files.length > 1 ? tr("第 {p0}/{length} 個《{name}》", { p0: i + 1, length: files.length, name: file.name }) : file.name);
        const outcome = await importFile(
          file,
          setImportProgress,
          isScoreImage(file) ? route : undefined,
          abort.signal,
        );
        texts.push(outcome.text);
      }
    } catch (err) {
      setImporting(null);
      patchRef.current = null;
      setToast(abort.signal.aborted ? tr("已取消辨識") : tr((err as Error).message));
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
        setToast(tr("{reason}這 {length} 個檔案已另外各存成一份新的譜。", { reason: joined.reason, length: texts.length }));
        return;
      }
      text = joined.src;
    }
    finishPatch(text);
  };

  const beginPatch = () => {
    const files = patchFiles;
    if (files.length === 0 || importing) return;
    const job = patchJob(patchMode, patchFrom, patchTo, insertWhere, insertBefore, totalMeasures);
    if (!job.ok) {
      setToast(tr(job.reason));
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
      setToast(tr(job.reason));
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

  // A recognition still waiting on the server from before a reload: keep waiting for it.
  const trackRef = useRef(track);
  trackRef.current = track;
  const resumedRef = useRef(false);
  useEffect(() => {
    if (resumedRef.current) return; // dev StrictMode runs effects twice
    resumedRef.current = true;
    const job = pendingRecognition();
    if (job) void trackRef.current(job.name, (signal) => resumeRecognition(job, setImportProgress, signal));
  }, []);

  // Drop a file anywhere on the page to import it.
  const [dragging, setDragging] = useState(false);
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
        setLibraryOpen(false);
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

  const warnCount = notes.length + parsed.errors.length;
  const warnings =
    warnCount > 0 ? (
      <ul className="errors">
        {notes.map((n) => (
          <li key={`n:${n}`}>{n}</li>
        ))}
        {parsed.errors.map((e) => (
          <li key={`e:${e}`}>{e}</li>
        ))}
      </ul>
    ) : null;

  const playLabel = loading ? tr("載入音色中") : playing ? tr("暫停") : pausedAt !== null ? tr("繼續播放") : tr("開始播放");

  return (
    <div className="app">
      <header className="topbar">
        <button className="icon" onClick={() => setLibraryOpen(true)} aria-label={tr("開啟譜庫")} title={tr("譜庫")}>
          <MenuIcon />
        </button>
        <div className="brand">
          <span className="name">Legato</span>
        </div>
        <div className="controls">
          <div className="transport-slot">
            <button
              className="primary icon play"
              onClick={() => (playing ? pause() : void play(pausedAt ?? undefined))}
              disabled={loading || !tune}
              aria-label={playLabel}
              title={`${playLabel}${loading ? '' : tr("（空白鍵）")}`}
            >
              {loading ? <SpinnerIcon /> : playing ? <PauseIcon /> : <PlayIcon />}
            </button>
            <button
              className="icon"
              onClick={stop}
              disabled={!(playing || pausedAt !== null)}
              aria-label={tr("停止")}
              title={tr("停止（回到開頭）")}
            >
              <StopIcon />
            </button>
            <button
              className={follow && playing ? 'icon follow on' : 'icon follow'}
              aria-pressed={follow && playing}
              disabled={!(playing || pausedAt !== null)}
              onClick={() => {
                if (follow && playing) return setFollow(false);
                scrollToPlaying(false);
                if (playing) setFollow(true);
              }}
              aria-label={tr("找到播放位置")}
              title={
                follow && playing
                  ? tr("跟著播放位置捲動中（再按一下停止跟隨）")
                  : playing
                    ? tr("找到播放位置，並自動跟著捲動")
                    : tr("找到暫停的位置")
              }
            >
              <FocusIcon />
            </button>
          </div>
          <span className="place" role="status">
            {(playing || metroSolo) && place
              ? tr("第 {measure} 小節 · 第 {beat} 拍", { measure: place.measure, beat: place.beat })
              : ''}
          </span>
          <div className="chip-group" role="group" aria-label={tr("節拍器")}>
            <button
              className={metroOpen || metroSolo ? 'on' : ''}
              aria-pressed={metroOpen || metroSolo}
              onClick={() => setMetroOpen(true)}
              title={tr("打開單獨的節拍器")}
            >
              {tr("節拍器")}
            </button>
            <button
              className={clickOn ? 'on' : ''}
              aria-pressed={clickOn}
              onClick={() => setClicks(!clickOn)}
              title={clickOn ? tr("播放時一起打拍（再按一下關閉）") : tr("播放時一起打拍")}
            >
              {tr("播放打拍")}
            </button>
          </div>
          <button
            className="chip"
            onClick={() => {
              // The tempo / key chip leads straight to the practice settings.
              pickSettingsTab('practice');
              setSettingsOpen(true);
            }}
            title={tr("調整速度、調性、各聲部音量")}
          >
            <SlidersIcon />
            <span>{tr("練習設定")}</span>
            {activeRange && (
              <>
                <span className="sep">·</span>
                <span>
                  {activeRange.from === activeRange.to
                    ? tr("第 {from} 小節", { from: activeRange.from })
                    : tr("第 {from}–{to} 小節", { from: activeRange.from, to: activeRange.to })}
                  {loopRange ? ' 🔁' : ''}
                </span>
              </>
            )}
          </button>
          {warnCount > 0 && (
            <button
              className="icon notes-btn"
              onClick={() => setNotesOpen(true)}
              aria-label={tr("{warnCount} 個提醒", { warnCount: warnCount })}
              title={tr("這份譜有 {warnCount} 個提醒", { warnCount: warnCount })}
            >
              ⚠<span className="badge">{warnCount}</span>
            </button>
          )}
          <button
            className="icon desk-only"
            onClick={() => setTheme(effectiveTheme(theme) === 'dark' ? 'light' : 'dark')}
            aria-label={effectiveTheme(theme) === 'dark' ? tr("切換成淺色模式") : tr("切換成深色模式")}
            title={effectiveTheme(theme) === 'dark' ? tr("切換成淺色模式") : tr("切換成深色模式")}
          >
            {effectiveTheme(theme) === 'dark' ? <SunIcon /> : <MoonIcon />}
          </button>
          <button
            className="icon lang-toggle desk-only"
            onClick={() => setLang(lang === 'zh' ? 'en' : 'zh')}
            aria-label={lang === 'zh' ? 'English' : '中文'}
            title={lang === 'zh' ? 'English' : '中文'}
          >
            {lang === 'zh' ? 'EN' : '中'}
          </button>
          <button
            className="icon desk-only"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setShareMenu((m) => (m ? null : { left: r.right, top: r.bottom + 6 }));
            }}
            aria-expanded={!!shareMenu}
            disabled={sharing}
            aria-busy={sharing}
            aria-label={tr("分享")}
            title={tr("分享這份譜")}
          >
            <ShareIcon />
          </button>
          <button
            className="icon desk-only"
            onClick={() => {
              setExportOther(null);
              setExportOpen(true);
            }}
            aria-label={tr("下載與匯出")}
            title={tr("下載與匯出")}
          >
            <DownloadIcon />
          </button>
          {/* Phones: share, download and the theme fold into one menu. */}
          <MoreMenu
            dark={effectiveTheme(theme) === 'dark'}
            onShare={(at) => setShareMenu(at)}
            onDownload={() => {
              setExportOther(null);
              setExportOpen(true);
            }}
            onTheme={() => setTheme(effectiveTheme(theme) === 'dark' ? 'light' : 'dark')}
            onLang={() => setLang(lang === 'zh' ? 'en' : 'zh')}
            lang={lang}
          />
          <button className="icon nav-settings" onClick={() => setSettingsOpen(true)} aria-label={tr("設定")} title={tr("設定")}>
            <GearIcon />
          </button>
        </div>
      </header>

      <main className="workspace">
        <div className="workspace-main">
        <section className="score-pane">
          <input
            ref={patchInputRef}
            type="file"
            hidden
            multiple
            accept=".txt,.legato,.abc,.musicxml,.mxl,.xml,text/plain,application/pdf,image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,.heic,.heif"
            onChange={(e) => {
              const files = e.target.files;
              e.target.value = '';
              if (files) addPatchFiles(files);
            }}
          />
          <div className="score-bar">
            {pickedLive.length ? (
              <div className="selection-bar" role="status">
                <span className="sel-label">{tr("已選取 {n} 個音", { n: pickedLive.length })}</span>
                <button className="toggle" onClick={() => setPicked([])} aria-label={tr("取消選取")} title={tr("取消選取（Esc）")}>
                  ✕
                </button>
              </div>
            ) : activeRange ? (
              <div className="selection-bar" role="status">
                <span className="sel-label">
                  {activeRange.to !== activeRange.from
                    ? tr("已選取第 {from}–{to} 小節", { from: activeRange.from, to: activeRange.to })
                    : tr("已選取第 {from} 小節", { from: activeRange.from })}
                </span>
                <div className="segmented small" role="group" aria-label={tr("播放方式")}>
                  <button className={loopRange ? 'on' : ''} aria-pressed={loopRange} onClick={() => setLoopRange(true)}>
                    {tr("🔁 循環播放")}
                  </button>
                  <button className={!loopRange ? 'on' : ''} aria-pressed={!loopRange} onClick={() => setLoopRange(false)}>
                    {tr("播放一次")}
                  </button>
                </div>
                <button className="toggle desk-only" onClick={cutMeasures} title={tr("刪除選取的小節（Delete）")}>
                  {tr("刪除")}
                </button>
                <button className="toggle" onClick={clearSelection} aria-label={tr("取消選取")} title={tr("取消選取（Esc）")}>
                  ✕
                </button>
              </div>
            ) : caret && !editing ? (
              <div className="selection-bar" role="status">
                <span className="sel-label caret-label">{tr("從第 {measure} 小節開始", { measure: caret.measure })}</span>
                <button
                  className={extendNext ? 'toggle on' : 'toggle'}
                  aria-pressed={extendNext}
                  onClick={() => setExtendNext((v) => !v)}
                  title={tr("接著點另一個音，選取一段範圍（也可以按住 Shift 點）")}
                >
                  {extendNext ? tr("點結束的音…") : tr("選取範圍")}
                </button>
                <button className="toggle" onClick={() => setCaret(null)} aria-label={tr("清除起點")} title={tr("清除起點（Esc）")}>
                  ✕
                </button>
              </div>
            ) : !editing ? (
              <span className="score-info">
                <span>♩ = {bpm}</span>
                <span className="sep">·</span>
                <span>{currentKeyName}</span>
              </span>
            ) : null}
            {!editing && (
              <div className="score-actions">
                <div className="btn-group desk-only">
                <button
                  type="button"
                  className="toggle"
                  onClick={undo}
                  disabled={undoRef.current.length === 0 || hist < 0}
                  title={tr("復原上一步（⌘Z 或 Ctrl+Z）")}
                >
                  {tr("復原")}
                </button>
                <button
                  type="button"
                  className="toggle"
                  onClick={redo}
                  disabled={redoRef.current.length === 0 || hist < 0}
                  title={tr("重做（⌘⇧Z、Ctrl+Shift+Z 或 Ctrl+Y）")}
                >
                  {tr("重做")}
                </button>
                <button className="toggle" onClick={openPatch} disabled={importing !== null} title={tr("匯入幾頁，取代一段或插入")}>
                  {tr("用匯入修正")}
                </button>
                </div>
                <div className="btn-group">
                <button
                  className={hearClick ? 'toggle on' : 'toggle'}
                  aria-pressed={hearClick}
                  onClick={() => setHear(!hearClick)}
                  title={hearClick ? tr("點音符時發出聲音（再按一下關閉）") : tr("點音符時發出聲音")}
                >
                  {tr("點擊發聲")}
                </button>
                <button
                  type="button"
                  className={evenDynamics ? 'toggle on' : 'toggle'}
                  aria-pressed={evenDynamics}
                  onClick={() => setEvenDynamics(!evenDynamics)}
                  title={tr("不管 pp、ff 這些記號，每個音一樣大聲")}
                >
                  {tr("忽略強弱")}
                </button>
                </div>
                <button className="toggle edit-toggle desk-only" onClick={startEditing} title={tr("在譜上直接輸入與修改音符")}>
                  {tr("✎ 編輯")}
                </button>
                <ScoreToolsMenu
                  canUndo={undoRef.current.length > 0 && hist >= 0}
                  canRedo={redoRef.current.length > 0 && hist >= 0}
                  importing={importing !== null}
                  canDelete={activeRange !== null}
                  onUndo={undo}
                  onRedo={redo}
                  onPatch={openPatch}
                  onEdit={startEditing}
                  onDelete={cutMeasures}
                  onMetronome={() => setMetroOpen(true)}
                />
              </div>
            )}
            {editing && (
              <EditToolbar
                edit={edit}
                inputDur={selIsNote ? (E.durationOf(env, curSel) ?? inputDur) : inputDur}
                decorations={E.decorations(env, curSel)}
                status={
                  curSel
                    ? tr("{p0} · 第 {measureOf} 小節{p2}", { p0: score.voices[curSel.voice]?.name ?? '', measureOf: E.measureOf(env, curSel), p2: pending?.at === curSel.at && pending.voice === curSel.voice
                          ? tr(" · 新的音：按數字決定音高")
                          : curSel.after
                            ? tr(" · 最後面：按數字繼續往後寫")
                            : '' })
                    : tr("點一個音來修改，或按「＋」在最後面新增")
                }
                canUndo={undoRef.current.length > 0}
                canRedo={redoRef.current.length > 0}
                drums={selDrums}
                keyLabel={
                  // Digits are scale degrees of the part as written, so name the key the
                  // selected voice reads in (a B♭ trumpet in a C-major piece reads D major).
                  selKey && curSel
                    ? keyName(selKey.pc + score.transpose + (parsed.writtenOffsets[curSel.voice] ?? 0), selKey.minor)
                    : currentKeyName
                }
                fixedDo={solfege === 'fixed'}
                onFixedDo={(on) => setSolfege(on ? 'fixed' : 'movable')}
                voiceName={curSel && score.voices.length > 1 ? score.voices[curSel.voice]?.name : undefined}
                keyHere={selDrums ? undefined : keyHere}
                onInfo={() => setInfoOpen(true)}
                onDone={() => setEditing(false)}
              />
            )}
          </div>
          {/* Floating zoom control, bottom-right of the score. */}
          <div className="zoom floating" role="group" aria-label={tr("縮放")}>
            <button onClick={() => setZoom((z) => stepZoom(z, -1))} disabled={zoom <= ZOOM_STEPS[0]} aria-label={tr("縮小")} title={tr("縮小")}>
              −
            </button>
            <button className="zoom-level" onClick={() => setZoom(1)} title={tr("回到 100%")}>
              {Math.round(zoom * 100)}%
            </button>
            <button
              onClick={() => setZoom((z) => stepZoom(z, 1))}
              disabled={zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]}
              aria-label={tr("放大")}
              title={tr("放大")}
            >
              +
            </button>
          </div>
          {/* abcjs rewrites the style of the element it renders into, so zoom goes on a wrapper. */}
          <div
            ref={scoreWrapRef}
            className="score"
            style={
              layout === 'auto'
                ? // "Fit the screen" fills the pane up to the chosen page width: a line
                  // holds as many measures as there is room for, and only gets fewer
                  // once the window itself is narrower than that.
                  { width: '100%', maxWidth: PAGE_MAX_WIDTH[pageWidth] }
                : { width: `${zoom * (narrow ? 1 : PANE_FRACTION_AT_100) * 100}%` }
            }
          >
            {partVoices != null && partVoices.length > 0 && (
              <p className="part-mark">
                {(partId && scoreParts.find((p) => p.id === partId)?.name) ||
                  partVoices.map((i) => score.voices[i]?.name).filter(Boolean).join(' + ')}
              </p>
            )}
            <div
              ref={scoreRef}
              className={editing ? 'editing-meta' : undefined}
              onClick={(e) => {
                if (editing && (e.target as Element).closest('.abcjs-meta-top')) setInfoOpen(true);
              }}
            />
            {pickedLive.length > 0 && selEls.length > 0 && scoreWrapRef.current && (
              <NotePopover
                key="picked"
                target={selEls}
                container={scoreWrapRef.current}
                lyrics={null}
                lyricUsed={[]}
                onLyric={() => {}}
                onRemoveLyricLine={() => {}}
                onOctave={edit.octave}
                onSemitone={edit.semitone}
              />
            )}
            {editing && !pickedLive.length && selIsNote && curSel && selEls.length > 0 && scoreWrapRef.current && (
              <NotePopover
                key={`${curSel.voice}:${curSel.at}`}
                target={selEls}
                container={scoreWrapRef.current}
                lyrics={E.lyricsOf(ev, curSel, E.lyricLineCount(ev.src))}
                onLyric={(text, verse) => apply(E.setLyric(ev, curSel, text, verse))}
                lyricUsed={Array.from({ length: E.lyricLineCount(ev.src) }, (_, v) => E.lyricLineUsed(ev.src, v))}
                onRemoveLyricLine={(verse) => apply(E.removeLyricLine(ev, curSel, verse))}
                marks={E.marksOf(ev, curSel)}
                onRemoveMark={(n) => apply(E.removeMark(ev, curSel, n))}
                lines={E.slurOf(ev, curSel)}
                onRemoveSlur={(side) => apply(E.removeSlur(ev, curSel, side))}
                onRemoveTie={() => apply(E.toggleTie(ev, curSel))}
                onOctave={edit.octave}
                onSemitone={edit.semitone}
              />
            )}
          </div>
          {partVoices != null && partVoices.length === 0 && <p className="part-empty">{tr("沒有選擇聲部。")}</p>}
        </section>
        {editing && !selDrums && (
          <PianoKeys
            active={E.pitchesOf(env, curSel).map((p) => E.midiOf(p.d, p.alter) + score.transpose)}
            onKey={edit.piano}
          />
        )}
        </div>
        {modulesOpen && (
          <ModuleRail
            modules={modules}
            totalMeasures={totalMeasures}
            mode={patchMode}
            onMode={setPatchMode}
            from={patchFrom}
            onFrom={setPatchFrom}
            to={patchTo}
            onTo={setPatchTo}
            where={insertWhere}
            onWhere={setInsertWhere}
            before={insertBefore}
            onBefore={setInsertBefore}
            files={patchFiles}
            hot={patchHot}
            importing={importing !== null}
            onBrowse={() => patchInputRef.current?.click()}
            onAddFiles={addPatchFiles}
            onHot={setPatchHot}
            onMoveFile={movePatchFile}
            onRemoveFile={(index) => setPatchFiles((cur) => cur.filter((_, j) => j !== index))}
            onStart={beginPatch}
            draft={moduleDraft}
            onDraft={setModuleDraft}
            onCommitName={commitModuleName}
            onCancelName={cancelModuleName}
            onUse={beginModule}
            onDrop={dropModule}
            onClose={closePatch}
          />
        )}
      </main>

      {shareMenu && (
        <ShareMenu
          at={shareMenu}
          expiry={shareExpiry}
          onExpiry={setShareExpiry}
          busy={sharing}
          link={lastLink && lastLink.src === src && lastLink.expiry === shareExpiry ? lastLink : null}
          closesNote={(l) => (l.expiresAt !== null ? tr("{p0} 前有效", { p0: formatExpiry(l.expiresAt) }) : tr("不會過期（短網址服務現在用不了）"))}
          onCopy={() => void copyShare()}
          onQr={() => void showQr()}
          onClose={() => setShareMenu(null)}
        />
      )}
      {qrLink && (
        <QrDialog
          url={qrLink.url}
          title={score.title || 'Legato'}
          note={qrLink.expiresAt !== null ? tr("{p0} 前有效", { p0: formatExpiry(qrLink.expiresAt) }) : tr("不會過期")}
          fileName={fileTitle(src)}
          onClose={() => setQrLink(null)}
        />
      )}
      {voiceMenu && score.voices[voiceMenu.voice] && (
        <VoiceMenu
          key={`${voiceMenu.voice}:${score.voices[voiceMenu.voice].name}`}
          at={{ left: voiceMenu.left, top: voiceMenu.top }}
          name={score.voices[voiceMenu.voice].name}
          instrument={score.voices[voiceMenu.voice].instrument}
          solo={(practice[voiceMenu.voice] ?? DEFAULT_PRACTICE).solo}
          muted={(practice[voiceMenu.voice] ?? DEFAULT_PRACTICE).muted}
          canDelete={score.voices.length > 1}
          onDuplicate={() => {
            const i = voiceMenu.voice;
            const base = score.voices[i].name.replace(/\s+\d+$/, '');
            const names = new Set(score.voices.map((v) => v.name));
            let n = 2;
            while (names.has(`${base} ${n}`)) n++;
            const name = `${base} ${n}`;
            const next = duplicateVoice(src, i, name);
            // Select the copy's first note so editing can start right away.
            const parsedNext = parseLegato(next);
            const first = E.voiceTokens(parsedNext, i + 1, E.contextOf(parsedNext)).find(E.isMusic);
            apply({ src: next, sel: first ? { voice: i + 1, at: first.abs } : null });
            setPractice((prev) => {
              const rows = withRows(prev);
              rows.splice(i + 1, 0, rows[i] ?? DEFAULT_PRACTICE);
              return rows;
            });
            setVoiceMenu(null);
            setToast(tr("已複製成「{name}」{p1}", { name: name, p1: editing ? '' : tr("，按「編輯」就能修改") }));
          }}
          canUp={voiceMenu.voice > 0}
          canDown={voiceMenu.voice < score.voices.length - 1}
          onMove={(dir) => {
            const i = voiceMenu.voice;
            const j = i + dir;
            apply({ src: moveVoice(src, i, dir), sel: null });
            setPractice((prev) => {
              const rows = withRows(prev);
              [rows[i], rows[j]] = [rows[j], rows[i]];
              return rows;
            });
            // Follow the voice to its new place on the score.
            requestAnimationFrame(() => {
              const listed = partVoicesRef.current;
              const svgAt = listed ? listed.indexOf(j) : j;
              const el = svgAt < 0 ? null : scoreRef.current?.querySelector(`.abcjs-voice-name.abcjs-v${svgAt}`);
              const r = el?.getBoundingClientRect();
              setVoiceMenu(r ? { voice: j, left: r.left, top: r.bottom + 6 } : { ...voiceMenu, voice: j });
            });
          }}
          onRename={(name) => apply({ src: renameVoice(src, voiceMenu.voice, name), sel: curSel })}
          onInstrument={(id) => pickInstrument(voiceMenu.voice, id)}
          transposition={score.voices[voiceMenu.voice].transposition}
          onTransposition={(id) => pickTransposition(voiceMenu.voice, id)}
          onSolo={() => updatePractice(voiceMenu.voice, { solo: !(practice[voiceMenu.voice] ?? DEFAULT_PRACTICE).solo })}
          onMute={() => updatePractice(voiceMenu.voice, { muted: !(practice[voiceMenu.voice] ?? DEFAULT_PRACTICE).muted })}
          onDelete={() => {
            deleteVoice(voiceMenu.voice);
            setVoiceMenu(null);
          }}
          onClose={() => setVoiceMenu(null)}
        />
      )}

      <LibraryDrawer open={libraryOpen} onClose={() => setLibraryOpen(false)} lib={lib}
        setLib={setLib}
        onImport={(f) => void onImport(f)}
        importing={importing !== null}
        onExport={(doc) => {
          setLibraryOpen(false);
          setExportOther(doc.id === lib.current.scoreId ? null : doc);
          setExportOpen(true);
        }}
      />

      <MetronomeDialog
        open={metroOpen}
        onClose={() => setMetroOpen(false)}
        bpm={metroBpm}
        beats={metroBeats}
        running={metroSolo}
        measure={metroSolo ? place?.measure ?? null : null}
        beat={metroSolo ? place?.beat ?? null : null}
        scoreBpm={bpm}
        scoreBeats={beatsPerBar(score.meter)}
        onBpm={(n) => setMetroBpm(Math.min(300, Math.max(30, Math.round(n))))}
        onBeats={(n) => setMetroBeats(Math.min(12, Math.max(1, Math.round(n) || 1)))}
        onToggle={toggleSolo}
        onUseScore={() => {
          setMetroBpm(Math.min(300, Math.max(30, bpm)));
          setMetroBeats(beatsPerBar(score.meter));
        }}
      />

      <ExternalAi
        open={externalOpen}
        onClose={() => setExternalOpen(false)}
        onCreate={(text, message) => {
          keepModule(text);
          setLib((l) => actions.addScore(l, l.current.projectId, text));
          setToast(tr(message));
        }}
      />

      {dragging && (
        <div className="drop-zone" aria-hidden>
          <div className="drop-card">
            <strong>{tr("放開就匯入")}</strong>
            <span>{tr("MusicXML、ABC、Legato 文字檔、PDF 或照片")}</span>
          </div>
        </div>
      )}

      {importing && (
        <div className="busy" role="status">
          <span className="spinner" aria-hidden />
          {importProgress
            ? `《${importing}》${importProgress}`
            : tr("正在辨識《{importing}》，通常需要 1 到 3 分鐘…", { importing: importing })}
          <button className="ghost small" onClick={() => importAbortRef.current?.abort()}>
            {tr("取消")}
          </button>
        </div>
      )}

      <Drawer side="right" open={settingsOpen} onClose={() => setSettingsOpen(false)} title={tr("設定")}>
        <div className="settings-tabs" role="tablist" aria-label={tr("設定分類")}>
          {SETTINGS_TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={settingsTab === t.id}
              className={settingsTab === t.id ? 'on' : ''}
              onClick={() => pickSettingsTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        {settingsTab === 'practice' && (
          <>
          <section className="setting-group">
            <h3>{tr("速度")}</h3>
            <div className="tempo">
              <button onClick={() => commitBpm(bpm - 4)} aria-label={tr("慢一點")}>−</button>
              <label>
                <span className="tempo-note">♩ =</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={MIN_BPM}
                  max={MAX_BPM}
                  value={bpmDraft ?? String(bpm)}
                  onChange={(e) => setBpmDraft(e.target.value)}
                  onBlur={() => bpmDraft !== null && commitBpm(Number(bpmDraft))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                    if (e.key === 'Escape') setBpmDraft(null);
                  }}
                  aria-label={tr("練習速度（每分鐘四分音符數）")}
                />
              </label>
              <button onClick={() => commitBpm(bpm + 4)} aria-label={tr("快一點")}>+</button>
              {bpmOverride !== null && (
                <button className="link" onClick={() => setBpmOverride(null)}>
                  {tr("原速")} {score.tempo}
                </button>
              )}
            </div>
            <p className="setting-note">{tr("只影響練習播放，不會改到譜上的速度。節拍器有自己的速度。")}</p>
          </section>

          <section className="setting-group">
            <h3>{tr("調性")}</h3>
            <div className="transpose">
              <button onClick={() => transposeBy(-1)} aria-label={tr("降半音")}>♭</button>
              {origKey ? (
                <select
                  value={(((origKey.pc + score.transpose) % 12) + 12) % 12}
                  onChange={(e) => pickKey(Number(e.target.value))}
                  aria-label={tr("選擇調性")}
                >
                  {keyOptions(origKey.minor).map((k) => (
                    <option key={k.pc} value={k.pc}>
                      {k.label}
                      {k.pc === origKey.pc ? tr("（原調）") : ''}
                    </option>
                  ))}
                </select>
              ) : (
                <span>{score.key}</span>
              )}
              <button onClick={() => transposeBy(1)} aria-label={tr("升半音")}>♯</button>
              {score.transpose !== 0 && (
                <small title={tr("跟原調相差的半音數")}>
                  {score.transpose > 0 ? '+' : ''}
                  {score.transpose}
                </small>
              )}
            </div>
            <p className="setting-note">{tr("轉調會寫進譜裡（transpose），分享出去的連結也會是新的調。")}</p>
          </section>

          <section className="setting-group">
            <h3>{tr("大小聲")}</h3>
            <button
              type="button"
              className={evenDynamics ? 'toggle on' : 'toggle'}
              aria-pressed={evenDynamics}
              onClick={() => setEvenDynamics(!evenDynamics)}
            >
              {tr("忽略強弱記號")}
            </button>
            <p className="setting-note">{tr("打開後 pp、ff、fp 這些記號都不管，每個音一樣大聲，比較好跟自己的聲部。譜上方也有同一個按鈕。")}</p>
          </section>

          <section className="setting-group">
            <h3>{tr("點音符")}</h3>
            <button
              type="button"
              className={hearClick ? 'toggle on' : 'toggle'}
              aria-pressed={hearClick}
              onClick={() => setHear(!hearClick)}
              title={hearClick ? tr("點音符時發出聲音（再按一下關閉）") : tr("點音符時發出聲音")}
            >
              {tr("點擊發聲")}
            </button>
          </section>

          </>
        )}

        {settingsTab === 'voices' && (
          <>
          {score.voices.length > 1 && (
            <section className="setting-group">
              <h3>{tr("分部譜")}</h3>
              <p className="setting-note">{tr("點開勾選。勾到的聲部會變成上面的標籤，譜和播放都只留這些。")}</p>
              <PartMenu
                voices={score.voices.map((v) => v.name)}
                parts={scoreParts}
                activeId={partVoices ? partId : null}
                picked={partVoices}
                onAll={() => choosePart(null)}
                onNone={() => chooseVoices([])}
                onSaved={choosePart}
                onToggle={togglePartVoice}
                onSave={(label) => {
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
                }}
                onDelete={(id) => {
                  setPartStore((prev) => {
                    const next = { ...prev, [scoreId]: (prev[scoreId] ?? []).filter((p) => p.id !== id) };
                    savePartStore(next);
                    return next;
                  });
                  if (partId === id) choosePart(null);
                }}
              />
            </section>
          )}

          <section className="setting-group">
            <div className="group-head">
              <h3>{tr("聲部")}</h3>
              <button className="link" onClick={resetMix}>{tr("音量全部還原")}</button>
            </div>
            {hasTransposing && (
              <label className="check">
                <input type="checkbox" checked={concert} onChange={(e) => setConcert(e.target.checked)} />
                {tr("譜面顯示實際音高（指揮總譜）")}
              </label>
            )}
            {score.voices.map((v, i) => {
              const p = practice[i] ?? DEFAULT_PRACTICE;
              return (
                <div className="voice-card" key={i}>
                  <div className="voice-head">
                    <div className="voice-name">{v.name}</div>
                    {score.voices.length > 1 && (
                      <button
                        className={confirmVoice === i ? 'link-danger confirm' : 'link-danger'}
                        onClick={() => (confirmVoice === i ? deleteVoice(i) : setConfirmVoice(i))}
                        onBlur={() => setConfirmVoice((c) => (c === i ? null : c))}
                        title={tr("刪除這個聲部（可以復原）")}
                      >
                        {confirmVoice === i ? tr("確定刪除？") : tr("刪除聲部")}
                      </button>
                    )}
                  </div>
                  <div className="voice-fields">
                    <label>
                      {tr("樂器")}
                      <select value={v.instrument} onChange={(e) => pickInstrument(i, e.target.value)}>
                        {instrumentGroups().map(([group, list]) => (
                          <optgroup key={group} label={group}>
                            {list.map((inst) => (
                              <option key={inst.id} value={inst.id}>{inst.label}</option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    </label>
                    <label>
                      {tr("樂器調")}
                      <select value={v.transposition} onChange={(e) => pickTransposition(i, e.target.value)}>
                        {TRANSPOSITIONS.map((t) => (
                          <option key={t.id} value={t.id}>{t.label}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="voice-mix">
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={p.volume}
                      onChange={(e) => updatePractice(i, { volume: Number(e.target.value) })}
                      aria-label={tr("{name} 音量", { name: v.name })}
                    />
                    <button
                      className={p.solo ? 'toggle on' : 'toggle'}
                      onClick={() => updatePractice(i, { solo: !p.solo })}
                      title={tr("只聽這個聲部，其他聲部先關掉（可以同時選好幾部）")}
                    >
                      {tr("只聽這部")}
                    </button>
                    <button
                      className={p.muted ? 'toggle on' : 'toggle'}
                      onClick={() => updatePractice(i, { muted: !p.muted })}
                      title={tr("關掉這個聲部")}
                    >
                      {tr("靜音")}
                    </button>
                    <button className="toggle" onClick={() => focusVoice(i)} title={tr("這個聲部大聲，其他聲部變小聲")}>
                      {tr("加強這部")}
                    </button>
                  </div>
                </div>
              );
            })}
          </section>

          </>
        )}

        {settingsTab === 'layout' && (
          <>
          <section className="setting-group">
            <h3>{tr("語言")}</h3>
            <div className="segmented" role="group" aria-label={tr("語言")}>
              <button className={lang === 'zh' ? 'on' : ''} aria-pressed={lang === 'zh'} onClick={() => setLang('zh')}>
                中文
              </button>
              <button className={lang === 'en' ? 'on' : ''} aria-pressed={lang === 'en'} onClick={() => setLang('en')}>
                English
              </button>
            </div>
            <h3>{tr("外觀")}</h3>
            <div className="segmented" role="group" aria-label={tr("外觀")}>
              {THEME_OPTIONS.map((o) => (
                <button
                  key={o.id}
                  className={theme === o.id ? 'on' : ''}
                  aria-pressed={theme === o.id}
                  onClick={() => setTheme(o.id)}
                >
                  {o.label}
                </button>
              ))}
            </div>
            <p className="setting-note">{tr("「自動」會跟著系統的深色／淺色設定。")}</p>
          </section>

          <section className="setting-group">
            <h3>{tr("小節數")}</h3>
            <div className="segmented" role="group" aria-label={tr("小節數")}>
              {BAR_OPTIONS.map((o) => (
                <button
                  key={o.id}
                  className={barNumbers === o.id ? 'on' : ''}
                  aria-pressed={barNumbers === o.id}
                  onClick={() => setBarNumbers(o.id)}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </section>

          <section className="setting-group">
            <h3>{tr("每行幾小節")}</h3>
            <div className="segmented" role="group" aria-label={tr("每行幾小節")}>
              {(
                [
                  { id: 'auto', label: tr("自動"), on: layout === 'auto', pick: (): Layout => 'auto' },
                  {
                    id: 'fixed',
                    label: tr("固定"),
                    on: typeof layout === 'number',
                    pick: (): Layout => (typeof layout === 'number' ? layout : 4),
                  },
                  { id: 'source', label: tr("照原始文字"), on: layout === 'source', pick: (): Layout => 'source' },
                ] as const
              ).map((o) => (
                <button key={o.id} className={o.on ? 'on' : ''} aria-pressed={o.on} onClick={() => setLayout(o.pick())}>
                  {o.label}
                </button>
              ))}
            </div>
            {typeof layout === 'number' && (
              <div className="segmented small layout-counts" role="group" aria-label={tr("每行小節數")}>
                {LAYOUT_COUNTS.map((n) => (
                  <button key={n} className={layout === n ? 'on' : ''} aria-pressed={layout === n} onClick={() => setLayout(n)}>
                    {n}
                  </button>
                ))}
              </div>
            )}
            {layout === 'auto' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10, fontSize: 13, color: 'var(--muted)' }}>
                {tr("版面寬度")}
                <div className="segmented small" role="group" aria-label={tr("版面寬度")}>
                  {(
                    [
                      { id: 'center', label: tr("置中") },
                      { id: 'full', label: tr("全寬") },
                    ] as const
                  ).map((o) => (
                    <button
                      key={o.id}
                      className={pageWidth === o.id ? 'on' : ''}
                      aria-pressed={pageWidth === o.id}
                      onClick={() => setPageWidth(o.id)}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <p className="setting-note">
              {layout === 'auto'
                ? pageWidth === 'center'
                  ? tr("依螢幕寬度自動排，譜集中在中間比較好讀；想一行多放幾小節可以選「全寬」。")
                  : tr("依螢幕寬度自動排，用滿整個視窗，一行放得下最多小節。")
                : layout === 'source'
                  ? tr("原始文字裡一行音符，就是譜上的一行。")
                  : tr("每行固定 {layout} 小節；太擠時可以縮小或改用「自動」。", { layout: layout })}
            </p>
          </section>

          </>
        )}

        {settingsTab === 'more' && (
          <>
          <div className="source-head">
            <p className="setting-note">{tr("這是這份譜的底稿。改這裡和改五線譜是同一份資料。")}</p>
            <div className="source-actions">
              <button
                type="button"
                className="toggle"
                onClick={() => {
                  void navigator.clipboard.writeText(src).then(
                    () => setToast(tr("已複製原始文字")),
                    () => setToast(tr("瀏覽器不讓我複製，請自己選取文字。")),
                  );
                }}
              >
                {tr("複製")}
              </button>
              <button
                type="button"
                className="toggle"
                onClick={() => {
                  downloadScore(src);
                  setToast(tr("已下載 Legato 檔"));
                }}
              >
                {tr("下載")}
              </button>
              <button
                type="button"
                className="toggle"
                onClick={recheckScore}
                title={tr("用最新的規則重新檢查這份譜：能自動修正的會修好，其他的重新列出來")}
              >
                {tr("↻ 重新檢查並修正")}
              </button>
            </div>
          </div>
          {warnings}
          <textarea
            className="source-box"
            value={src}
            onChange={(e) => setSrc(e.target.value)}
            spellCheck={false}
            wrap="off"
            aria-label={tr("原始文字")}
          />

          </>
        )}
      </Drawer>

      <ExportDialog
        key={exportOther?.id ?? 'current'}
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        src={exportOther?.src ?? src}
        selection={exportOther ? null : activeRange}
        tempo={exportOther ? undefined : bpm}
        onMessage={setToast}
      />

      <ScoreInfoDialog
        open={infoOpen}
        src={src}
        onClose={closeInfo}
        onSave={(next) => {
          if (next === src) return;
          // Header lines sit above every note, so the selection moves by the change in length.
          const shift = next.length - src.length;
          apply({ src: next, sel: sel && { ...sel, at: sel.at + shift } });
        }}
      />


      <div className={`modal-root ${voiceMap ? 'open' : ''}`} inert={!voiceMap}>
        <div className="modal-backdrop" onClick={() => voiceMap && keepImported(voiceMap)} />
        <div className="modal patch-dialog" role="dialog" aria-modal="true" aria-label={tr("聲部對應")}>
          <header className="modal-head">
            <div className="modal-title">
              <h2>{tr("聲部對不上")}</h2>
              <span className="modal-sub">{voiceMap ? patchWhere(voiceMap.job) : ''}</span>
            </div>
            <button className="icon" onClick={() => voiceMap && keepImported(voiceMap)} aria-label={tr("關閉")}>
              ✕
            </button>
          </header>
          <div className="modal-body">
            <p className="setting-note">{voiceMap?.reason}{tr("請選擇每個匯入聲部要接到這份譜的哪一部。")}</p>
            <div className="map-list">
              {voiceMap?.incoming.map((voice, i) => (
                <label key={`${voice.name}:${i}`} className="map-row">
                  <span>
                    {voice.name}
                    <small>{clefLabel(voice.clef)}</small>
                  </span>
                  <select
                    value={voiceMap.mapping[i]}
                    aria-label={tr("{name} 對到哪個聲部", { name: voice.name })}
                    onChange={(e) => {
                      const target = Number(e.target.value);
                      setVoiceMap((cur) => {
                        if (!cur) return cur;
                        const mapping = cur.mapping.slice();
                        if (target >= 0) {
                          const other = mapping.indexOf(target);
                          if (other >= 0 && other !== i) mapping[other] = -1;
                        }
                        mapping[i] = target;
                        return { ...cur, mapping };
                      });
                    }}
                  >
                    <option value={-1}>{tr("不使用")}</option>
                    {voiceMap.base.map((part, j) => (
                      <option key={j} value={j}>
                        {part.name}（{clefLabel(part.clef)}）
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            <p className="setting-note">{tr("沒對到的聲部維持原樣。小節數不一樣時，會用休止符補齊或截掉，讓各聲部仍然對齊。")}</p>
          </div>
          <footer className="modal-foot">
            <button type="button" className="ghost" onClick={() => voiceMap && keepImported(voiceMap)}>
              {tr("另存新譜")}
            </button>
            <button type="button" onClick={applyVoiceMap} disabled={!voiceMap?.mapping.some((n) => n >= 0)}>
              {tr("照這個對應修正")}
            </button>
          </footer>
        </div>
      </div>

      <div className={`modal-root ${routeFile || routePatch ? 'open' : ''}`} inert={!routeFile && !routePatch}>
        <div
          className="modal-backdrop"
          onClick={() => {
            patchRef.current = null;
            setRouteFile(null);
            setRoutePatch(null);
          }}
        />
        <div className="modal route-dialog" role="dialog" aria-modal="true" aria-label={tr("選擇辨識方式")}>
          <header className="modal-head">
            <div className="modal-title">
              <h2>{(routePatch?.filter(isScoreImage).length ?? 0) > 1 ? tr("這些照片要怎麼辨識？") : tr("這張圖要怎麼辨識？")}</h2>
              <span className="modal-sub">
                {routePatch
                  ? tr("{length} 張照片", { length: routePatch.filter(isScoreImage).length })
                  : routeFile?.name}
              </span>
            </div>
            <button
              className="icon"
              onClick={() => {
                patchRef.current = null;
                setRouteFile(null);
                setRoutePatch(null);
              }}
              aria-label={tr("關閉")}
            >
              ✕
            </button>
          </header>
          <div className="modal-body route-choices">
            <button className="route-choice" onClick={() => chooseRoute('omr')}>
              <strong>{tr("自動辨識")}</strong>
              <span>{tr("掃描檔、樂譜軟體輸出的圖、清楚的截圖，或正面平拍、光線均勻的照片")}</span>
            </button>
            <button className="route-choice" onClick={() => chooseRoute('ai')}>
              <strong>{tr("AI 轉換")}</strong>
              <span>{tr("隨手拍的照片：有點歪、有陰影、紙張彎曲也比較能處理")}</span>
            </button>
          </div>
        </div>
      </div>

      {shareChoice && (
        <div className="modal-root open">
          <div className="modal-backdrop" onClick={() => setShareChoice(null)} />
          <div className="modal share-choice" role="dialog" aria-modal="true" aria-label={tr("收到分享的譜")}>
            <header className="modal-head">
              <div className="modal-title">
                <h2>{tr("你的譜庫已經有「{title}」", { title: shareChoice.match.title })}</h2>
              </div>
              <button className="icon" onClick={() => setShareChoice(null)} aria-label={tr("關閉")}>
                ✕
              </button>
            </header>
            <div className="modal-body">
              <p>{tr("分享的版本和你譜庫裡的不一樣（可能你改過，或對方更新了）。要怎麼處理？")}</p>
              <div className="share-choice-actions">
                <button
                  className="primary"
                  onClick={() => {
                    const { src: shared, match } = shareChoice;
                    const title = tr("{title}（分享的版本）", { title: match.title });
                    const copy = shared.replace(/^#\s+.+$/m, `# ${title}`);
                    setLib((l) => actions.addScore(l, match.projectId, copy));
                    setShareChoice(null);
                    setToast(tr("已另存為「{title}」，你原本的譜沒有動", { title }));
                  }}
                >
                  {tr("另存一份新的")}
                </button>
                <button
                  onClick={() => {
                    const { match } = shareChoice;
                    setLib((l) => actions.open(l, match.projectId, match.scoreId));
                    setShareChoice(null);
                  }}
                >
                  {tr("打開我原本的，不用分享的")}
                </button>
                <button
                  className="danger"
                  onClick={() => {
                    const { src: shared, match } = shareChoice;
                    setLib((l) => actions.replaceScore(l, match.projectId, match.scoreId, shared));
                    setShareChoice(null);
                    setToast(tr("已換成分享的版本"));
                  }}
                >
                  {tr("換成分享的版本（我原本的修改會不見）")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className={`modal-root ${notesOpen ? 'open' : ''}`} inert={!notesOpen}>
        <div className="modal-backdrop" onClick={() => setNotesOpen(false)} />
        <div className="modal notes-dialog" role="dialog" aria-modal="true" aria-label={tr("提醒")}>
          <header className="modal-head">
            <div className="modal-title">
              <h2>{tr("提醒")}</h2>
              <span className="modal-sub">{title}</span>
            </div>
            <button className="icon" onClick={() => setNotesOpen(false)} aria-label={tr("關閉")}>
              ✕
            </button>
          </header>
          <div className="modal-body">
            {warnCount ? (
              <ul className="notes-list">
                {notes.map((n) =>
                  notePlace(n, score.voices.map((v) => v.name)) ? (
                    <li key={`n:${n}`} className="note-item">
                      <button className="note-link" onClick={() => goToNote(n)} title={tr("捲到譜上這個地方")}>
                        {n}
                      </button>
                      {isBeatNote(n) && (
                        <button
                          className="note-fix"
                          onClick={() => fixNote(n)}
                          title={tr("把這一小節的節奏調整成剛好一小節，後面的小節就會對齊")}
                        >
                          {tr("調整成剛好一小節")}
                        </button>
                      )}
                    </li>
                  ) : (
                    <li key={`n:${n}`}>{n}</li>
                  ),
                )}
                {parsed.errors.map((e) => (
                  <li key={`e:${e}`} className="error">
                    {e}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="setting-note">{tr("這份譜沒有提醒。")}</p>
            )}
            {notes.length > 0 && (
              <p className="setting-note">{tr("匯入時留下的提醒，寫在原始文字最上面（「//」開頭的幾行）。看過就可以刪掉。")}</p>
            )}
          </div>
          {notes.length > 0 && (
            <footer className="modal-foot">
              <span />
              <button onClick={recheckScore} title={tr("用最新的規則重新檢查這份譜：能自動修正的會修好，其他的重新列出來")}>
                {tr("↻ 重新檢查並修正")}
              </button>
              {notes.filter(isBeatNote).length > 1 && (
                <button
                  className="primary"
                  onClick={fixAllNotes}
                  title={tr("拍數不對的小節全部調整成剛好一小節；其他提醒要對照原譜，會留著")}
                >
                  {tr("拍數全部修正（{n} 個）", { n: notes.filter(isBeatNote).length })}
                </button>
              )}
              <button
                onClick={() => {
                  setSrc(dropHeaderNotes(src));
                  setNotesOpen(false);
                }}
              >
                {tr("刪除這些提醒")}
              </button>
            </footer>
          )}
        </div>
      </div>

      {toast && (
        <div className={toastAction?.for === toast ? 'toast with-action' : 'toast'} role="status">
          <span>{toast}</span>
          {toastAction?.for === toast && (
            <button
              onClick={() => {
                toastAction.run();
                setToast('');
              }}
            >
              {toastAction.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
