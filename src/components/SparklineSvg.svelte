<script lang="ts">
  /**
   * Sparkline SVG leggero e accessibile (zero librerie esterne) per mostrare
   * l'andamento dei tempi nelle sessioni su una data distanza.
   */
  export interface SparklinePoint {
    label: string;
    durationMs: number;
  }

  interface Props {
    points: SparklinePoint[];
    title?: string;
    formatValue?: (ms: number) => string;
  }

  let {
    points,
    title = 'Andamento tempi recenti',
    formatValue = (ms: number) => `${Math.round(ms / 1000)} s`,
  }: Props = $props();

  const W = 320;
  const H = 112;
  const PAD_X = 14;
  const PAD_Y = 18;
  const BASE_Y = H - 8;

  const stats = $derived.by(() => {
    if (points.length === 0) return null;
    let minMs = points[0].durationMs;
    let maxMs = points[0].durationMs;
    let bestIdx = 0;

    for (let i = 1; i < points.length; i++) {
      if (points[i].durationMs < minMs) {
        minMs = points[i].durationMs;
        bestIdx = i;
      }
      if (points[i].durationMs > maxMs) {
        maxMs = points[i].durationMs;
      }
    }

    const span = maxMs - minMs;
    const coords = points.map((pt, i) => {
      const x =
        points.length === 1
          ? W / 2
          : PAD_X + (i / (points.length - 1)) * (W - PAD_X * 2);
      // Tempo più veloce (minore) in alto per rendere intuitivo il miglioramento
      const y =
        span === 0
          ? H / 2
          : PAD_Y + ((pt.durationMs - minMs) / span) * (H - PAD_Y * 2 - 4);
      return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), pt };
    });

    const polyline = coords.map((c) => `${c.x},${c.y}`).join(' ');
    const areaPath =
      coords.length > 1
        ? `M ${coords[0].x} ${BASE_Y} L ${coords.map((c) => `${c.x} ${c.y}`).join(' L ')} L ${coords[coords.length - 1].x} ${BASE_Y} Z`
        : '';

    return {
      coords,
      polyline,
      areaPath,
      bestIdx,
      best: points[bestIdx],
      first: points[0],
      last: points[points.length - 1],
    };
  });
</script>

{#if stats}
  <div class="sparkline-wrap">
    <svg
      viewBox="0 0 {W} {H}"
      width="100%"
      height={H}
      role="img"
      aria-label={title}
    >
      <title>{title}: migliore {formatValue(stats.best.durationMs)}, ultimo {formatValue(stats.last.durationMs)}</title>
      <defs>
        <linearGradient id="sparkline-area-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="var(--accent-vivid)" stop-opacity="0.24" />
          <stop offset="100%" stop-color="var(--accent-vivid)" stop-opacity="0.0" />
        </linearGradient>
      </defs>

      <line
        x1={PAD_X}
        y1={stats.coords[stats.bestIdx].y}
        x2={W - PAD_X}
        y2={stats.coords[stats.bestIdx].y}
        stroke="var(--go)"
        stroke-opacity="0.45"
        stroke-width="1.5"
        stroke-dasharray="4 4"
      />

      {#if stats.coords.length > 1}
        <path d={stats.areaPath} fill="url(#sparkline-area-grad)" />
        <polyline
          fill="none"
          stroke="var(--accent-vivid)"
          stroke-width="3"
          stroke-linecap="round"
          stroke-linejoin="round"
          points={stats.polyline}
        />
      {/if}

      {#each stats.coords as c, idx}
        {#if idx === stats.bestIdx}
          <circle
            cx={c.x}
            cy={c.y}
            r="8.5"
            fill="var(--go)"
            fill-opacity="0.22"
          />
          <circle
            cx={c.x}
            cy={c.y}
            r="5"
            fill="var(--go)"
            stroke="var(--bg-card)"
            stroke-width="2"
          />
        {:else}
          <circle
            cx={c.x}
            cy={c.y}
            r="3.5"
            fill="var(--accent-vivid)"
            stroke="var(--bg-card)"
            stroke-width="1.5"
          />
        {/if}
      {/each}
    </svg>

    <div class="sparkline-legend tabular">
      <div class="sparkline-metric">
        <span class="sparkline-label">Prima:</span>
        <strong class="sparkline-val">{formatValue(stats.first.durationMs)}</strong>
      </div>
      <div class="sparkline-metric sparkline-metric-best">
        <span class="sparkline-label">Migliore:</span>
        <strong class="sparkline-val">{formatValue(stats.best.durationMs)}</strong>
      </div>
      <div class="sparkline-metric">
        <span class="sparkline-label">Ultima:</span>
        <strong class="sparkline-val">{formatValue(stats.last.durationMs)}</strong>
      </div>
    </div>
  </div>
{:else}
  <p class="field-hint">Completa almeno una sessione valida per vedere il grafico.</p>
{/if}

<style>
  .sparkline-wrap {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .sparkline-legend {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.45rem;
  }

  .sparkline-metric {
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
    padding: 0.45rem 0.55rem;
    border-radius: var(--radius-sm);
    background-color: var(--bg-elevated);
    border: 1px solid var(--border);
  }

  .sparkline-metric-best {
    background-color: var(--go-soft);
    border-color: var(--go);
  }

  .sparkline-label {
    font-size: 0.72rem;
    font-weight: 800;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--text-muted);
  }

  .sparkline-val {
    font-size: 0.95rem;
    font-weight: 900;
    color: var(--text);
  }
</style>
