// Settings → 播放: practice tempo, key, dynamics, and sounding clicked notes.
import { useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { keyOptions, parseKey } from '../../legato/keys';
import { useScore, transposeBy, transposeToKey } from '../../stores/score';
import { setBpmOverride, setHear, setPracticeTempo, usePlayback } from '../../stores/playback';
import { setEvenDynamics } from '../../playback/engine';
import { MAX_BPM, MIN_BPM } from '../../app/preferences';
import { t as tr } from '../../i18n';

export function PracticeSettings() {
  const { tempo: scoreTempo, key: scoreKey, transpose } = useScore((s) => s.parsed.score);
  const origKey = useMemo(() => parseKey(scoreKey), [scoreKey]);
  const { bpmOverride, evenDynamics, hearClick } = usePlayback(
    useShallow((p) => ({ bpmOverride: p.bpmOverride, evenDynamics: p.evenDynamics, hearClick: p.hearClick })),
  );
  const bpm = bpmOverride ?? scoreTempo;
  const overridden = bpmOverride !== null;
  const onResetBpm = () => setBpmOverride(null);
  const pickKey = (pc: number) => origKey && transposeToKey(origKey, pc);
  // What is being typed in the tempo box, until it is committed.
  const [bpmDraft, setBpmDraft] = useState<string | null>(null);
  const commit = (value: number) => {
    setBpmDraft(null);
    setPracticeTempo(value, scoreTempo);
  };
  return (
    <>
          <section className="setting-group">
            <h3>{tr("速度")}</h3>
            <div className="tempo">
              <button onClick={() => commit(bpm - 4)} aria-label={tr("慢一點")}>−</button>
              <label>
                <span className="tempo-note">♩ =</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={MIN_BPM}
                  max={MAX_BPM}
                  value={bpmDraft ?? String(bpm)}
                  onChange={(e) => setBpmDraft(e.target.value)}
                  onBlur={() => bpmDraft !== null && commit(Number(bpmDraft))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                    if (e.key === 'Escape') setBpmDraft(null);
                  }}
                  aria-label={tr("練習速度（每分鐘四分音符數）")}
                />
              </label>
              <button onClick={() => commit(bpm + 4)} aria-label={tr("快一點")}>+</button>
              {overridden && (
                <button className="link" onClick={onResetBpm}>
                  {tr("原速")} {scoreTempo}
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
                  value={(((origKey.pc + transpose) % 12) + 12) % 12}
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
                <span>{scoreKey}</span>
              )}
              <button onClick={() => transposeBy(1)} aria-label={tr("升半音")}>♯</button>
              {transpose !== 0 && (
                <small title={tr("跟原調相差的半音數")}>
                  {transpose > 0 ? '+' : ''}
                  {transpose}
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
  );
}
