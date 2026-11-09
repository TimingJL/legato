// Save a score as a .legato.txt file (to pass around and import elsewhere),
// or hand it straight to the phone's share sheet (LINE, mail, AirDrop…).
import { scoreTitle } from './library';

function fileName(src: string): string {
  return `${fileTitle(src)}.legato.txt`;
}

function asFile(src: string): File {
  return new File([src], fileName(src), { type: 'text/plain' });
}

/** The score's file name (`filename:` header, else the title), without extension. */
export function fileTitle(src: string): string {
  return safeName(headerFileName(src) || scoreTitle(src)).slice(0, 80) || 'legato';
}

/** The `filename:` header line, if the score has one. */
export function headerFileName(src: string): string {
  const head = src.split(/^\s*## /m)[0];
  return head.match(/^\s*filename\s*:(.*)$/im)?.[1].trim() ?? '';
}

export function safeName(name: string): string {
  return name.replace(/[\\/:*?"<>|\n\r]+/g, ' ').trim();
}

/** Save data as a file named after the score's title plus `suffix` (e.g. ".mid"). */
export function downloadFile(src: string, data: BlobPart, suffix: string, type: string) {
  saveFile(`${fileTitle(src)}${suffix}`, data, type);
}

export function saveFile(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Download the score as a text file. */
export function downloadScore(src: string) {
  downloadFile(src, src, '.legato.txt', 'text/plain;charset=utf-8');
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
