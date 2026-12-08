<script lang="ts">
  /**
   * Istogramma SVG leggero del volume settimanale (giri completati e distanza stimata).
   */
  import type { WeeklyVolumeSummary } from '../lib/analytics';
  import { formatDistance } from '../lib/pace';

  interface Props {
    summary: WeeklyVolumeSummary;
  }

  let { summary }: Props = $props();

  const W = 320;
  const H = 128;
  const PAD_X = 8;
  const PAD_TOP = 22;
  const PAD_BOTTOM = 24;
  const PLOT_H = H - PAD_TOP - PAD_BOTTOM;

  const bars = $derived.by(() => {
    const count = summary.weeks.length;
    if (count === 0) return [];
    const maxVal = Math.max(1, summary.maxLaps);
    const slotW = (W - PAD_X * 2) / count;
    const barW = Math.max(14, Math.min(28, slotW * 0.64));

    return summary.weeks.map((wk, idx) => {
      const ratio = wk.laps > 0 ? Math.max(0.08, wk.laps / maxVal) : 0;
      const height = wk.laps > 0 ? Math.max(6, ratio * PLOT_H) : 3;
      const x = PAD_X + idx * slotW + (slotW - barW) / 2;
      const y = PAD_TOP + (PLOT_H - height);
      const shortLabel = wk.isCurrentWeek ? 'Questa' : wk.label.split(' ')[0];
      return {
        wk,
        x: Number(x.toFixed(1)),
        y: Number(y.toFixed(1)),
        w: Number(barW.toFixed(1)),
        h: Number(height.toFixed(1)),
        cx: Number((x + barW / 2).toFixed(1)),
        shortLabel,
      };
    });
  });

  const currentWeek = $derived(summary.weeks[summary.weeks.length - 1] ?? null);
</script>

<div class="volume-wrap">
  {#if summary.totalLaps === 0 && summary.totalDistanceM === 0}
    <p class="field-hint">Completa una sessione per visualizzare il volume settimanale.</p>
  {:else}
    <svg
      viewBox="0 0 {W} {H}"
      width="100%"
      height={H}
      role="img"
      aria-label="Volume settimanale delle ultime {summary.weeks.length} settimane: totale {summary.totalLaps} giri, circa {formatDistance(summary.totalDistanceM)}"
    >
      <title>
        Volume settimanale ({summary.weeks.length} settimane): {summary.totalLaps} giri ({formatDistance(summary.totalDistanceM)})
      </title>

      <line
        x1={PAD_X}
        y1={PAD_TOP + PLOT_H}
        x2={W - PAD_X}
        y2={PAD_TOP + PLOT_H}
        stroke="var(--border)"
        stroke-width="1"
      />

      {#each bars as bar}
        <rect
          x={bar.x}
          y={bar.y}
          width={bar.w}
          height={bar.h}
          rx="4"
          fill={bar.wk.laps === 0
            ? 'var(--border)'
            : bar.wk.isCurrentWeek
              ? 'var(--go)'
              : 'var(--accent-vivid)'}
          fill-opacity={bar.wk.laps === 0 ? 0.55 : bar.wk.isCurrentWeek ? 0.95 : 0.78}
        />

        {#if bar.wk.laps > 0}
          <text
            x={bar.cx}
            y={Math.max(12, bar.y - 5)}
            text-anchor="middle"
            class="svg-val-label"
          >
            {bar.wk.laps}
          </text>
        {/if}

        <text
          x={bar.cx}
          y={H - 6}
          text-anchor="middle"
          class="svg-axis-label"
          class:is-current={bar.wk.isCurrentWeek}
        >
          {bar.shortLabel}
        </text>
      {/each}
    </svg>

    <div class="stat-grid tabular">
      <div class="stat-box">
        <span class="stat-label">Questa settimana</span>
        <span class="stat-value">
          {currentWeek ? `${currentWeek.laps} ${currentWeek.laps === 1 ? 'giro' : 'giri'}` : '0 giri'}
        </span>
        <span class="field-hint">
          {currentWeek ? formatDistance(currentWeek.distanceM) : '0 m'}
        </span>
      </div>

      <div class="stat-box">
        <span class="stat-label">Ultime {summary.weeks.length} settimane</span>
        <span class="stat-value">{summary.totalLaps} giri</span>
        <span class="field-hint">Stima {formatDistance(summary.totalDistanceM)}</span>
      </div>
    </div>
  {/if}
</div>

<style>
  .volume-wrap {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
  }

  .svg-val-label {
    font-size: 10px;
    font-weight: 800;
    fill: var(--text);
  }

  .svg-axis-label {
    font-size: 9.5px;
    font-weight: 700;
    fill: var(--text-muted);
  }

  .svg-axis-label.is-current {
    font-weight: 900;
    fill: var(--text);
  }
</style>
