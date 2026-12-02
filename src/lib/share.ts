export type ShareInput = {
  gameName: string;
  icon: string;
  score: number;
  best: number;
  isRecord: boolean;
  level: number;
  playerName: string;
};

const WIDTH = 1200;
const HEIGHT = 630;
const PAD = 72;

function format(value: number): string {
  return new Intl.NumberFormat('de-DE').format(Math.round(value));
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function glow(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, color: string) {
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
  gradient.addColorStop(0, color);
  gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

function draw(input: ShareInput): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas nicht verfügbar');

  const background = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
  background.addColorStop(0, '#06060c');
  background.addColorStop(0.55, '#0d0b1c');
  background.addColorStop(1, '#171034');
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  glow(ctx, 120, 90, 420, 'rgba(139, 92, 246, 0.38)');
  glow(ctx, 1080, 560, 460, 'rgba(34, 211, 238, 0.22)');

  /* Faint grid, matching the site background. */
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= WIDTH; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, HEIGHT);
    ctx.stroke();
  }
  for (let y = 0; y <= HEIGHT; y += 48) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(WIDTH, y);
    ctx.stroke();
  }

  /* Brand row */
  ctx.fillStyle = '#eceefb';
  ctx.font = '800 34px "Inter", "Segoe UI", system-ui, sans-serif';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('GOY', PAD, 96);
  const goyWidth = ctx.measureText('GOY').width;
  ctx.fillStyle = '#a78bfa';
  ctx.fillText(' BOY', PAD + goyWidth, 96);
  ctx.fillStyle = 'rgba(152, 160, 187, 0.9)';
  ctx.font = '600 20px "Inter", "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('CLICK. PLAY. HAVE FUN.', WIDTH - PAD, 92);
  ctx.textAlign = 'left';

  /* Icon tile */
  const tileY = 148;
  const tile = ctx.createLinearGradient(PAD, tileY, PAD + 132, tileY + 132);
  tile.addColorStop(0, 'rgba(139, 92, 246, 0.35)');
  tile.addColorStop(1, 'rgba(34, 211, 238, 0.18)');
  ctx.fillStyle = tile;
  roundedRect(ctx, PAD, tileY, 132, 132, 30);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.stroke();
  ctx.font = '72px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(input.icon, PAD + 66, tileY + 72);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  /* Game name + player */
  ctx.fillStyle = 'rgba(167, 139, 250, 0.95)';
  ctx.font = '700 22px "Inter", "Segoe UI", system-ui, sans-serif';
  ctx.fillText(input.gameName.toUpperCase(), PAD + 168, tileY + 32);

  ctx.fillStyle = '#eceefb';
  ctx.font = '800 58px "Inter", "Segoe UI", system-ui, sans-serif';
  ctx.fillText(input.gameName, PAD + 168, tileY + 96);

  ctx.fillStyle = '#98a0bb';
  ctx.font = '500 24px "Inter", "Segoe UI", system-ui, sans-serif';
  const player = input.playerName.trim() || 'Player One';
  ctx.fillText(`${player} · Level ${Math.max(1, Math.round(input.level))}`, PAD + 168, tileY + 132);

  /* Hero score */
  ctx.fillStyle = 'rgba(152, 160, 187, 0.85)';
  ctx.font = '700 20px "Inter", "Segoe UI", system-ui, sans-serif';
  ctx.fillText('PUNKTE', PAD, 356);

  const scoreGradient = ctx.createLinearGradient(PAD, 370, PAD + 620, 480);
  scoreGradient.addColorStop(0, '#c4b5fd');
  scoreGradient.addColorStop(0.6, '#67e8f9');
  scoreGradient.addColorStop(1, '#a3e635');
  ctx.fillStyle = scoreGradient;
  ctx.font = '900 132px "Inter", "Segoe UI", system-ui, sans-serif';
  ctx.fillText(format(input.score), PAD, 492);

  /* New-record badge */
  if (input.isRecord) {
    const label = 'NEUER REKORD';
    ctx.font = '800 22px "Inter", "Segoe UI", system-ui, sans-serif';
    const textWidth = ctx.measureText(label).width;
    const badgeX = PAD;
    const badgeY = 520;
    ctx.fillStyle = 'rgba(163, 230, 53, 0.18)';
    roundedRect(ctx, badgeX, badgeY, textWidth + 40, 44, 22);
    ctx.fill();
    ctx.strokeStyle = 'rgba(163, 230, 53, 0.55)';
    ctx.stroke();
    ctx.fillStyle = '#d9f99d';
    ctx.fillText(label, badgeX + 20, badgeY + 30);
  }

  /* Best value, right column */
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(152, 160, 187, 0.85)';
  ctx.font = '700 20px "Inter", "Segoe UI", system-ui, sans-serif';
  ctx.fillText('BESTWERT', WIDTH - PAD, 356);
  ctx.fillStyle = '#eceefb';
  ctx.font = '800 76px "Inter", "Segoe UI", system-ui, sans-serif';
  ctx.fillText(format(Math.max(input.best, input.score)), WIDTH - PAD, 434);
  ctx.textAlign = 'left';

  /* Footer */
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.beginPath();
  ctx.moveTo(PAD, 566);
  ctx.lineTo(WIDTH - PAD, 566);
  ctx.stroke();
  ctx.fillStyle = 'rgba(152, 160, 187, 0.9)';
  ctx.font = '500 20px "Inter", "Segoe UI", system-ui, sans-serif';
  ctx.fillText('mrxennt.github.io/goy-boy', PAD, 600);
  ctx.textAlign = 'right';
  ctx.fillText('Spiele ohne Anmeldung', WIDTH - PAD, 600);
  ctx.textAlign = 'left';

  return canvas;
}

function toBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), 'image/png');
    } catch {
      resolve(null);
    }
  });
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function shareText(input: ShareInput): string {
  const record = input.isRecord ? ' – neuer Rekord!' : '';
  return `🕹️ ${input.gameName}: ${format(input.score)} Punkte${record} · GOY BOY`;
}

/**
 * Paints the finished run as a 1200×630 image and hands it to the share sheet,
 * the downloads folder or the clipboard — whichever the device supports.
 */
export async function shareResult(input: ShareInput): Promise<'shared' | 'downloaded' | 'copied' | 'failed'> {
  const text = shareText(input);
  const safeName = input.gameName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'spiel';
  const filename = `goyboy-${safeName}-${Math.round(input.score)}.png`;

  try {
    const canvas = draw(input);
    const blob = await toBlob(canvas);
    if (!blob) throw new Error('Kein Bild erzeugt');

    const file = new File([blob], filename, { type: 'image/png' });
    const nav = navigator as Navigator & {
      canShare?: (data?: ShareData) => boolean;
      share?: (data?: ShareData) => Promise<void>;
    };

    if (nav.share && nav.canShare?.({ files: [file] })) {
      try {
        await nav.share({ files: [file], title: 'GOY BOY', text });
        return 'shared';
      } catch (error) {
        if ((error as DOMException | undefined)?.name === 'AbortError') return 'failed';
        /* sharing failed for another reason — fall back to the download */
      }
    }

    download(blob, filename);
    return 'downloaded';
  } catch {
    try {
      await navigator.clipboard.writeText(text);
      return 'copied';
    } catch {
      return 'failed';
    }
  }
}
