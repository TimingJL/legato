// Fixing the open score from its reminders: one measure, every measure with
// the wrong number of beats, or the import rules run again. Each is one
// undoable change, and says what it did.
import * as E from '../legato/edit';
import { parseLegato } from '../legato/format';
import { notePlace } from '../legato/notePlace';
import { recheck } from '../legato/recheck';
import { checkScore } from '../legato/validate';
import { dropHeaderNote, headerNotes, isBeatNote } from './headerNotes';
import { getSrc } from '../stores/library';
import { applyEdit } from '../stores/editor';
import { closePanel, toast } from '../stores/ui';
import { t as tr } from '../i18n';

const voiceNames = (src: string) => parseLegato(src).score.voices.map((v) => v.name);

/** Drop the fixed reminders, and the parser warnings the fix made go away. */
function withoutReminders(src: string, fixed: (line: string) => boolean): string {
  const still = new Set(checkScore(src).map((i) => i.message));
  return dropHeaderNote(src, (line) => !fixed(line) && (!/^Music Line:/.test(line) || still.has(line)));
}

/**
 * "Measure 116 has 4⅓ beats": reshape that measure to fit and drop the reminder.
 * Returns whether the score changed.
 */
export function fixNote(text: string): boolean {
  const src = getSrc();
  const names = voiceNames(src);
  const place = notePlace(text, names);
  const voice = place?.voices[0];
  if (!place || voice === undefined) return false;
  const parsed = parseLegato(src);
  const edit = E.fitMeasureLength({ src, parsed, ctx: E.contextOf(parsed) }, voice, place.from);
  if (!edit) {
    toast(tr("這一小節的拍數已經對了"));
    return false;
  }
  applyEdit({ src: withoutReminders(edit.src, (line) => line === text), sel: null });
  toast(
    tr("已把 {voice} 第 {measure} 小節調整成剛好一小節，請對照原譜（按 ⌘Z / Ctrl+Z 可以復原）", {
      voice: names[voice],
      measure: place.from,
    }),
  );
  return true;
}

/**
 * Every "wrong number of beats" reminder at once, as one change (one undo).
 * Reminders of other kinds need a look at the original, so they stay.
 */
export function fixAllNotes(): void {
  let next = getSrc();
  const names = voiceNames(next);
  const done = new Set<string>();
  for (const text of headerNotes(next).filter(isBeatNote)) {
    const place = notePlace(text, names);
    const voice = place?.voices[0];
    if (!place || voice === undefined) continue;
    const parsed = parseLegato(next);
    const edit = E.fitMeasureLength({ src: next, parsed, ctx: E.contextOf(parsed) }, voice, place.from);
    done.add(text); // fixed now, or already fine
    if (edit) next = edit.src;
  }
  if (!done.size) return;
  applyEdit({ src: withoutReminders(next, (line) => done.has(line)), sel: null });
  closePanel('notes');
  toast(tr("已把 {n} 個拍數不對的小節調整成剛好一小節，請對照原譜（按 ⌘Z / Ctrl+Z 可以復原）", { n: done.size }));
}

/** Apply the import rules again to this score as it is (no re-import), as one undoable change. */
export function recheckScore(): void {
  const src = getSrc();
  const r = recheck(src);
  closePanel('notes');
  const fixed = [
    r.triplets ? tr("{n} 個被讀壞的三連音", { n: r.triplets }) : '',
    r.measures ? tr("{n} 個小節的拍數", { n: r.measures }) : '',
    r.dynamics ? tr("{n} 個重複的記號", { n: r.dynamics }) : '',
    r.hairpins ? tr("{n} 個漸強漸弱", { n: r.hairpins }) : '',
    r.trills ? tr("{n} 個人聲聲部的顫音（tr）", { n: r.trills }) : '',
  ].filter(Boolean);
  if (r.src !== src) applyEdit({ src: r.src, sel: null });
  toast(
    (fixed.length ? tr("已修正 {list}", { list: fixed.join('、') }) : tr("沒有可以自動修正的地方")) +
      (r.left ? tr("；還有 {n} 個地方要對照原譜，列在提醒裡", { n: r.left }) : tr("；沒有其他提醒了")) +
      (r.src !== src ? tr("（按 ⌘Z / Ctrl+Z 可以復原）") : ''),
  );
}
