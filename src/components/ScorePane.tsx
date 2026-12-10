// The score on screen: the bar above it, zoom, the drawing, and the editing piano.
import { type Dispatch, type RefObject, type SetStateAction } from 'react';
import { EditToolbar, type EditActions } from './EditToolbar';
import { NotePopover } from './NotePopover';
import { PianoKeys } from './PianoKeys';
import { ScoreToolsMenu } from './ScoreToolsMenu';
import * as E from '../legato/edit';
import { keyName } from '../legato/keys';
import {
  PAGE_MAX_WIDTH,
  PANE_FRACTION_AT_100,
  ZOOM_STEPS,
  stepZoom,
  type Layout,
  type PageWidth,
} from '../app/preferences';
import { t as tr } from '../i18n';
import { openDialog } from '../app/uiStore';

type Editor = EditActions & {
  piano: (midi: number, chord: boolean) => void;
};

export function ScorePane(props: {
  patchInputRef: RefObject<HTMLInputElement | null>;
  onPatchFiles: (files: FileList) => void;
  pickedCount: number;
  onClearPicked: () => void;
  activeRange: { from: number; to: number } | null;
  loopRange: boolean;
  onLoopRange: (loop: boolean) => void;
  onCutMeasures: () => void;
  onClearSelection: () => void;
  caretMeasure: number | null;
  extendNext: boolean;
  onToggleExtend: () => void;
  onClearCaret: () => void;
  editing: boolean;
  bpm: number;
  currentKeyName: string;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onPatch: () => void;
  importing: boolean;
  hearClick: boolean;
  onHearClick: (on: boolean) => void;
  evenDynamics: boolean;
  onEvenDynamics: (on: boolean) => void;
  onStartEditing: () => void;
  edit: Editor;
  env: E.Env;
  curSel: E.Sel | null;
  pending: E.Sel | null;
  inputDur: number;
  selIsNote: boolean;
  selDrums: boolean;
  voiceCount: number;
  voiceName: string;
  transpose: number;
  writtenOffset: number;
  selKey: { pc: number; minor: boolean } | null;
  fixedDo: boolean;
  onFixedDo: (on: boolean) => void;
  keyHere?: { measure: number; key: string; changesHere: boolean };
  onDoneEditing: () => void;
  onApply: (edit: E.Edit | null) => void;
  zoom: number;
  setZoom: Dispatch<SetStateAction<number>>;
  layout: Layout;
  pageWidth: PageWidth;
  narrow: boolean;
  scoreWrapRef: RefObject<HTMLDivElement | null>;
  scoreRef: RefObject<HTMLDivElement | null>;
  partLabel: string | null;
  partEmpty: boolean;
  selEls: Element[];
  showPickedPopover: boolean;
  showNotePopover: boolean;
}) {
  const ev = props.env;
  const curSel = props.curSel;
  const keyLabel =
    props.selKey && curSel
      ? keyName(props.selKey.pc + props.transpose + props.writtenOffset, props.selKey.minor)
      : props.currentKeyName;
  const editStatus = curSel
    ? tr('{p0} · 第 {measureOf} 小節{p2}', {
        p0: props.voiceName,
        measureOf: E.measureOf(ev, curSel),
        p2:
          props.pending?.at === curSel.at && props.pending.voice === curSel.voice
            ? tr(' · 新的音：按數字決定音高')
            : curSel.after
              ? tr(' · 最後面：按數字繼續往後寫')
              : '',
      })
    : tr('點一個音來修改，或按「＋」在最後面新增');

  return (
    <>
      <section className="score-pane">
        <input
          ref={props.patchInputRef}
          type="file"
          hidden
          multiple
          accept=".txt,.legato,.abc,.musicxml,.mxl,.xml,text/plain,application/pdf,image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,.heic,.heif"
          onChange={(e) => {
            const files = e.target.files;
            e.target.value = '';
            if (files) props.onPatchFiles(files);
          }}
        />
        <ScoreBar {...props} keyLabel={keyLabel} editStatus={editStatus} />
        <div className="zoom floating" role="group" aria-label={tr('縮放')}>
          <button
            onClick={() => props.setZoom((z) => stepZoom(z, -1))}
            disabled={props.zoom <= ZOOM_STEPS[0]}
            aria-label={tr('縮小')}
            title={tr('縮小')}
          >
            −
          </button>
          <button className="zoom-level" onClick={() => props.setZoom(1)} title={tr('回到 100%')}>
            {Math.round(props.zoom * 100)}%
          </button>
          <button
            onClick={() => props.setZoom((z) => stepZoom(z, 1))}
            disabled={props.zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]}
            aria-label={tr('放大')}
            title={tr('放大')}
          >
            +
          </button>
        </div>
        {/* abcjs rewrites the style of the element it renders into, so zoom goes on a wrapper. */}
        <div
          ref={props.scoreWrapRef}
          className="score"
          style={
            props.layout === 'auto'
              ? // "Fit the screen" fills the pane up to the chosen page width: a line
                // holds as many measures as there is room for, and only gets fewer
                // once the window itself is narrower than that.
                { width: '100%', maxWidth: PAGE_MAX_WIDTH[props.pageWidth] }
              : { width: `${props.zoom * (props.narrow ? 1 : PANE_FRACTION_AT_100) * 100}%` }
          }
        >
          {props.partLabel && <p className="part-mark">{props.partLabel}</p>}
          <div
            ref={props.scoreRef}
            className={props.editing ? 'editing-meta' : undefined}
            onClick={(e) => {
              if (props.editing && (e.target as Element).closest('.abcjs-meta-top')) openDialog('info');
            }}
          />
          {props.showPickedPopover && props.scoreWrapRef.current && (
            <NotePopover
              key="picked"
              target={props.selEls}
              container={props.scoreWrapRef.current}
              lyrics={null}
              lyricUsed={[]}
              onLyric={() => {}}
              onRemoveLyricLine={() => {}}
              onOctave={props.edit.octave}
              onSemitone={props.edit.semitone}
            />
          )}
          {props.showNotePopover && curSel && props.scoreWrapRef.current && (
            <NotePopover
              key={`${curSel.voice}:${curSel.at}`}
              target={props.selEls}
              container={props.scoreWrapRef.current}
              lyrics={E.lyricsOf(ev, curSel, E.lyricLineCount(ev.src))}
              onLyric={(text, verse) => props.onApply(E.setLyric(ev, curSel, text, verse))}
              lyricUsed={Array.from({ length: E.lyricLineCount(ev.src) }, (_, v) => E.lyricLineUsed(ev.src, v))}
              onRemoveLyricLine={(verse) => props.onApply(E.removeLyricLine(ev, curSel, verse))}
              marks={E.marksOf(ev, curSel)}
              onRemoveMark={(n) => props.onApply(E.removeMark(ev, curSel, n))}
              lines={E.slurOf(ev, curSel)}
              onRemoveSlur={(side) => props.onApply(E.removeSlur(ev, curSel, side))}
              onRemoveTie={() => props.onApply(E.toggleTie(ev, curSel))}
              onOctave={props.edit.octave}
              onSemitone={props.edit.semitone}
            />
          )}
        </div>
        {props.partEmpty && <p className="part-empty">{tr('沒有選擇聲部。')}</p>}
      </section>
      {props.editing && !props.selDrums && (
        <PianoKeys
          active={E.pitchesOf(ev, curSel).map((p) => E.midiOf(p.d, p.alter) + props.transpose)}
          onKey={props.edit.piano}
        />
      )}
    </>
  );
}

