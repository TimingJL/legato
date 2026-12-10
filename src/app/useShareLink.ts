// One share link at a time: copying or making a QR code while one is in
// progress does nothing, so two clicks cannot start two requests.
import { useRef, useState } from 'react';
import { t as tr } from '../i18n';
import { copyShareUrl, LONG_LINK, saveExpiry, savedExpiry, shareUrl, type SharedLink } from '../legato/share';
import { formatExpiry, type ShareExpiry } from '../legato/shareExpiry';
import { toast } from './uiStore';

export function useShareLink(src: string) {
  const [sharing, setSharing] = useState(false);
  const sharingRef = useRef(false);
  const [shareExpiry, setShareExpiryState] = useState<ShareExpiry>(savedExpiry);
  const setShareExpiry = (x: ShareExpiry) => {
    setShareExpiryState(x);
    saveExpiry(x);
  };
  const [shareMenu, setShareMenu] = useState<{ left: number; top: number } | null>(null);
  // The last link made, shown in the share menu while it's for this score and lifetime.
  const [lastLink, setLastLink] = useState<(SharedLink & { src: string; expiry: ShareExpiry }) | null>(null);
  const [qrLink, setQrLink] = useState<SharedLink | null>(null);

  const once = async (job: () => Promise<void>) => {
    if (sharingRef.current) return;
    sharingRef.current = true;
    setSharing(true);
    try {
      await job();
    } finally {
      sharingRef.current = false;
      setSharing(false);
    }
  };

  const closesNote = (link: SharedLink) =>
    link.expiresAt !== null
      ? tr('，{p0} 前有效', { p0: formatExpiry(link.expiresAt) })
      : link.url.length > LONG_LINK
        ? tr('，但短網址服務現在用不了，這條連結很長（{toLocaleString} 字），用 LINE 傳可能會被截斷。建議改用下載的「Legato 檔」傳檔案。', {
            toLocaleString: link.url.length.toLocaleString(),
          })
        : tr('（短網址服務現在用不了，這是把譜放在連結裡的版本，不會過期）');

  const copyShare = (from = src, expiry = shareExpiry) =>
    once(async () => {
      try {
        const link = await copyShareUrl(from, expiry);
        setLastLink({ ...link, src: from, expiry });
        toast(tr('分享連結已複製{p0}', { p0: closesNote(link) }));
      } catch {
        const link = await shareUrl(from, expiry);
        setLastLink({ ...link, src: from, expiry });
        window.history.replaceState(null, '', link.url);
        toast(tr('連結已放到網址列，請手動複製{p0}', { p0: closesNote(link) }));
      }
    });

  const showQr = (expiry = shareExpiry) =>
    once(async () => {
      try {
        const link = await shareUrl(src, expiry);
        setLastLink({ ...link, src, expiry });
        setShareMenu(null);
        setQrLink(link);
      } catch {
        toast(tr('產生連結失敗，請稍後再試'));
      }
    });

  return {
    sharing,
    shareExpiry,
    setShareExpiry,
    shareMenu,
    setShareMenu,
    lastLink,
    copyShare,
    qrLink,
    setQrLink,
    showQr,
  };
}
