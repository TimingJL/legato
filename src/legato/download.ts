// Save a score as a .legato.txt file (to pass around and import elsewhere),
// or hand it straight to the phone's share sheet (LINE, mail, AirDrop…).
import { scoreTitle } from './library';

function fileName(src: string): string {
  const title = scoreTitle(src).replace(/[\\/:*?"<>|\n\r]+/g, ' ').trim() || 'legato';
  return `${title.slice(0, 80)}.legato.txt`;
}

function asFile(src: string): File {
  return new File([src], fileName(src), { type: 'text/plain' });
}

/** Download the score as a text file. */
export function downloadScore(src: string) {
  const url = URL.createObjectURL(new Blob([src], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName(src);
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Can this browser send a file through the system share sheet (mostly phones)? */
export function canShareFile(): boolean {
  try {
    return !!navigator.canShare?.({ files: [new File(['x'], 'x.txt', { type: 'text/plain' })] });
  } catch {
    return false;
  }
}

/** Open the share sheet with the score file. Resolves false if the person cancels. */
export async function shareScoreFile(src: string): Promise<boolean> {
  try {
    await navigator.share({ files: [asFile(src)], title: scoreTitle(src) });
    return true;
  } catch {
    return false;
  }
}
