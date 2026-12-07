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
  const H = 104;
  const PAD_X = 14;
  const PAD_Y = 18;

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
          : PAD_Y + ((pt.durationMs - minMs) / span) * (H - PAD_Y * 2);
      return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), pt };
    });

    return {
      coords,
      polyline: coords.map((c) => `${c.x},${c.y}`).join(' '),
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
      height="104"
      role="img"
      aria-label={title}
    >
      <title>{title}: migliore {formatValue(stats.best.durationMs)}, ultimo {formatValue(stats.last.durationMs)}</title>
      <line
        x1={PAD_X}
        y1={stats.coords[stats.bestIdx].y}
        x2={W - PAD_X}
        y2={stats.coords[stats.bestIdx].y}
        stroke="currentColor"
        stroke-opacity="0.22"
        stroke-dasharray="4 4"
      />
      {#if stats.coords.length > 1}
        <polyline
          fill="none"
          stroke="var(--accent)"
          stroke-width="3"
          stroke-linecap="round"
          stroke-linejoin="round"
          points={stats.polyline}
        />
      {/if}
      {#each stats.coords as c, idx}
        <circle
          cx={c.x}
          cy={c.y}
          r={idx === stats.bestIdx ? 5.5 : 3.5}
          fill={idx === stats.bestIdx ? 'var(--go)' : 'var(--accent)'}
          stroke="var(--bg)"
          stroke-width="1.5"
        />
      {/each}
    </svg>
    <div class="sparkline-legend tabular">
      <span>Prima: <strong>{formatValue(stats.first.durationMs)}</strong></span>
      <span>Migliore: <strong>{formatValue(stats.best.durationMs)}</strong></span>
      <span>Ultima: <strong>{formatValue(stats.last.durationMs)}</strong></span>
    </div>
  </div>
{:else}
  <p class="field-hint">Completa almeno una sessione valida per vedere il grafico.</p>
{/if}

<style>
  .sparkline-wrap {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }

  .sparkline-legend {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.5rem;
    font-size: 0.85rem;
    color: var(--text-muted);
  }
</style>
