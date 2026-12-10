import { useEffect, useState } from 'react';
import { usePlayhead } from '../app/playhead';
import { closeDialog, useUi } from '../app/uiStore';
import { t as tr } from '../i18n';


const MIN_BPM = 30;
const MAX_BPM = 300;

export function MetronomeDialog(props: {
  bpm: number;
  beats: number;
  running: boolean;
  scoreBpm: number;
  scoreBeats: number;
  onBpm: (bpm: number) => void;
  onBeats: (beats: number) => void;
  onToggle: () => void;
  onUseScore: () => void;
}) {
  const [bpmDraft, setBpmDraft] = useState<string | null>(null);
  const open = useUi((s) => s.metronome);
  const onClose = () => closeDialog('metronome');
  const place = usePlayhead();
  const measure = props.running ? (place?.measure ?? null) : null;
  const beat = props.running ? (place?.beat ?? null) : null;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeDialog('metronome');
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const commit = (raw: string) => {
    const n = Math.round(Number(raw));
    if (Number.isFinite(n)) props.onBpm(Math.min(MAX_BPM, Math.max(MIN_BPM, n)));
    setBpmDraft(null);
  };

  return (
    <div className={`modal-root ${open ? 'open' : ''}`} inert={!open}>
      <div className="modal-backdrop" onClick={onClose} />
      <div className="modal metro-dialog" role="dialog" aria-modal="true" aria-label={tr("節拍器")}>
        <header className="modal-head">
          <h2>{tr("節拍器")}</h2>
          <button className="icon" onClick={onClose} aria-label={tr("關閉")}>
            ✕
          </button>
        </header>
        <div className="modal-body">
          <div className="metro-dots" aria-hidden>
            {Array.from({ length: props.beats }, (_, i) => (
              <span key={i} className={`${i === 0 ? 'accent' : ''} ${props.running && beat === i + 1 ? 'lit' : ''}`} />
            ))}
          </div>
          <p className="metro-now">
            {props.running && measure && beat
              ? tr("第 {measure} 小節 · 第 {beat} 拍", { measure: measure, beat: beat })
              : tr("按開始打拍")}
          </p>

          <h3>{tr("速度")}</h3>
          <div className="tempo">
            <button onClick={() => props.onBpm(props.bpm - 4)} aria-label={tr("慢一點")}>
              −
            </button>
            <label>
              <input
                type="number"
                inputMode="numeric"
                min={MIN_BPM}
                max={MAX_BPM}
                value={bpmDraft ?? String(props.bpm)}
                onChange={(e) => setBpmDraft(e.target.value)}
                onBlur={() => bpmDraft !== null && commit(bpmDraft)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  if (e.key === 'Escape') setBpmDraft(null);
                }}
                aria-label={tr("每分鐘幾拍")}
              />
            </label>
            <button onClick={() => props.onBpm(props.bpm + 4)} aria-label={tr("快一點")}>
              +
            </button>
            <span className="setting-note">BPM</span>
          </div>

          <h3>{tr("一小節幾拍")}</h3>
          <div className="tempo">
            <button onClick={() => props.onBeats(props.beats - 1)} aria-label={tr("少一拍")} disabled={props.beats <= 1}>
              −
            </button>
            <label>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={12}
                value={props.beats}
                onChange={(e) => props.onBeats(clampBeats(Number(e.target.value)))}
                aria-label={tr("一小節幾拍")}
              />
            </label>
            <button onClick={() => props.onBeats(props.beats + 1)} aria-label={tr("多一拍")} disabled={props.beats >= 12}>
              +
            </button>
            <span className="setting-note">{tr("第一拍聲音較高")}</span>
          </div>

          <div className="metro-actions">
            <button className="primary" onClick={props.onToggle}>
              {props.running ? tr("停止") : tr("開始")}
            </button>
            <button onClick={props.onUseScore}>
              {tr("用這首譜（♩ = {bpm}，{beats} 拍）", { bpm: props.scoreBpm, beats: props.scoreBeats })}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function clampBeats(n: number): number {
  if (!Number.isFinite(n)) return 4;
  return Math.min(12, Math.max(1, Math.round(n)));
}
