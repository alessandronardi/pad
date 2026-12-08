<script lang="ts">
  /**
   * Riepilogo e grafico a barre SVG degli intertempi per giro (veloce, lento, media).
   * Zero librerie esterne, palette coerente con il design system Performance Track.
   */
  import type { LapSplitsAnalysis } from '../lib/analytics';
  import { formatDuration } from '../lib/pace';

  interface Props {
    analysis: LapSplitsAnalysis;
    compact?: boolean;
  }

  let { analysis, compact = false }: Props = $props();

  const W = 320;
  const H = 118;
  const PAD_X = 12;
  const PAD_TOP = 20;
  const PAD_BOTTOM = 22;
  const PLOT_H = H - PAD_TOP - PAD_BOTTOM;

  const chart = $derived.by(() => {
    const count = analysis.laps.length;
    if (count < 2) return null;

    const minMs = analysis.fastest.durationMs;
    const maxMs = analysis.slowest.durationMs;
    // Scala leggermente compressa verso il basso per rendere leggibili anche differenze di pochi secondi
    const floorMs = Math.max(0, minMs - Math.max((maxMs - minMs) * 0.45, minMs * 0.12));
    const span = Math.max(1, maxMs - floorMs);

    const slotW = (W - PAD_X * 2) / count;
    const barW = Math.max(10, Math.min(34, slotW * 0.66));

    const bars = analysis.laps.map((lap, idx) => {
      const ratio = Math.max(0.14, (lap.durationMs - floorMs) / span);
      const height = Math.max(10, ratio * PLOT_H);
      const x = PAD_X + idx * slotW + (slotW - barW) / 2;
      const y = PAD_TOP + (PLOT_H - height);
      const isFastest = lap.lapNumber === analysis.fastest.lapNumber;
      const isSlowest = lap.lapNumber === analysis.slowest.lapNumber && maxMs > minMs;
      return {
        lap,
        x: Number(x.toFixed(1)),
        y: Number(y.toFixed(1)),
        w: Number(barW.toFixed(1)),
        h: Number(height.toFixed(1)),
        cx: Number((x + barW / 2).toFixed(1)),
        isFastest,
        isSlowest,
      };
    });

    const avgRatio = Math.max(0.14, (analysis.averageMs - floorMs) / span);
    const avgY = Number((PAD_TOP + (PLOT_H - avgRatio * PLOT_H)).toFixed(1));

    return { bars, avgY };
  });
</script>

<div class="splits-analysis" class:is-compact={compact}>
  {#if !analysis.isComplete}
    <p class="field-hint">
      Analisi calcolata sui {analysis.laps.length} {analysis.laps.length === 1 ? 'giro registrato' : 'giri registrati'}.
    </p>
  {/if}

  <div class="metric-row tabular">
    <div class="metric-box metric-best">
      <span class="metric-label">Giro veloce</span>
      <strong class="metric-val">{formatDuration(analysis.fastest.durationMs, true)}</strong>
      <span class="metric-sub">Giro {analysis.fastest.lapNumber}</span>
    </div>

    <div class="metric-box">
      <span class="metric-label">Media giro</span>
      <strong class="metric-val">{formatDuration(analysis.averageMs, true)}</strong>
      <span class="metric-sub">
        Scarto {formatDuration(analysis.spreadMs, true)}
      </span>
    </div>

    <div class="metric-box">
      <span class="metric-label">Giro lento</span>
      <strong class="metric-val">{formatDuration(analysis.slowest.durationMs, true)}</strong>
      <span class="metric-sub">Giro {analysis.slowest.lapNumber}</span>
    </div>
  </div>

  {#if chart}
    <svg
      viewBox="0 0 {W} {H}"
      width="100%"
      height={H}
      role="img"
      aria-label="Grafico tempi per giro: più veloce giro {analysis.fastest.lapNumber} in {formatDuration(analysis.fastest.durationMs, true)}, media {formatDuration(analysis.averageMs, true)}, più lento giro {analysis.slowest.lapNumber} in {formatDuration(analysis.slowest.durationMs, true)}"
    >
      <title>
        Tempi per giro — Veloce: {formatDuration(analysis.fastest.durationMs, true)} (G{analysis.fastest.lapNumber}), Media: {formatDuration(analysis.averageMs, true)}, Lento: {formatDuration(analysis.slowest.durationMs, true)} (G{analysis.slowest.lapNumber})
      </title>

      {#each chart.bars as bar}
        <rect
          x={bar.x}
          y={bar.y}
          width={bar.w}
          height={bar.h}
          rx="4"
          fill={bar.isFastest
            ? 'var(--go)'
            : bar.isSlowest
              ? 'var(--warn-border)'
              : 'var(--accent-vivid)'}
          fill-opacity={bar.isFastest || bar.isSlowest ? 0.92 : 0.78}
        />
        {#if bar.isFastest}
          <circle cx={bar.cx} cy={Math.max(8, bar.y - 6)} r="3.2" fill="var(--go)" />
        {/if}
        <text
          x={bar.cx}
          y={H - 6}
          text-anchor="middle"
          class="svg-axis-label"
        >
          G{bar.lap.lapNumber}
        </text>
      {/each}

      <line
        x1={PAD_X}
        y1={chart.avgY}
        x2={W - PAD_X}
        y2={chart.avgY}
        stroke="var(--text)"
        stroke-opacity="0.55"
        stroke-width="1.5"
        stroke-dasharray="4 3"
      />
      <text
        x={W - PAD_X}
        y={Math.max(11, chart.avgY - 4)}
        text-anchor="end"
        class="svg-avg-label"
      >
        media
      </text>
    </svg>
  {/if}
</div>

<style>
  .splits-analysis {
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
  }

  .metric-row {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.45rem;
  }

  .metric-box {
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
    padding: 0.45rem 0.5rem;
    border-radius: var(--radius-sm);
    background-color: var(--bg-elevated);
    border: 1px solid var(--border);
  }

  .metric-best {
    background-color: var(--go-soft);
    border-color: var(--go);
  }

  .metric-label {
    font-size: 0.7rem;
    font-weight: 800;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--text-muted);
  }

  .metric-val {
    font-size: 0.95rem;
    font-weight: 900;
    color: var(--text);
  }

  .metric-sub {
    font-size: 0.76rem;
    font-weight: 700;
    color: var(--text-muted);
  }

  .svg-axis-label {
    font-size: 10px;
    font-weight: 700;
    fill: var(--text-muted);
  }

  .svg-avg-label {
    font-size: 9.5px;
    font-weight: 800;
    fill: var(--text-muted);
  }
</style>
