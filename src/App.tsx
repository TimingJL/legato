import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type TuneObject } from 'abcjs';
import { duplicateVoice, moveVoice, parseLegato, renameVoice, toAbc, type BarNumbers } from './legato/format';
import { isDrums } from './legato/drums';
import { type VoiceMix } from './legato/player';
import './components/SettingsTabs.css';
import { keyName, parseKey } from './legato/keys';
import { actions, currentScore, loadLibrary, scoreTitle, type Library } from './legato/library';
import { measureCount, measureStarts } from './legato/measures';
import { beatsPerBar, placeAt } from './legato/metronome';
import { loadTheme, systemPrefersDark, type ThemeChoice } from './legato/theme';
import * as E from './legato/edit';
import './App.css';
import {
  DEFAULT_PRACTICE,
  DEFAULT_STAFFWIDTH,
  PAGE_WIDTH_KEY,
  initialBars,
  initialLayout,
  initialPageWidth,
  initialZoom,
  type Layout,
  type PageWidth,
} from './app/preferences';
import { dropHeaderNotes, headerNotes } from './app/headerNotes';
import { useHistory } from './app/history';
import { useImportSession } from './app/useImportSession';
import { useShareLink } from './app/useShareLink';
import { scoreFixes } from './app/scoreFixes';
import { createStaffEdit } from './app/staffEdit';
import { useEditOverlay } from './app/useEditOverlay';
import { useLibrary } from './app/useLibrary';
import { useParts } from './app/useParts';
import { usePractice } from './app/usePractice';
import { useScoreChrome } from './app/useScoreChrome';
import { useScoreDraw } from './app/useScoreDraw';
import { useScoreKeys } from './app/useScoreKeys';
import { useScorePointer } from './app/useScorePointer';
import { useTransport } from './app/useTransport';
import { useMediaQuery, useStoredChoice } from './app/hooks';
import { toast } from './app/uiStore';
import { t as tr } from './i18n';
import { formatExpiry } from './legato/shareExpiry';
import { fileTitle } from './legato/download';
import { VoiceMenu } from './components/VoiceMenu';
import { ExternalAi } from './components/ExternalAi';
import { ExportDialog } from './components/ExportDialog';
import { ShareMenu } from './components/ShareMenu';
import { QrDialog } from './components/QrDialog';
import { ModuleRail } from './components/ModuleRail';
import { MetronomeDialog } from './components/MetronomeDialog';
import { LibraryDrawer } from './components/LibraryDrawer';
import { ScorePane } from './components/ScorePane';
import { SettingsDrawer } from './components/SettingsDrawer';
import { Toast } from './components/Toast';
import { ScoreInfoDialog } from './components/ScoreInfoDialog';
import { TopBar } from './components/TopBar';
import { VoiceMapDialog } from './components/dialogs/VoiceMapDialog';
import { RouteDialog } from './components/dialogs/RouteDialog';
import { ShareChoiceDialog } from './components/dialogs/ShareChoiceDialog';
import { NotesDialog } from './components/dialogs/NotesDialog';
import { PlayheadProvider } from './app/playhead';

function initialLibrary(): Library {
  return loadLibrary();
}

