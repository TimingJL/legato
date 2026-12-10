// Settings → 聲部: part scores, and each voice's instrument, key and practice mix.
import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { instrumentGroups } from '../../legato/instruments';
import { TRANSPOSITIONS } from '../../legato/transpositions';
import { DEFAULT_PRACTICE } from '../../app/preferences';
import { deleteVoice, focusVoice, pickInstrument, pickTransposition, resetMix, updatePractice } from '../../app/voices';
import { choosePart, chooseVoices, deletePart, savePart, togglePartVoice, useParts, usePartVoices, useSavedParts } from '../../stores/parts';
import { usePlayback } from '../../stores/playback';
import { useScore } from '../../stores/score';
import { setConcert, useView } from '../../stores/view';
import { PartMenu } from '../PartMenu';
import { t as tr } from '../../i18n';

export function VoicesSettings() {
  const voices = useScore((s) => s.parsed.score.voices);
  const saved = useSavedParts();
  const partId = useParts((s) => s.partId);
  const partVoices = usePartVoices();
  const practice = usePlayback(useShallow((p) => p.practice));
  const concert = useView((v) => v.concert);
  const hasTransposing = voices.some((v) => v.transposition !== 'C');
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
          parts={saved}
          activeId={partVoices ? partId : null}
          picked={partVoices}
          onAll={() => choosePart(null)}
          onNone={() => chooseVoices([])}
          onSaved={choosePart}
          onToggle={togglePartVoice}
          onSave={(label) => partVoices && savePart(label, partVoices)}
          onDelete={deletePart}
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
                    deleteVoice(i);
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
  );
}
