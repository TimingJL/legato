// QR codes for share links, drawn in the browser (the link never goes to a
// QR web service). Always dark on white, whatever the theme: phones read
// that best.
import qrcode from 'qrcode-generator';

/**
 * Past this a code gets so dense that phone cameras struggle (a short link is
 * about 40 characters; a link carrying a whole score can be thousands).
 */
export const QR_MAX_LENGTH = 600;

export interface QrCode {
  size: number;
  dark: (row: number, col: number) => boolean;
}

/** The code for a link, or null when the link is too long to scan reliably. */
export function makeQr(text: string): QrCode | null {
  if (text.length > QR_MAX_LENGTH) return null;
  const qr = qrcode(0, 'M');
  qr.addData(text, 'Byte');
  qr.make();
  return { size: qr.getModuleCount(), dark: (r, c) => qr.isDark(r, c) };
}

/** SVG path of the dark modules, one unit per module, offset by the quiet zone. */
export function qrPath(code: QrCode, margin: number): string {
  const parts: string[] = [];
  for (let r = 0; r < code.size; r++) {
    for (let c = 0; c < code.size; c++) {
      if (!code.dark(r, c)) continue;
      // Join runs along the row into one rectangle.
      let end = c;
      while (end + 1 < code.size && code.dark(r, end + 1)) end++;
      parts.push(`M${c + margin} ${r + margin}h${end - c + 1}v1h${-(end - c + 1)}z`);
      c = end;
    }
  }
  return parts.join('');
}

/** A PNG card: title on top, the code, then a line under it (e.g. until when it works). */
export async function qrPng(code: QrCode, title: string, note: string): Promise<Blob> {
  const cell = 12;
  const margin = 4;
  const side = (code.size + margin * 2) * cell;
  const pad = 32;
  const width = side + pad * 2;
  const font = '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", system-ui, sans-serif';
  const titleSize = 34;
  const noteSize = 22;
  const top = pad + titleSize + 16;
  const height = top + side + 16 + noteSize + pad;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#111';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = `600 ${titleSize}px ${font}`;
  ctx.fillText(fit(ctx, title, width - pad * 2), width / 2, pad);
  for (let r = 0; r < code.size; r++) {
    for (let c = 0; c < code.size; c++) {
      if (code.dark(r, c)) ctx.fillRect(pad + (c + margin) * cell, top + (r + margin) * cell, cell, cell);
    }
  }
  ctx.fillStyle = '#555';
  ctx.font = `${noteSize}px ${font}`;
  ctx.fillText(fit(ctx, note, width - pad * 2), width / 2, top + side + 16);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG'))), 'image/png'),
  );
}

/** Shorten text with an ellipsis until it fits the width. */
function fit(ctx: CanvasRenderingContext2D, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + '…').width > width) t = t.slice(0, -1);
  return t + '…';
}
