// The share menu and the QR code dialog, driven by the share store.
import { ShareMenu } from './ShareMenu';
import { QrDialog } from './QrDialog';
import { closeQr, copyShare, setExpiry, setShareMenu, showQr, useShare } from '../stores/share';
import { useSrc } from '../stores/library';
import { scoreTitle } from '../legato/library';
import { fileTitle } from '../legato/download';
import { formatExpiry } from '../legato/shareExpiry';
import { t as tr } from '../i18n';

export function SharePanels() {
  const { menu, expiry, busy, lastLink, qrLink } = useShare();
  const src = useSrc();
  return (
    <>
      {menu && (
        <ShareMenu
          at={menu}
          expiry={expiry}
          onExpiry={setExpiry}
          busy={busy}
          link={lastLink && lastLink.src === src && lastLink.expiry === expiry ? lastLink : null}
          closesNote={(l) =>
            l.expiresAt !== null ? tr("{p0} 前有效", { p0: formatExpiry(l.expiresAt) }) : tr("不會過期（短網址服務現在用不了）")
          }
          onCopy={() => void copyShare()}
          onQr={() => void showQr()}
          onClose={() => setShareMenu(null)}
        />
      )}
      {qrLink && (
        <QrDialog
          url={qrLink.url}
          title={scoreTitle(src) || 'Legato'}
          note={qrLink.expiresAt !== null ? tr("{p0} 前有效", { p0: formatExpiry(qrLink.expiresAt) }) : tr("不會過期")}
          fileName={fileTitle(src)}
          onClose={closeQr}
        />
      )}
    </>
  );
}
