<script lang="ts">
  /**
   * Micro-diario facoltativo post-corsa (sforzo 1–5, tag rapidi, breve nota).
   * Salvato esclusivamente su `localStorage` del dispositivo.
   */
  import Icon from './Icon.svelte';
  import {
    DIARY_TAGS,
    EFFORT_OPTIONS,
    MAX_DIARY_NOTE_LENGTH,
    saveActivityDiary,
    type ActivityDiary,
    type DiaryTag,
    type EffortLevel,
  } from '../lib/local-log';

  interface Props {
    activityId: string;
    initialDiary?: ActivityDiary;
    onSaved?: (diary: ActivityDiary | undefined) => void;
  }

  let { activityId, initialDiary, onSaved }: Props = $props();

  let effort = $state<EffortLevel | undefined>(undefined);
  let selectedTags = $state<DiaryTag[]>([]);
  let note = $state('');
  let savedFeedback = $state(false);

  $effect(() => {
    effort = initialDiary?.effort;
    selectedTags = initialDiary?.tags ? [...initialDiary.tags] : [];
    note = initialDiary?.note ?? '';
    savedFeedback = false;
  });

  function toggleEffort(level: EffortLevel) {
    effort = effort === level ? undefined : level;
    savedFeedback = false;
  }

  function toggleTag(tag: DiaryTag) {
    if (selectedTags.includes(tag)) {
      selectedTags = selectedTags.filter((t) => t !== tag);
    } else {
      selectedTags = [...selectedTags, tag];
    }
    savedFeedback = false;
  }

  function handleSave(event: SubmitEvent) {
    event.preventDefault();
    const updated = saveActivityDiary(activityId, {
      effort,
      tags: selectedTags,
      note,
    });
    savedFeedback = true;
    onSaved?.(updated?.diary);
  }
</script>

<form class="diary-form" onsubmit={handleSave} novalidate>
  <div class="field">
    <span class="field-label">Sensazione di fatica (1–5)</span>
    <div class="effort-row" role="group" aria-label="Livello di fatica percepita">
      {#each EFFORT_OPTIONS as opt}
        <button
          type="button"
          class="effort-btn tabular"
          aria-pressed={effort === opt.level}
          aria-label="Fatica {opt.level} su 5: {opt.label}"
          onclick={() => toggleEffort(opt.level)}
        >
          <span class="effort-num">{opt.level}</span>
        </button>
      {/each}
    </div>
    {#if effort}
      <span class="field-hint">
        {EFFORT_OPTIONS.find((o) => o.level === effort)?.label}
      </span>
    {/if}
  </div>

  <div class="field">
    <span class="field-label">Condizioni (opzionali)</span>
    <div class="tag-wrap" role="group" aria-label="Condizioni della corsa">
      {#each DIARY_TAGS as tag}
        <button
          type="button"
          class="pill-btn tag-pill"
          aria-pressed={selectedTags.includes(tag.id)}
          onclick={() => toggleTag(tag.id)}
        >
          {tag.label}
        </button>
      {/each}
    </div>
  </div>

  <div class="field">
    <div class="field-label-row">
      <label class="field-label" for="diary-note-{activityId}">Nota breve (opzionale)</label>
      <span class="field-label-hint tabular">{note.length}/{MAX_DIARY_NOTE_LENGTH}</span>
    </div>
    <input
      id="diary-note-{activityId}"
      class="input"
      type="text"
      maxlength={MAX_DIARY_NOTE_LENGTH}
      bind:value={note}
      placeholder="Es. gambe leggere, buon ritmo nel finale"
      oninput={() => (savedFeedback = false)}
    />
  </div>

  <div class="row-between-wrap">
    <span class="field-hint">Salvato solo su questo telefono.</span>
    <button type="submit" class="btn btn-primary btn-sm">
      <Icon name={savedFeedback ? 'check' : 'edit'} size={17} />
      <span>{savedFeedback ? 'Nota salvata' : 'Salva nota'}</span>
    </button>
  </div>
</form>

<style>
  .diary-form {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .effort-row {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 0.4rem;
  }

  .effort-btn {
    min-height: 48px;
    border-radius: var(--radius-sm);
    border: 2px solid var(--border);
    background-color: var(--bg-card);
    color: var(--text);
    font-weight: 900;
    font-size: 1.05rem;
    cursor: pointer;
    touch-action: manipulation;
    transition: background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease;
  }

  .effort-btn[aria-pressed='true'] {
    background-color: var(--accent);
    border-color: var(--accent);
    color: var(--accent-text);
  }

  .tag-wrap {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }

  .tag-pill {
    min-height: 44px;
    padding: 0.4rem 0.75rem;
    font-size: 0.85rem;
  }
</style>
