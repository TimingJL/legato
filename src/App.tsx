// The page: the top bar, the score, and the panels and dialogs around it.
// Everything here reads its own state from the stores (src/stores); App only
// lays the pieces out and hands the few things that depend on the drawn
// score to the pieces outside it.
import { useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { beatsPerBar } from './legato/metronome';
import { scoreTitle } from './legato/library';
import { headerNotes } from './app/headerNotes';
import { toggleSoloMetronome } from './playback/engine';
import { setMetroBeats, setMetroBpm, usePlayback } from './stores/playback';
import { useScore } from './stores/score';
import { useActiveRange, useSheet, useTotalMeasures } from './stores/sheet';
import { addExternalScore } from './stores/importer';
import { toast, useUi } from './stores/ui';
import { TopBar } from './components/TopBar';
import { ScoreView } from './components/ScoreView';
import { ModuleRail } from './components/ModuleRail';
import { SharePanels } from './components/SharePanels';
import { LibraryDrawer } from './components/LibraryDrawer';
import { MetronomeDialog } from './components/MetronomeDialog';
import { ExternalAi } from './components/ExternalAi';
import { ImportStatus } from './components/ImportStatus';
import { SettingsDrawer } from './components/settings/SettingsDrawer';
import { ExportDialog } from './components/ExportDialog';
import { VoiceMapDialog } from './components/dialogs/VoiceMapDialog';
import { RouteDialog } from './components/dialogs/RouteDialog';
import { ShareChoiceDialog } from './components/dialogs/ShareChoiceDialog';
import { NotesDialog } from './components/dialogs/NotesDialog';
import { Toast } from './components/Toast';
import './App.css';

export default function App() {
  const src = useScore((s) => s.src);
  const parsed = useScore((s) => s.parsed);
  const { score } = parsed;
  const ready = useSheet((s) => s.tune !== null);
  const goToNote = useSheet((s) => s.goToNote);
  const activeRange = useActiveRange();
  const totalMeasures = useTotalMeasures();
  const exportDoc = useUi((u) => u.exportDoc);
  const { bpmOverride, metroSolo, metroBpm, metroBeats, place } = usePlayback(
    useShallow((p) => ({
      bpmOverride: p.bpmOverride,
      metroSolo: p.metroSolo,
      metroBpm: p.metroBpm,
      metroBeats: p.metroBeats,
      place: p.place,
    })),
  );
  const bpm = bpmOverride ?? score.tempo;
  const warnCount = headerNotes(src).length + parsed.errors.length;

  const title = scoreTitle(src);
  useEffect(() => {
    document.title = title ? `${title} – Legato` : 'Legato';
  }, [title]);

  return (
    <div className="app">
      <TopBar ready={ready} activeRange={activeRange} warnCount={warnCount} />

      <main className="workspace">
        <ScoreView />
        <ModuleRail totalMeasures={totalMeasures} />
      </main>

      <SharePanels />
      <LibraryDrawer />
      <MetronomeDialog
        bpm={metroBpm}
        beats={metroBeats}
        running={metroSolo}
        measure={metroSolo ? (place?.measure ?? null) : null}
        beat={metroSolo ? (place?.beat ?? null) : null}
        scoreBpm={bpm}
        scoreBeats={beatsPerBar(score.meter)}
        onBpm={setMetroBpm}
        onBeats={setMetroBeats}
        onToggle={toggleSoloMetronome}
        onUseScore={() => {
          setMetroBpm(bpm);
          setMetroBeats(beatsPerBar(score.meter));
        }}
      />
      <ExternalAi onCreate={addExternalScore} />
      <ImportStatus />
      <SettingsDrawer />
      <ExportDialog
        key={exportDoc?.id ?? 'current'}
        src={exportDoc?.src ?? src}
        selection={exportDoc ? null : activeRange}
        tempo={exportDoc ? undefined : bpm}
        onMessage={toast}
      />
      <VoiceMapDialog />
      <RouteDialog />
      <ShareChoiceDialog />
      <NotesDialog onGoTo={goToNote} />
      <Toast />
    </div>
  );
}
