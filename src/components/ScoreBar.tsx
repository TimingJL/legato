// Above the score: what is selected (picked notes, a range, or the start
// point) and what can be done with it, or the tempo and key; then undo / redo,
// re-import, sounding clicked notes, even dynamics and edit mode.
import { useShallow } from 'zustand/react/shallow';
import { clearRange, redo, setCaret, setEditing, setExtendNext, setPicked, undo, useEditor } from '../stores/editor';
import { setHear, setLoopRange, usePlayback } from '../stores/playback';
import { setEvenDynamics } from '../playback/engine';
import { openPanel } from '../stores/ui';
import { openPatch, useImporter } from '../stores/importer';
import { ScoreToolsMenu } from './ScoreToolsMenu';
import { t as tr } from '../i18n';

interface Props {
  /** Notes picked with a drag that are still notes in the score. */
  pickedCount: number;
  /** The practice range, in measure numbers, within the score. */
  activeRange: { from: number; to: number } | null;
  /** Shown when nothing is selected. */
  bpm: number;
  keyName: string;
  /** Delete the measures in the range. */
  onCut: () => void;
}

export function ScoreBar({ pickedCount, activeRange, bpm, keyName, onCut }: Props) {
  const importing = useImporter((s) => s.importing !== null);
  const onPatch = () => openPatch(activeRange);
  const { caret, extendNext, editing, canUndo, canRedo } = useEditor(
    useShallow((e) => ({ caret: e.caret, extendNext: e.extendNext, editing: e.editing, canUndo: e.canUndo, canRedo: e.canRedo })),
  );
  const { loopRange, hearClick, evenDynamics } = usePlayback(
    useShallow((p) => ({ loopRange: p.loopRange, hearClick: p.hearClick, evenDynamics: p.evenDynamics })),
  );
  return (
    <>
      {pickedCount ? (
        <div className="selection-bar" role="status">
          <span className="sel-label">{tr("已選取 {n} 個音", { n: pickedCount })}</span>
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
          <button className="toggle desk-only" onClick={onCut} title={tr("刪除選取的小節（Delete）")}>
            {tr("刪除")}
          </button>
          <button className="toggle" onClick={clearRange} aria-label={tr("取消選取")} title={tr("取消選取（Esc）")}>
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
          <span>{keyName}</span>
        </span>
      ) : null}
      {!editing && (
        <div className="score-actions">
          <div className="btn-group desk-only">
          <button
            type="button"
            className="toggle"
            onClick={undo}
            disabled={!canUndo}
            title={tr("復原上一步（⌘Z 或 Ctrl+Z）")}
          >
            {tr("復原")}
          </button>
          <button
            type="button"
            className="toggle"
            onClick={redo}
            disabled={!canRedo}
            title={tr("重做（⌘⇧Z、Ctrl+Shift+Z 或 Ctrl+Y）")}
          >
            {tr("重做")}
          </button>
          <button className="toggle" onClick={onPatch} disabled={importing} title={tr("匯入幾頁，取代一段或插入")}>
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
          <button className="toggle edit-toggle desk-only" onClick={() => setEditing(true)} title={tr("在譜上直接輸入與修改音符")}>
            {tr("✎ 編輯")}
          </button>
          <ScoreToolsMenu
            canUndo={canUndo}
            canRedo={canRedo}
            importing={importing}
            canDelete={activeRange !== null}
            onUndo={undo}
            onRedo={redo}
            onPatch={onPatch}
            onEdit={() => setEditing(true)}
            onDelete={onCut}
            onMetronome={() => openPanel('metronome')}
          />
        </div>
      )}
    </>
  );
}
