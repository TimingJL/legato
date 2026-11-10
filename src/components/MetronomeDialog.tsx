import { useEffect, useState } from 'react';

const MIN_BPM = 30;
const MAX_BPM = 300;

export function MetronomeDialog(props: {
  open: boolean;
  onClose: () => void;
  bpm: number;
  beats: number;
  running: boolean;
  /** 1-based, or null when stopped. */
  measure: number | null;
  beat: number | null;
  scoreBpm: number;
  scoreBeats: number;
  onBpm: (bpm: number) => void;
  onBeats: (beats: number) => void;
  onToggle: () => void;
  onUseScore: () => void;
}) {
  const [bpmDraft, setBpmDraft] = useState<string | null>(null);
  const { open, onClose } = props;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const commit = (raw: string) => {
    const n = Math.round(Number(raw));
    if (Number.isFinite(n)) props.onBpm(Math.min(MAX_BPM, Math.max(MIN_BPM, n)));
    setBpmDraft(null);
  };

  return (
    <div className={`modal-root ${open ? 'open' : ''}`} inert={!open}>
      <div className="modal-backdrop" onClick={onClose} />
      <div className="modal metro-dialog" role="dialog" aria-modal="true" aria-label="節拍器">
        <header className="modal-head">
          <h2>節拍器</h2>
          <button className="icon" onClick={onClose} aria-label="關閉">
            ✕
          </button>
        </header>
        <div className="modal-body">
          <div className="metro-dots" aria-hidden>
            {Array.from({ length: props.beats }, (_, i) => (
              <span key={i} className={`${i === 0 ? 'accent' : ''} ${props.running && props.beat === i + 1 ? 'lit' : ''}`} />
            ))}
          </div>
          <p className="metro-now">
            {props.running && props.measure && props.beat
              ? `第 ${props.measure} 小節 · 第 ${props.beat} 拍`
              : '按開始打拍'}
          </p>

          <h3>速度</h3>
          <div className="tempo">
            <button onClick={() => props.onBpm(props.bpm - 4)} aria-label="慢一點">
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
                aria-label="每分鐘幾拍"
              />
            </label>
            <button onClick={() => props.onBpm(props.bpm + 4)} aria-label="快一點">
              +
            </button>
            <span className="setting-note">BPM</span>
          </div>

          <h3>一小節幾拍</h3>
          <div className="tempo">
            <button onClick={() => props.onBeats(props.beats - 1)} aria-label="少一拍" disabled={props.beats <= 1}>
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
                aria-label="一小節幾拍"
              />
            </label>
            <button onClick={() => props.onBeats(props.beats + 1)} aria-label="多一拍" disabled={props.beats >= 12}>
              +
            </button>
            <span className="setting-note">第一拍聲音較高</span>
          </div>

          <div className="metro-actions">
            <button className="primary" onClick={props.onToggle}>
              {props.running ? '停止' : '開始'}
            </button>
            <button onClick={props.onUseScore}>
              用這首譜（♩ = {props.scoreBpm}，{props.scoreBeats} 拍）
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
