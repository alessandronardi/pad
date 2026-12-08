/**
 * Generatore client-side di cartolina PNG (1080×1350 px, formato 4:5) su <canvas> 2D.
 * Zero librerie esterne, zero chiamate di rete, zero font remoti.
 */

import type { SessionMode } from '../types/rpc';
import type { LapSplitsAnalysis } from './analytics';
import { formatDistance, formatDuration, formatPace } from './pace';

export interface PostcardData {
  trackName: string;
  lapLengthM: number;
  nickname?: string;
  mode: SessionMode;
  laps: number;
  distanceM: number;
  durationMs: number;
  paceSecPerKm: number | null;
  isFreeRun: boolean;
  isPersonalRecord: boolean;
  rankMonth?: number | null;
  rankAll?: number | null;
  lapAnalysis?: LapSplitsAnalysis | null;
  completedAt?: Date;
}

const CARD_W = 1080;
const CARD_H = 1350;
const FONT_SANS = "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

const dateFmt = new Intl.DateTimeFormat('it-IT', {
  day: '2-digit',
  month: 'long',
  year: 'numeric',
});

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawBadge(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  bgColor: string,
  textColor: string,
  borderColor?: string,
): number {
  ctx.font = `800 26px ${FONT_SANS}`;
  const metrics = ctx.measureText(text);
  const padX = 24;
  const h = 52;
  const w = Math.ceil(metrics.width + padX * 2);

  drawRoundedRect(ctx, x, y, w, h, 26);
  ctx.fillStyle = bgColor;
  ctx.fill();
  if (borderColor) {
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  ctx.fillStyle = textColor;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(text, x + padX, y + h / 2 + 1);
  return w;
}

/**
 * Disegna la cartolina su un elemento `<canvas>` HTML (1080×1350 px).
 */
export function renderPostcardCanvas(data: PostcardData): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Contesto grafico Canvas 2D non disponibile.');
  }

  // Sfondo Performance Track (notturno sportivo ad alto contrasto)
  const bgGrad = ctx.createLinearGradient(0, 0, 0, CARD_H);
  bgGrad.addColorStop(0, '#0d1420');
  bgGrad.addColorStop(1, '#162235');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  // Barra superiore di accento (verde per PB, arancione pista altrimenti)
  ctx.fillStyle = data.isPersonalRecord ? '#22c55e' : '#f97316';
  ctx.fillRect(0, 0, CARD_W, 18);

  // Decorazione geometrica sottile ad anello (richiamo alla pista del parco)
  ctx.save();
  ctx.strokeStyle = 'rgba(249, 115, 22, 0.10)';
  ctx.lineWidth = 28;
  drawRoundedRect(ctx, 640, -90, 560, 340, 170);
  ctx.stroke();
  ctx.restore();

  const pad = 72;

  // Brand header
  ctx.fillStyle = '#fb923c';
  ctx.font = `800 28px ${FONT_SANS}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('PODISTI ANONIMI LORETO', pad, 68);

  ctx.fillStyle = '#f8fafc';
  ctx.font = `900 54px ${FONT_SANS}`;
  ctx.fillText(data.trackName.toUpperCase(), pad, 108);

  const runDate = dateFmt.format(data.completedAt ?? new Date());
  ctx.fillStyle = '#94a3b8';
  ctx.font = `600 28px ${FONT_SANS}`;
  ctx.fillText(runDate, pad, 178);

  // Badge modalità + stato
  const modeLabel = data.mode === 'run' ? 'CORSA' : 'CAMMINATA';
  const lapsLabel = data.laps === 1 ? '1 GIRO' : `${data.laps} GIRI`;
  let badgeX = pad;
  const badgeY = 238;

  const w1 = drawBadge(
    ctx,
    `${modeLabel} · ${lapsLabel}`,
    badgeX,
    badgeY,
    'rgba(249, 115, 22, 0.2)',
    '#fdba74',
    'rgba(249, 115, 22, 0.55)',
  );
  badgeX += w1 + 16;

  if (data.isPersonalRecord) {
    drawBadge(
      ctx,
      'NUOVO RECORD PERSONALE',
      badgeX,
      badgeY,
      'rgba(34, 197, 94, 0.22)',
      '#86efac',
      'rgba(34, 197, 94, 0.6)',
    );
  } else if (data.isFreeRun) {
    drawBadge(
      ctx,
      'ALLENAMENTO LIBERO',
      badgeX,
      badgeY,
      'rgba(148, 163, 184, 0.18)',
      '#e2e8f0',
      'rgba(148, 163, 184, 0.45)',
    );
  }

  // Card tempo principale
  const heroY = 332;
  const heroH = 260;
  drawRoundedRect(ctx, pad, heroY, CARD_W - pad * 2, heroH, 28);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#94a3b8';
  ctx.font = `800 26px ${FONT_SANS}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(
    data.isFreeRun ? 'TEMPO SESSIONE' : 'TEMPO UFFICIALE',
    CARD_W / 2,
    heroY + 34,
  );

  ctx.fillStyle = '#ffffff';
  ctx.font = `900 132px ${FONT_SANS}`;
  ctx.textBaseline = 'middle';
  ctx.fillText(formatDuration(data.durationMs, true), CARD_W / 2, heroY + 158);

  // Griglia metriche (Distanza, Passo medio, Classifica opzionale)
  const metricsY = heroY + heroH + 32;
  const hasRank = !data.isFreeRun && (data.rankMonth != null || data.rankAll != null);
  const cols = hasRank ? 3 : 2;
  const gap = 24;
  const boxW = Math.floor((CARD_W - pad * 2 - gap * (cols - 1)) / cols);
  const boxH = 152;

  const metricItems: Array<{ label: string; value: string }> = [
    { label: 'DISTANZA', value: formatDistance(data.distanceM) },
    { label: 'PASSO MEDIO', value: formatPace(data.paceSecPerKm) },
  ];
  if (hasRank) {
    const rankStr =
      data.rankMonth != null
        ? `#${data.rankMonth} mese`
        : data.rankAll != null
          ? `#${data.rankAll} sempre`
          : '—';
    metricItems.push({ label: 'CLASSIFICA', value: rankStr });
  }

  metricItems.forEach((item, idx) => {
    const bx = pad + idx * (boxW + gap);
    drawRoundedRect(ctx, bx, metricsY, boxW, boxH, 22);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = `800 22px ${FONT_SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(item.label, bx + boxW / 2, metricsY + 28);

    ctx.fillStyle = '#f8fafc';
    ctx.font = `900 ${hasRank ? 40 : 48}px ${FONT_SANS}`;
    ctx.textBaseline = 'middle';
    ctx.fillText(item.value, bx + boxW / 2, metricsY + 102);
  });

  // Mini grafico intertempi (se presenti)
  const chartY = metricsY + boxH + 36;
  const chartH = 290;
  if (data.lapAnalysis && data.lapAnalysis.laps.length > 0) {
    const analysis = data.lapAnalysis;
    drawRoundedRect(ctx, pad, chartY, CARD_W - pad * 2, chartH, 24);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#cbd5e1';
    ctx.font = `800 24px ${FONT_SANS}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('ANALISI GIRI', pad + 32, chartY + 26);

    ctx.fillStyle = '#94a3b8';
    ctx.font = `700 22px ${FONT_SANS}`;
    ctx.textAlign = 'right';
    ctx.fillText(
      `Veloce ${formatDuration(analysis.fastest.durationMs, true)} · Media ${formatDuration(analysis.averageMs, true)}`,
      CARD_W - pad - 32,
      chartY + 26,
    );

    const innerX = pad + 36;
    const innerY = chartY + 80;
    const innerW = CARD_W - pad * 2 - 72;
    const innerH = 155;

    const maxMs = Math.max(analysis.slowest.durationMs, 1);
    const barCount = Math.min(analysis.laps.length, 20);
    const displayedLaps = analysis.laps.slice(0, barCount);
    const stepW = innerW / barCount;
    const barW = Math.max(14, Math.min(54, stepW * 0.62));

    // Linea media tratteggiata
    const avgRatio = analysis.averageMs / maxMs;
    const avgLineY = innerY + innerH - avgRatio * innerH;
    ctx.save();
    ctx.strokeStyle = 'rgba(251, 146, 60, 0.7)';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(innerX, avgLineY);
    ctx.lineTo(innerX + innerW, avgLineY);
    ctx.stroke();
    ctx.restore();

    displayedLaps.forEach((lap, idx) => {
      const ratio = lap.durationMs / maxMs;
      const h = Math.max(16, ratio * innerH);
      const bx = innerX + idx * stepW + (stepW - barW) / 2;
      const by = innerY + innerH - h;

      const isFast =
        displayedLaps.length > 1 && lap.lapNumber === analysis.fastest.lapNumber;
      const isSlow =
        displayedLaps.length > 1 && lap.lapNumber === analysis.slowest.lapNumber;

      drawRoundedRect(ctx, bx, by, barW, h, 8);
      ctx.fillStyle = isFast ? '#22c55e' : isSlow ? '#f59e0b' : '#f97316';
      ctx.fill();

      if (barCount <= 12) {
        ctx.fillStyle = '#94a3b8';
        ctx.font = `700 20px ${FONT_SANS}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(`G${lap.lapNumber}`, bx + barW / 2, innerY + innerH + 10);
      }
    });
  }

  // Footer
  const footerY = CARD_H - 122;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(pad, footerY);
  ctx.lineTo(CARD_W - pad, footerY);
  ctx.stroke();

  ctx.fillStyle = '#e2e8f0';
  ctx.font = `800 28px ${FONT_SANS}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(data.nickname ? data.nickname : 'Podista anonimo', pad, footerY + 26);

  ctx.fillStyle = '#94a3b8';
  ctx.font = `600 24px ${FONT_SANS}`;
  ctx.textAlign = 'right';
  ctx.fillText(
    `1 giro ≈ ${data.lapLengthM} m · podistianonimiloreto`,
    CARD_W - pad,
    footerY + 30,
  );

  return canvas;
}

/**
 * Converte la cartolina in un `Blob` PNG pronto per condivisione o download.
 */
export async function generatePostcardBlob(data: PostcardData): Promise<Blob> {
  const canvas = renderPostcardCanvas(data);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error('Impossibile generare l\'immagine PNG.'));
      }
    }, 'image/png');
  });
}

function buildFileName(trackName: string, date: Date): string {
  const slug = trackName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'pal';
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `pal-${slug}-${y}${m}${d}.png`;
}

/**
 * Condivide la cartolina PNG tramite Web Share API (se supportata per file) oppure
 * avvia il download diretto del file `.png`.
 */
export async function shareOrDownloadPostcard(
  data: PostcardData,
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const blob = await generatePostcardBlob(data);
  const fileName = buildFileName(data.trackName, data.completedAt ?? new Date());

  if (
    typeof File !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function'
  ) {
    const file = new File([blob], fileName, { type: 'image/png' });
    if (navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: `Podisti Anonimi Loreto — ${data.trackName}`,
          text: `${data.mode === 'run' ? 'Corsa' : 'Camminata'} · ${formatDuration(data.durationMs, true)}`,
        });
        return 'shared';
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return 'cancelled';
        }
      }
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return 'downloaded';
}
