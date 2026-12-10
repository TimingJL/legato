// Settings → 聲部: part scores, and each voice's instrument, key and practice mix.
import { useState } from 'react';
import type { Voice } from '../../legato/format';
import type { PartScore } from '../../legato/parts';
import { instrumentGroups } from '../../legato/instruments';
import { TRANSPOSITIONS } from '../../legato/transpositions';
import { DEFAULT_PRACTICE, type Practice } from '../../app/preferences';
import { PartMenu } from '../PartMenu';
import { t as tr } from '../../i18n';

interface Props {
  voices: Voice[];
  /** Saved part scores for this score, the one showing, and the voices it keeps (null: all). */
  parts: PartScore[];
  partId: string | null;
  partVoices: number[] | null;
  onPart: (id: string | null) => void;
  onNoVoices: () => void;
  onToggleVoice: (index: number) => void;
  onSavePart: (label: string) => void;
  onDeletePart: (id: string) => void;
  /** Some voice is a transposing instrument: offer the concert-pitch view. */
  hasTransposing: boolean;
  concert: boolean;
  setConcert: (on: boolean) => void;
  practice: Practice[];
  onPractice: (voice: number, patch: Partial<Practice>) => void;
  onFocusVoice: (voice: number) => void;
  onResetMix: () => void;
  onDeleteVoice: (voice: number) => void;
  onInstrument: (voice: number, id: string) => void;
  onTransposition: (voice: number, id: string) => void;
}

export function VoicesSettings({
  voices,
  parts,
  partId,
  partVoices,
  onPart,
  onNoVoices,
  onToggleVoice,
  onSavePart,
  onDeletePart,
  hasTransposing,
  concert,
  setConcert,
  practice,
  onPractice,
  onFocusVoice,
  onResetMix,
  onDeleteVoice,
  onInstrument,
  onTransposition,
}: Props) {
  // Deleting a voice asks once: the first click turns the button into "sure?".
  const [confirmVoice, setConfirmVoice] = useState<number | null>(null);
  return (
    <>
    {voices.length > 1 && (
      <section className="setting-group">
        <h3>{tr("分部譜")}</h3>
        <p className="setting-note">{tr("點開勾選。勾到的聲部會變成上面的標籤，譜和播放都只留這些。")}</p>
        <PartMenu
          voices={voices.map((v) => v.name)}
          parts={parts}
          activeId={partVoices ? partId : null}
          picked={partVoices}
          onAll={() => onPart(null)}
          onNone={onNoVoices}
          onSaved={onPart}
          onToggle={onToggleVoice}
          onSave={onSavePart}
          onDelete={onDeletePart}
        />
      </section>
    )}

    <section className="setting-group">
      <div className="group-head">
        <h3>{tr("聲部")}</h3>
        <button className="link" onClick={onResetMix}>{tr("音量全部還原")}</button>
      </div>
      {hasTransposing && (
        <label className="check">
          <input type="checkbox" checked={concert} onChange={(e) => setConcert(e.target.checked)} />
          {tr("譜面顯示實際音高（指揮總譜）")}
        </label>
      )}
      {voices.map((v, i) => {
        const p = practice[i] ?? DEFAULT_PRACTICE;
        return (
          <div className="voice-card" key={i}>
            <div className="voice-head">
              <div className="voice-name">{v.name}</div>
              {voices.length > 1 && (
                <button
                  className={confirmVoice === i ? 'link-danger confirm' : 'link-danger'}
                  onClick={() => {
                      if (confirmVoice !== i) return setConfirmVoice(i);
                      setConfirmVoice(null);
                      onDeleteVoice(i);
                    }}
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
                <select value={v.instrument} onChange={(e) => onInstrument(i, e.target.value)}>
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
                <select value={v.transposition} onChange={(e) => onTransposition(i, e.target.value)}>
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
                onChange={(e) => onPractice(i, { volume: Number(e.target.value) })}
                aria-label={tr("{name} 音量", { name: v.name })}
              />
              <button
                className={p.solo ? 'toggle on' : 'toggle'}
                onClick={() => onPractice(i, { solo: !p.solo })}
                title={tr("只聽這個聲部，其他聲部先關掉（可以同時選好幾部）")}
              >
                {tr("只聽這部")}
              </button>
              <button
                className={p.muted ? 'toggle on' : 'toggle'}
                onClick={() => onPractice(i, { muted: !p.muted })}
                title={tr("關掉這個聲部")}
              >
                {tr("靜音")}
              </button>
              <button className="toggle" onClick={() => onFocusVoice(i)} title={tr("這個聲部大聲，其他聲部變小聲")}>
                {tr("加強這部")}
              </button>
            </div>
          </div>
        );
      })}
    </section>
    </>
  );
}
