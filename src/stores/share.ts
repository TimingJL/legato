// Sharing the open score: a short link that stays open for a chosen time,
// copied or shown as a QR code. One link at a time: pressing again while one
// is being made does nothing.
import { create } from 'zustand';
import {
  copyShareUrl,
  hasSharedScore,
  scoreFromLocation,
  scoreFromShortLink,
  sharedScoreId,
  LONG_LINK,
  saveExpiry,
  savedExpiry,
  shareUrl,
  type SharedLink,
} from '../legato/share';
import { formatExpiry, type ShareExpiry } from '../legato/shareExpiry';
import { actions, findShared } from '../legato/library';
import { getSrc, updateLibrary, useLibrary } from './library';
import { toast } from './ui';
import { t as tr } from '../i18n';

export type MadeLink = SharedLink & { src: string; expiry: ShareExpiry };

interface ShareState {
  /** A link is being made. */
  busy: boolean;
  expiry: ShareExpiry;
  /** Where the share menu is open, or null. */
  menu: { left: number; top: number } | null;
  /** The last link made, shown in the menu while it is for this score and lifetime. */
  lastLink: MadeLink | null;
  /** The link shown as a QR code, or null. */
  qrLink: SharedLink | null;
  /** A shared score that matches one already in the library by title, waiting for a choice. */
  choice: { src: string; match: { projectId: string; scoreId: string; title: string } } | null;
}

export const useShare = create<ShareState>()(() => ({
  busy: false,
  expiry: savedExpiry(),
  menu: null,
  lastLink: null,
  qrLink: null,
  choice: null,
}));

const set = useShare.setState;

export function setExpiry(expiry: ShareExpiry): void {
  saveExpiry(expiry);
  set({ expiry });
}

export const setShareMenu = (menu: ShareState['menu']) => set({ menu });
export const closeQr = () => set({ qrLink: null });

async function once(job: () => Promise<void>): Promise<void> {
  if (useShare.getState().busy) return;
  set({ busy: true });
  try {
    await job();
  } finally {
    set({ busy: false });
  }
}

/** How long the link stays open, as the end of a sentence. */
function closesNote(link: SharedLink): string {
  if (link.expiresAt !== null) return tr("，{p0} 前有效", { p0: formatExpiry(link.expiresAt) });
  return link.url.length > LONG_LINK
    ? tr("，但短網址服務現在用不了，這條連結很長（{toLocaleString} 字），用 LINE 傳可能會被截斷。建議改用下載的「Legato 檔」傳檔案。", { toLocaleString: link.url.length.toLocaleString() })
    : tr("（短網址服務現在用不了，這是把譜放在連結裡的版本，不會過期）");
}

/** Make a link and copy it; if the browser won't copy, put it in the address bar. */
export function copyShare(src = getSrc(), expiry = useShare.getState().expiry): Promise<void> {
  return once(async () => {
    try {
      const link = await copyShareUrl(src, expiry);
      set({ lastLink: { ...link, src, expiry } });
      toast(tr("分享連結已複製{p0}", { p0: closesNote(link) }));
    } catch {
      const link = await shareUrl(src, expiry);
      set({ lastLink: { ...link, src, expiry } });
      window.history.replaceState(null, '', link.url);
      toast(tr("連結已放到網址列，請手動複製{p0}", { p0: closesNote(link) }));
    }
  });
}

/** The link as a QR code, for a room to scan. */
export function showQr(expiry = useShare.getState().expiry): Promise<void> {
  const src = getSrc();
  return once(async () => {
    try {
      const link = await shareUrl(src, expiry);
      set({ lastLink: { ...link, src, expiry }, menu: null, qrLink: link });
    } catch {
      toast(tr("產生連結失敗，請稍後再試"));
    }
  });
}

export const closeShareChoice = () => set({ choice: null });

/** A score from a share link: add it, open the copy already here, or ask. */
export function receiveShared(shared: string): void {
  const match = findShared(useLibrary.getState().lib, shared);
  if (!match) {
    updateLibrary((l) => actions.addScore(l, l.current.projectId, shared));
    toast(tr("已把分享的譜加到你的譜庫"));
  } else if (match.same) {
    updateLibrary((l) => actions.open(l, match.projectId, match.scoreId));
    toast(tr("這份譜已經在你的譜庫裡了，直接幫你打開"));
  } else set({ choice: { src: shared, match } });
}

/**
 * Open a shared link: the page's own address at start-up, a short link
 * (/s/<id>), or one pasted into an open tab (only the hash changes).
 * Call once at start-up; returns a function that stops listening.
 */
export function connectShareLinks(): () => void {
  const clearHash = () => window.history.replaceState(null, '', window.location.pathname + window.location.search);
  const onHash = () => {
    if (!hasSharedScore()) return;
    const reading = scoreFromLocation();
    clearHash();
    void reading.then((shared) => {
      if (shared) receiveShared(shared);
      else toast(tr("這個分享連結打不開，可能被截斷了。請對方改傳檔案。"));
    });
  };
  onHash();
  const id = sharedScoreId();
  if (id) {
    window.history.replaceState(null, '', '/' + window.location.search);
    scoreFromShortLink(id)
      .then(receiveShared)
      .catch((e: Error) => toast(tr(e.message)));
  }
  window.addEventListener('hashchange', onHash);
  return () => window.removeEventListener('hashchange', onHash);
}
