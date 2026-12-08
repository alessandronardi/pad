<script lang="ts">
  /**
   * Matrice visiva della costanza (12 settimane × 7 giorni) + serie di settimane consecutive.
   * Accessibile: combina riempimento e dimensione/bordo del punto così non dipende dal solo colore.
   */
  import type { ConsistencyCalendarSummary } from '../lib/analytics';

  interface Props {
    summary: ConsistencyCalendarSummary;
  }

  let { summary }: Props = $props();

  const DAY_LABELS = ['L', 'M', 'M', 'G', 'V', 'S', 'D'];
  const LEFT_PAD = 22;
  const CELL = 18;
  const GAP = 5;
  const STEP = CELL + GAP;

  const svgWidth = $derived(LEFT_PAD + summary.weeks.length * STEP + 4);
  const svgHeight = 7 * STEP + 6;
</script>

<div class="calendar-wrap">
  <div class="metric-row tabular">
    <div class="metric-box" class:metric-streak={summary.currentWeekStreak > 0}>
      <span class="metric-label">Settimane di fila</span>
      <strong class="metric-val">{summary.currentWeekStreak}</strong>
      <span class="metric-sub">Record: {summary.bestWeekStreak}</span>
    </div>

    <div class="metric-box">
      <span class="metric-label">Giorni (30 gg)</span>
      <strong class="metric-val">{summary.activeDays30d}</strong>
      <span class="metric-sub">attivi</span>
    </div>

    <div class="metric-box">
      <span class="metric-label">Giorni (12 sett.)</span>
      <strong class="metric-val">{summary.activeDaysInRange}</strong>
      <span class="metric-sub">attivi</span>
    </div>
  </div>

  <svg
    viewBox="0 0 {svgWidth} {svgHeight}"
    width="100%"
    role="img"
    aria-label="Calendario costanza ultime {summary.weeks.length} settimane: {summary.activeDaysInRange} giorni attivi, {summary.currentWeekStreak} settimane consecutive"
  >
    <title>
      Costanza ultime {summary.weeks.length} settimane — {summary.activeDaysInRange} giorni attivi, serie attuale {summary.currentWeekStreak} settimane consecutive
    </title>

    {#each DAY_LABELS as label, rowIdx}
      <text
        x="8"
        y={rowIdx * STEP + CELL / 2 + 4}
        text-anchor="middle"
        class="cal-day-label"
      >
        {label}
      </text>
    {/each}

    {#each summary.weeks as weekCol, colIdx}
      {#each weekCol as cell, rowIdx}
        {@const x = LEFT_PAD + colIdx * STEP}
        {@const y = rowIdx * STEP + 2}
        <g>
          <title>
            {cell.label}: {cell.sessionsCount === 0
              ? 'nessuna attività'
              : `${cell.sessionsCount} ${cell.sessionsCount === 1 ? 'sessione' : 'sessioni'} · ${cell.laps} giri`}
          </title>
          <rect
            {x}
            {y}
            width={CELL}
            height={CELL}
            rx="4"
            fill={cell.isFuture
              ? 'transparent'
              : cell.level === 0
                ? 'var(--bg-elevated)'
                : cell.level === 1
                  ? 'var(--accent-soft)'
                  : cell.level === 2
                    ? 'var(--accent-vivid)'
                    : 'var(--go)'}
            stroke={cell.isToday
              ? 'var(--text)'
              : cell.isFuture
                ? 'var(--border)'
                : cell.level === 1
                  ? 'var(--accent)'
                  : cell.level === 0
                    ? 'var(--border)'
                    : 'transparent'}
            stroke-width={cell.isToday ? 2 : 1}
            stroke-dasharray={cell.isFuture ? '2 2' : undefined}
          />
          {#if cell.level === 1}
            <circle cx={x + CELL / 2} cy={y + CELL / 2} r="2.6" fill="var(--accent)" />
          {:else if cell.level === 2}
            <circle cx={x + CELL / 2} cy={y + CELL / 2} r="3.4" fill="var(--accent-text)" fill-opacity="0.9" />
          {:else if cell.level === 3}
            <path
              d="M {x + 5} {y + 9.5} L {x + 8} {y + 12.5} L {x + 13.5} {y + 6.5}"
              fill="none"
              stroke="var(--go-text)"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          {/if}
        </g>
      {/each}
    {/each}
  </svg>

  <div class="cal-legend" aria-hidden="true">
    <span class="cal-legend-item">
      <span class="swatch swatch-0"></span> Riposo
    </span>
    <span class="cal-legend-item">
      <span class="swatch swatch-1"></span> 1–4 giri
    </span>
    <span class="cal-legend-item">
      <span class="swatch swatch-2"></span> 5–9 giri
    </span>
    <span class="cal-legend-item">
      <span class="swatch swatch-3"></span> 10+ giri
    </span>
  </div>
</div>

<style>
  .calendar-wrap {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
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

  .metric-streak {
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
    font-size: 1.05rem;
    font-weight: 900;
    color: var(--text);
  }

  .metric-sub {
    font-size: 0.76rem;
    font-weight: 700;
    color: var(--text-muted);
  }

  .cal-day-label {
    font-size: 9.5px;
    font-weight: 800;
    fill: var(--text-muted);
  }

  .cal-legend {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.55rem 0.85rem;
    font-size: 0.76rem;
    font-weight: 700;
    color: var(--text-muted);
  }

  .cal-legend-item {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
  }

  .swatch {
    width: 12px;
    height: 12px;
    border-radius: 3px;
    display: inline-block;
    border: 1px solid var(--border);
  }

  .swatch-0 {
    background-color: var(--bg-elevated);
  }

  .swatch-1 {
    background-color: var(--accent-soft);
    border-color: var(--accent);
  }

  .swatch-2 {
    background-color: var(--accent-vivid);
    border-color: transparent;
  }

  .swatch-3 {
    background-color: var(--go);
    border-color: transparent;
  }
</style>
