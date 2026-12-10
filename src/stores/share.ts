// Sharing the open score: a short link that stays open for a chosen time,
// copied or shown as a QR code. One link at a time: pressing again while one
// is being made does nothing.
import { create } from 'zustand';
import {
  copyShareUrl,
  LONG_LINK,
  saveExpiry,
  savedExpiry,
  shareUrl,
  type SharedLink,
} from '../legato/share';
import { formatExpiry, type ShareExpiry } from '../legato/shareExpiry';
import { getSrc } from './library';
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
}

export const useShare = create<ShareState>()(() => ({
  busy: false,
  expiry: savedExpiry(),
  menu: null,
  lastLink: null,
  qrLink: null,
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
