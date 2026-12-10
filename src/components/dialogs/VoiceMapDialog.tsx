// After a re-import whose parts don't line up with the score: pick which part goes where.
import type { Dispatch, SetStateAction } from 'react';
import { clefLabel, patchWhere, type VoiceMapPrompt } from '../../app/patch';
import { t as tr } from '../../i18n';

interface Props {
  voiceMap: VoiceMapPrompt | null;
  setVoiceMap: Dispatch<SetStateAction<VoiceMapPrompt | null>>;
  /** Keep the import as a score of its own instead. */
  onKeep: (prompt: VoiceMapPrompt) => void;
  onApply: () => void;
}

export function VoiceMapDialog({ voiceMap, setVoiceMap, onKeep, onApply }: Props) {
  return (
    <div className={`modal-root ${voiceMap ? 'open' : ''}`} inert={!voiceMap}>
      <div className="modal-backdrop" onClick={() => voiceMap && onKeep(voiceMap)} />
      <div className="modal patch-dialog" role="dialog" aria-modal="true" aria-label={tr("聲部對應")}>
        <header className="modal-head">
          <div className="modal-title">
            <h2>{tr("聲部對不上")}</h2>
            <span className="modal-sub">{voiceMap ? patchWhere(voiceMap.job) : ''}</span>
          </div>
          <button className="icon" onClick={() => voiceMap && onKeep(voiceMap)} aria-label={tr("關閉")}>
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
          <button type="button" className="ghost" onClick={() => voiceMap && onKeep(voiceMap)}>
            {tr("另存新譜")}
          </button>
          <button type="button" onClick={onApply} disabled={!voiceMap?.mapping.some((n) => n >= 0)}>
            {tr("照這個對應修正")}
          </button>
        </footer>
      </div>
    </div>
  );
}