function ScoreBar(
  props: {
    keyLabel: string;
    editStatus: string;
  } & Pick<
    Parameters<typeof ScorePane>[0],
    | 'pickedCount'
    | 'onClearPicked'
    | 'activeRange'
    | 'loopRange'
    | 'onLoopRange'
    | 'onCutMeasures'
    | 'onClearSelection'
    | 'caretMeasure'
    | 'extendNext'
    | 'onToggleExtend'
    | 'onClearCaret'
    | 'editing'
    | 'bpm'
    | 'currentKeyName'
    | 'canUndo'
    | 'canRedo'
    | 'onUndo'
    | 'onRedo'
    | 'onPatch'
    | 'importing'
    | 'hearClick'
    | 'onHearClick'
    | 'evenDynamics'
    | 'onEvenDynamics'
    | 'onStartEditing'
    | 'edit'
    | 'env'
    | 'curSel'
    | 'inputDur'
    | 'selIsNote'
    | 'selDrums'
    | 'voiceCount'
    | 'voiceName'
    | 'fixedDo'
    | 'onFixedDo'
    | 'keyHere'
    | 'onDoneEditing'
  >,
) {
  return (
    <div className="score-bar">
      {props.pickedCount ? (
        <div className="selection-bar" role="status">
          <span className="sel-label">{tr('已選取 {n} 個音', { n: props.pickedCount })}</span>
          <button className="toggle" onClick={props.onClearPicked} aria-label={tr('取消選取')} title={tr('取消選取（Esc）')}>
            ✕
          </button>
        </div>
      ) : props.activeRange ? (
        <div className="selection-bar" role="status">
          <span className="sel-label">
            {props.activeRange.to !== props.activeRange.from
              ? tr('已選取第 {from}–{to} 小節', { from: props.activeRange.from, to: props.activeRange.to })
              : tr('已選取第 {from} 小節', { from: props.activeRange.from })}
          </span>
          <div className="segmented small" role="group" aria-label={tr('播放方式')}>
            <button className={props.loopRange ? 'on' : ''} aria-pressed={props.loopRange} onClick={() => props.onLoopRange(true)}>
              {tr('🔁 循環播放')}
            </button>
            <button className={!props.loopRange ? 'on' : ''} aria-pressed={!props.loopRange} onClick={() => props.onLoopRange(false)}>
              {tr('播放一次')}
            </button>
          </div>
          <button className="toggle desk-only" onClick={props.onCutMeasures} title={tr('刪除選取的小節（Delete）')}>
            {tr('刪除')}
          </button>
          <button className="toggle" onClick={props.onClearSelection} aria-label={tr('取消選取')} title={tr('取消選取（Esc）')}>
            ✕
          </button>
        </div>
      ) : props.caretMeasure !== null && !props.editing ? (
        <div className="selection-bar" role="status">
          <span className="sel-label caret-label">{tr('從第 {measure} 小節開始', { measure: props.caretMeasure })}</span>
          <button
            className={props.extendNext ? 'toggle on' : 'toggle'}
            aria-pressed={props.extendNext}
            onClick={props.onToggleExtend}
            title={tr('接著點另一個音，選取一段範圍（也可以按住 Shift 點）')}
          >
            {props.extendNext ? tr('點結束的音…') : tr('選取範圍')}
          </button>
          <button className="toggle" onClick={props.onClearCaret} aria-label={tr('清除起點')} title={tr('清除起點（Esc）')}>
            ✕
          </button>
        </div>
      ) : !props.editing ? (
        <span className="score-info">
          <span>♩ = {props.bpm}</span>
          <span className="sep">·</span>
          <span>{props.currentKeyName}</span>
        </span>
      ) : null}
      {!props.editing && (
        <div className="score-actions">
          <div className="btn-group desk-only">
            <button type="button" className="toggle" onClick={props.onUndo} disabled={!props.canUndo} title={tr('復原上一步（⌘Z 或 Ctrl+Z）')}>
              {tr('復原')}
            </button>
            <button
              type="button"
              className="toggle"
              onClick={props.onRedo}
              disabled={!props.canRedo}
              title={tr('重做（⌘⇧Z、Ctrl+Shift+Z 或 Ctrl+Y）')}
            >
              {tr('重做')}
            </button>
            <button className="toggle" onClick={props.onPatch} disabled={props.importing} title={tr('匯入幾頁，取代一段或插入')}>
              {tr('用匯入修正')}
            </button>
          </div>
          <div className="btn-group">
            <button
              className={props.hearClick ? 'toggle on' : 'toggle'}
              aria-pressed={props.hearClick}
              onClick={() => props.onHearClick(!props.hearClick)}
              title={props.hearClick ? tr('點音符時發出聲音（再按一下關閉）') : tr('點音符時發出聲音')}
            >
              {tr('點擊發聲')}
            </button>
            <button
              type="button"
              className={props.evenDynamics ? 'toggle on' : 'toggle'}
              aria-pressed={props.evenDynamics}
              onClick={() => props.onEvenDynamics(!props.evenDynamics)}
              title={tr('不管 pp、ff 這些記號，每個音一樣大聲')}
            >
              {tr('忽略強弱')}
            </button>
          </div>
          <button className="toggle edit-toggle desk-only" onClick={props.onStartEditing} title={tr('在譜上直接輸入與修改音符')}>
            {tr('✎ 編輯')}
          </button>
          <ScoreToolsMenu
            canUndo={props.canUndo}
            canRedo={props.canRedo}
            importing={props.importing}
            canDelete={props.activeRange !== null}
            onUndo={props.onUndo}
            onRedo={props.onRedo}
            onPatch={props.onPatch}
            onEdit={props.onStartEditing}
            onDelete={props.onCutMeasures}
            onMetronome={() => openDialog('metronome')}
          />
        </div>
      )}
      {props.editing && (
        <EditToolbar
          edit={props.edit}
          inputDur={props.selIsNote && props.curSel ? (E.durationOf(props.env, props.curSel) ?? props.inputDur) : props.inputDur}
          decorations={E.decorations(props.env, props.curSel)}
          status={props.editStatus}
          canUndo={props.canUndo}
          canRedo={props.canRedo}
          drums={props.selDrums}
          keyLabel={props.keyLabel}
          fixedDo={props.fixedDo}
          onFixedDo={props.onFixedDo}
          voiceName={props.curSel && props.voiceCount > 1 ? props.voiceName : undefined}
          keyHere={props.selDrums ? undefined : props.keyHere}
          onInfo={() => openDialog('info')}
          onDone={props.onDoneEditing}
        />
      )}
    </div>
  );
}