export default function App() {
  const [lib, setLib] = useState<Library>(initialLibrary);
  const [concert, setConcert] = useState(false);
  const [barNumbers, setBarNumbers] = useState<BarNumbers>(initialBars);
  const [layout, setLayout] = useState<Layout>(initialLayout);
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
  const [tune, setTune] = useState<TuneObject | null>(null);
  // Editing on the staff: on/off, the selected note, and the length new notes get.
  const [editing, setEditing] = useState(false);
  // Phones: 100% fills the screen width (half of a phone is too small to tap notes).
  const narrow = useMediaQuery('(max-width: 700px)');
  const [sel, setSel] = useState<E.Sel | null>(null);
  // A note added with "+" that has no pitch yet (a rest drawn dashed until a digit fills it).
  const [pending, setPending] = useState<E.Sel | null>(null);
  // Voice waiting for a second click to confirm deletion (settings drawer).
  // Menu opened by clicking a voice name on the score.
  const [voiceMenu, setVoiceMenu] = useState<{ voice: number; left: number; top: number } | null>(null);
  const [inputDur, setInputDur] = useState(1 / 4);
  const { actions: history, canUndo, canRedo } = useHistory<{ src: string; sel: E.Sel | null }>();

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

  // Digit keys: fixed notes (1 = C … 7 = B) or degrees of the key (簡譜 movable do).
  const [solfege, setSolfege] = useStoredChoice('legato:solfege', ['fixed', 'movable'], 'fixed');
  const setSrc = useCallback(
    (next: string | ((s: string) => string)) =>
      setLib((l) =>
        actions.updateCurrentSrc(l, typeof next === 'function' ? next(currentScore(l).src) : next),
      ),
    [],
  );

  const share = useShareLink(src);
  const {
    copyShare,
    lastLink,
    qrLink,
    setQrLink,
    setShareExpiry,
    setShareMenu,
    shareExpiry,
    shareMenu,
    sharing,
    showQr,
  } = share;

  const parsed = useMemo(() => parseLegato(src, { concert, barNumbers }), [src, concert, barNumbers]);
  const notes = useMemo(() => headerNotes(src), [src]);
  const title = scoreTitle(src);
  useEffect(() => {
    document.title = title ? `${title} – Legato` : 'Legato';
  }, [title]);
  const { score } = parsed;
  const env: E.Env = useMemo(() => ({ src, parsed, ctx: E.contextOf(parsed) }), [src, parsed]);
  const origKey = useMemo(() => parseKey(score.key), [score.key]);
  const currentKeyName = origKey ? keyName(origKey.pc + score.transpose, origKey.minor) : score.key;

  const {
    practice,
    setPractice,
    bpm,
    bpmOverride,
    setBpmOverride,
    commitBpm,
    withRows,
    updatePractice,
    focusVoice,
    resetMix,
    pickKey,
    transposeBy,
    pickInstrument,
    pickTransposition,
  } = usePractice(score, setSrc, origKey);


  const { shareChoice, setShareChoice } = useLibrary({
    lib,
    setLib,
    theme,
    zoom,
    barNumbers,
    layout,
    setSystemDark,
  });

  const mix: VoiceMix[] = useMemo(
    () => score.voices.map((v, i) => ({ instrument: v.instrument, ...(practice[i] ?? DEFAULT_PRACTICE) })),
    [score.voices, practice],
  );

  const {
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
  } = useParts(lib, score);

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

  useScoreDraw({
    scoreRef,
    tuneRef,
    sheet,
    layout,
    editing,
    fitWidth,
    setFitWidth,
    zoom,
    transpose: score.transpose,
    setTune,
    touchAt,
    noteClicked,
    marqueeRef,
    pressRef,
    clickRef,
  });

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

  const session = useImportSession({
    projects: lib.projects,
    srcRef,
    sel,
    record: (step) => history.record(step),
    setSrc,
    setLib,
    setRange,
    totalMeasures,
    activeRange,
  });
  const {
    addPatchFiles,
    applyVoiceMap,
    beginModule,
    beginPatch,
    cancelModuleName,
    chooseRoute,
    closePatch,
    commitModuleName,
    dragging,
    dropModule,
    importAbortRef,
    importProgress,
    importing,
    insertBefore,
    insertWhere,
    keepImported,
    keepModule,
    moduleDraft,
    modules,
    modulesOpen,
    modulesOpenRef,
    movePatchFile,
    onImport,
    openPatch,
    patchFiles,
    patchFrom,
    patchHot,
    patchInputRef,
    patchMode,
    patchRef,
    patchTo,
    routeFile,
    routePatch,
    setInsertBefore,
    setInsertWhere,
    setModuleDraft,
    setPatchFiles,
    setPatchFrom,
    setPatchHot,
    setPatchMode,
    setPatchTo,
    setRouteFile,
    setRoutePatch,
    setVoiceMap,
    voiceMap,
  } = session;

  useScoreChrome({
    scoreRef,
    tune,
    activeRange,
    caret,
    editing,
    partVoicesRef,
    setVoiceMenu,
    mix,
    partVoices,
  });

  const {
    playing,
    clickOn,
    hearClick,
    setHear,
    evenDynamics,
    setEvenDynamics,
    metroSolo,
    metroBpm,
    setMetroBpm,
    metroBeats,
    setMetroBeats,
    pausedAt,
    setPausedAt,
    loading,
    follow,
    setFollow,
    playerRef,
    metroRef,
    player,
    clearHighlight,
    scrollToPlaying,
    scrollToEls,
    halt,
    stop,
    loopRef,
    play,
    pause,
    setClicks,
    toggleSolo,
  } = useTransport({
    tune,
    offsets: sheet.offsets,
    meter: score.meter,
    transpose: score.transpose,
    bpm,
    heardMix,
    mix,
    starts,
    rangeWhole,
    loopRange,
    caretWhole: caret?.whole ?? null,
    scoreRef,
    setBpmOverride,
    setPractice,
    setRange,
    setCaret,
    setSel,
    setVoiceMenu,
    history,
    scoreId,
    partStoreRef,
    setPartId,
    setCustomVoices,
    partVoices,
  });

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

  // The selection can go stale when the text is edited directly.
  const curSel = sel && E.validSel(env, sel) ? sel : null;
  useScorePointer({
    scoreRef,
    tune,
    tuneRef,
    editing,
    noteClicked,
    marqueeRef,
    pressRef,
    touchAt,
    range,
    extendNext,
    caret,
    curSel,
    picked,
    setRange,
    setCaret,
    setSel,
    setPicked,
    setExtendNext,
    clearSelection,
    loopRef,
    env,
    sheet,
  });

  // A fresh array every render would re-run the selection effect on unrelated updates.
  const pickedLive = useMemo(
    () =>
      picked.filter((s) => {
        const kind = E.kindOf(env, s);
        return E.validSel(env, s) && (kind === 'note' || kind === 'chord');
      }),
    [picked, env],
  );
  // A selected note (or chord) has its own length; a rest or the end cursor is
  // a place to type into, so the toolbar shows and sets the length for new notes.
  const selKind = curSel && !curSel.after ? E.kindOf(env, curSel) : null;
  const selIsNote = !!curSel && (selKind === 'note' || selKind === 'chord');
  // Drum parts have no key signature: edit them with a neutral key.
  const selDrums = !!curSel && isDrums(score.voices[curSel.voice]?.instrument);
  const ev: E.Env = selDrums
    ? { ...env, ctx: { ...env.ctx, key: { alters: [0, 0, 0, 0, 0, 0, 0], doLetter: 0 } } }
    : { ...env, ctx: { ...env.ctx, fixedDo: solfege === 'fixed' } };

  const { preview, apply, edit, undo, redo, editKey, deleteVoice } = createStaffEdit({
    playing,
    player,
    env,
    setPending,
    src,
    sel,
    history,
    setSrc,
    setSel,
    setPicked,
    setPractice,
    score,
    ev,
    curSel,
    inputDur,
    setInputDur,
    selDrums,
    pickedLive,
    selIsNote,
  });
  const { goToNote, fixAllNotes, recheckScore, fixNote, cutMeasures } = scoreFixes({
    apply,
    src,
    sel,
    history,
    setSrc,
    setSel,
    setCaret,
    setExtendNext,
    setRange,
    setPausedAt,
    score,
    notes,
    env,
    starts,
    activeRange,
    playing,
    halt,
    loopRef,
    scoreRef,
    partVoicesRef,
    scrollToEls,
  });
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

  useEditOverlay({
    scoreRef,
    tune,
    tuneRef,
    editing,
    curSel,
    pickedLive,
    pending,
    sheet,
    setSelEls,
    scrolledFor,
    selDrums,
    noteClicked,
    chordRef,
  });

  // Entering edit mode selects nothing, so the view stays put; typing without a
  // selection continues at the end of the first voice.
  const startEditing = () => setEditing(true);

  useScoreKeys({
    routeFile,
    routePatch,
    voiceMap,
    editing,
    editKey,
    undo,
    redo,
    pickedLive,
    edit,
    caret,
    sheet,
    env,
    tune,
    clickRef,
    hearClick,
    preview,
    activeRange,
    cutMeasures,
    playing,
    pause,
    play,
    pausedAt,
    modulesOpenRef,
    closePatch,
    setPicked,
    range,
    extendNext,
    clearSelection,
    setCaret,
  });

  const hasTransposing = score.voices.some((v) => v.transposition !== 'C');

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

  return (
    <PlayheadProvider
      active={playing || metroSolo}
      read={() =>
        playing
          ? placeAt(playerRef.current?.position() ?? 0, starts, score.meter)
          : (metroRef.current?.soloPlace() ?? null)
      }
    >
    <div className="app">
      <TopBar
        ready={!!tune}
        playing={playing}
        loading={loading}
        pausedAt={pausedAt}
        onPlayPause={() => (playing ? pause() : void play(pausedAt ?? undefined))}
        onStop={stop}
        follow={follow}
        onFollow={() => {
          if (follow && playing) return setFollow(false);
          scrollToPlaying(false);
          if (playing) setFollow(true);
        }}
        metroSolo={metroSolo}
        clickOn={clickOn}
        onClicks={setClicks}
        activeRange={activeRange}
        loopRange={loopRange}
        warnCount={warnCount}
        theme={theme}
        setTheme={setTheme}
        shareOpen={!!shareMenu}
        sharing={sharing}
        onShareMenu={setShareMenu}
      />

      <main className="workspace">
        <div className="workspace-main">
          <ScorePane
            patchInputRef={patchInputRef}
            onPatchFiles={addPatchFiles}
            pickedCount={pickedLive.length}
            onClearPicked={() => setPicked([])}
            activeRange={activeRange}
            loopRange={loopRange}
            onLoopRange={setLoopRange}
            onCutMeasures={cutMeasures}
            onClearSelection={clearSelection}
            caretMeasure={caret?.measure ?? null}
            extendNext={extendNext}
            onToggleExtend={() => setExtendNext((v) => !v)}
            onClearCaret={() => setCaret(null)}
            editing={editing}
            bpm={bpm}
            currentKeyName={currentKeyName}
            canUndo={canUndo}
            canRedo={canRedo}
            onUndo={undo}
            onRedo={redo}
            onPatch={openPatch}
            importing={importing !== null}
            hearClick={hearClick}
            onHearClick={setHear}
            evenDynamics={evenDynamics}
            onEvenDynamics={setEvenDynamics}
            onStartEditing={startEditing}
            edit={edit}
            env={env}
            curSel={curSel}
            pending={pending}
            inputDur={inputDur}
            selIsNote={selIsNote}
            selDrums={selDrums}
            voiceCount={score.voices.length}
            voiceName={curSel ? (score.voices[curSel.voice]?.name ?? '') : ''}
            transpose={score.transpose}
            writtenOffset={curSel ? (parsed.writtenOffsets[curSel.voice] ?? 0) : 0}
            selKey={selKey}
            fixedDo={solfege === 'fixed'}
            onFixedDo={(on) => setSolfege(on ? 'fixed' : 'movable')}
            keyHere={keyHere}
            onDoneEditing={() => setEditing(false)}
            onApply={(next) => apply(next)}
            zoom={zoom}
            setZoom={setZoom}
            layout={layout}
            pageWidth={pageWidth}
            narrow={narrow}
            scoreWrapRef={scoreWrapRef}
            scoreRef={scoreRef}
            partLabel={
              partVoices != null && partVoices.length > 0
                ? (partId && scoreParts.find((p) => p.id === partId)?.name) ||
                  partVoices.map((i) => score.voices[i]?.name).filter(Boolean).join(' + ')
                : null
            }
            partEmpty={partVoices != null && partVoices.length === 0}
            selEls={selEls}
            showPickedPopover={pickedLive.length > 0 && selEls.length > 0}
            showNotePopover={editing && pickedLive.length === 0 && selIsNote && !!curSel && selEls.length > 0}
          />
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
            toast(tr("已複製成「{name}」{p1}", { name: name, p1: editing ? '' : tr("，按「編輯」就能修改") }));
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

      <LibraryDrawer
        lib={lib}
        setLib={setLib}
        onImport={(f) => void onImport(f)}
        importing={importing !== null}
      />

      <MetronomeDialog
        bpm={metroBpm}
        beats={metroBeats}
        running={metroSolo}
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
        onCreate={(text, message) => {
          keepModule(text);
          setLib((l) => actions.addScore(l, l.current.projectId, text));
          toast(tr(message));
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

      <SettingsDrawer
        practice={{
          bpm,
          overridden: bpmOverride !== null,
          onBpm: commitBpm,
          onResetBpm: () => setBpmOverride(null),
          scoreTempo: score.tempo,
          scoreKey: score.key,
          origKey,
          transpose: score.transpose,
          transposeBy,
          pickKey,
          evenDynamics,
          setEvenDynamics,
          hearClick,
          setHear,
        }}
        voices={{
          voices: score.voices,
          parts: scoreParts,
          partId,
          partVoices,
          onPart: choosePart,
          onNoVoices: () => chooseVoices([]),
          onToggleVoice: togglePartVoice,
          onSavePart: savePart,
          onDeletePart: deletePart,
          hasTransposing,
          concert,
          setConcert,
          practice,
          onPractice: updatePractice,
          onFocusVoice: focusVoice,
          onResetMix: resetMix,
          onDeleteVoice: deleteVoice,
          onInstrument: pickInstrument,
          onTransposition: pickTransposition,
        }}
        layout={{
          theme,
          setTheme,
          barNumbers,
          setBarNumbers,
          layout,
          setLayout,
          pageWidth,
          setPageWidth,
        }}
        source={{ src, setSrc, warnings, onRecheck: recheckScore }}
      />

      <ExportDialog src={src} selection={activeRange} tempo={bpm} />

      <ScoreInfoDialog
        src={src}
        onSave={(next) => {
          if (next === src) return;
          // Header lines sit above every note, so the selection moves by the change in length.
          const shift = next.length - src.length;
          apply({ src: next, sel: sel && { ...sel, at: sel.at + shift } });
        }}
      />


      <VoiceMapDialog voiceMap={voiceMap} setVoiceMap={setVoiceMap} onKeep={keepImported} onApply={applyVoiceMap} />

      <RouteDialog
        routeFile={routeFile}
        routePatch={routePatch}
        onChoose={chooseRoute}
        onClose={() => {
          patchRef.current = null;
          setRouteFile(null);
          setRoutePatch(null);
        }}
      />

      {shareChoice && (
        <ShareChoiceDialog choice={shareChoice} setLib={setLib} onClose={() => setShareChoice(null)} />
      )}

      <NotesDialog
        title={title}
        notes={notes}
        errors={parsed.errors}
        voiceNames={score.voices.map((v) => v.name)}
        onGoTo={goToNote}
        onFix={fixNote}
        onFixAll={fixAllNotes}
        onRecheck={recheckScore}
        onDropNotes={() => setSrc(dropHeaderNotes(src))}
      />

      <Toast />
    </div>
    </PlayheadProvider>
  );
}
