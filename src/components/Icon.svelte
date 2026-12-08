<script lang="ts" module>
  export type IconName =
    | 'track'
    | 'run'
    | 'walk'
    | 'lap'
    | 'play'
    | 'stop'
    | 'bolt'
    | 'podium'
    | 'trophy'
    | 'medal'
    | 'flag'
    | 'share'
    | 'user'
    | 'shield'
    | 'key'
    | 'copy'
    | 'check'
    | 'undo'
    | 'chevron-left'
    | 'chevron-down'
    | 'alert'
    | 'trash'
    | 'qr'
    | 'camera'
    | 'calendar'
    | 'target'
    | 'download'
    | 'upload'
    | 'edit'
    | 'image'
    | 'users';
</script>

<script lang="ts">
  interface Props {
    name: IconName;
    size?: number;
  }

  let { name, size = 20 }: Props = $props();
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="2.1"
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
  class="icon"
>
  {#if name === 'track'}
    <rect x="2.5" y="5.5" width="19" height="13" rx="6.5" />
    <rect x="6" y="9" width="12" height="6" rx="3" />
    <line x1="12" y1="5.5" x2="12" y2="9" />
  {:else if name === 'run'}
    <circle cx="15" cy="4.5" r="2" />
    <path d="M9.5 9.5 13 8l2.5 3 3.5 1" />
    <path d="M13 8l-2 5.5 4 2.5-1.5 4.5" />
    <path d="M11 13.5 7 16l-2.5 3.5" />
  {:else if name === 'walk'}
    <circle cx="13" cy="4.5" r="2" />
    <path d="M12.5 8.5 10.5 14l-3 6.5" />
    <path d="M12.5 8.5 14.5 14l2.5 6.5" />
    <path d="M9 12l3.5-3.5 3.5 2.5" />
  {:else if name === 'lap'}
    <path d="M5 3v18" />
    <path d="M5 4h11l-2.5 4.5L16 13H5" />
  {:else if name === 'play'}
    <polygon points="7 4.5 19.5 12 7 19.5 7 4.5" />
  {:else if name === 'stop'}
    <rect x="5.5" y="5.5" width="13" height="13" rx="2.5" />
  {:else if name === 'bolt'}
    <polygon points="13 2.5 4.5 13.5 11.5 13.5 10.5 21.5 19.5 10.5 12.5 10.5 13 2.5" />
  {:else if name === 'podium'}
    <path d="M3 20v-6h5v6" />
    <path d="M8 20V8h8v12" />
    <path d="M16 20v-9h5v9" />
    <line x1="2" y1="20" x2="22" y2="20" />
  {:else if name === 'trophy'}
    <path d="M7 4h10v5a5 5 0 0 1-10 0V4Z" />
    <path d="M7 6H4v2.5A3.5 3.5 0 0 0 7.5 12" />
    <path d="M17 6h3v2.5A3.5 3.5 0 0 1 16.5 12" />
    <path d="M12 14v5" />
    <path d="M8 19h8" />
  {:else if name === 'medal'}
    <path d="M8 3h8l-2 6h-4L8 3Z" />
    <circle cx="12" cy="15" r="5" />
    <path d="M12 12.5v5" />
  {:else if name === 'flag'}
    <path d="M5 3v18" />
    <path d="M5 4.5h12.5l-2 4.5 2 4.5H5" />
  {:else if name === 'share'}
    <path d="M12 15V4" />
    <path d="M7.5 8.5 12 4l4.5 4.5" />
    <path d="M4.5 14.5v4a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-4" />
  {:else if name === 'user'}
    <circle cx="12" cy="8" r="4" />
    <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
  {:else if name === 'shield'}
    <path d="M12 3 4.5 6.5v5.5c0 4.8 3.2 8.2 7.5 9.5 4.3-1.3 7.5-4.7 7.5-9.5V6.5L12 3Z" />
    <path d="M9.5 12.2 11.3 14l3.5-3.8" />
  {:else if name === 'key'}
    <circle cx="8" cy="15" r="4" />
    <path d="M11 12 19.5 3.5" />
    <path d="M16.5 6.5 19 9" />
    <path d="M14 9l2.5 2.5" />
  {:else if name === 'copy'}
    <rect x="9" y="9" width="11" height="11" rx="2" />
    <path d="M5 15H4.5A1.5 1.5 0 0 1 3 13.5v-9A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5V5" />
  {:else if name === 'check'}
    <polyline points="4.5 12.5 9.5 17.5 19.5 7" />
  {:else if name === 'undo'}
    <path d="M9 7H4v5" />
    <path d="M4 12a8 8 0 1 1 2.3 5.7" />
  {:else if name === 'chevron-left'}
    <polyline points="15 5 8 12 15 19" />
  {:else if name === 'chevron-down'}
    <polyline points="5 9 12 16 19 9" />
  {:else if name === 'alert'}
    <circle cx="12" cy="12" r="9" />
    <line x1="12" y1="8" x2="12" y2="12.5" />
    <line x1="12" y1="16" x2="12.01" y2="16" />
  {:else if name === 'trash'}
    <path d="M4 6.5h16" />
    <path d="M9.5 6.5V4.5A1.5 1.5 0 0 1 11 3h2a1.5 1.5 0 0 1 1.5 1.5v2" />
    <path d="M6.5 6.5 7.5 19.5A1.5 1.5 0 0 0 9 21h6a1.5 1.5 0 0 0 1.5-1.5l1-13" />
    <line x1="10" y1="11" x2="10" y2="16.5" />
    <line x1="14" y1="11" x2="14" y2="16.5" />
  {:else if name === 'qr'}
    <rect x="3.5" y="3.5" width="6" height="6" rx="1" />
    <rect x="14.5" y="3.5" width="6" height="6" rx="1" />
    <rect x="3.5" y="14.5" width="6" height="6" rx="1" />
    <path d="M14.5 14.5h2v2h-2z" />
    <path d="M18.5 14.5h2v2" />
    <path d="M14.5 18.5h2v2" />
    <path d="M18.5 18.5h2v2h-2" />
  {:else if name === 'camera'}
    <path d="M3.5 8.5A2 2 0 0 1 5.5 6.5h2.2l1.4-2h5.8l1.4 2h2.2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-9Z" />
    <circle cx="12" cy="13" r="3.5" />
  {:else if name === 'calendar'}
    <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
    <line x1="8" y1="3" x2="8" y2="7" />
    <line x1="16" y1="3" x2="16" y2="7" />
    <line x1="3.5" y1="10" x2="20.5" y2="10" />
  {:else if name === 'target'}
    <circle cx="12" cy="12" r="8.5" />
    <circle cx="12" cy="12" r="4.5" />
    <circle cx="12" cy="12" r="1.2" fill="currentColor" />
  {:else if name === 'download'}
    <path d="M12 4v11" />
    <path d="M7.5 11.5 12 16l4.5-4.5" />
    <path d="M4.5 17.5v2a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-2" />
  {:else if name === 'upload'}
    <path d="M12 16V5" />
    <path d="M7.5 9.5 12 5l4.5 4.5" />
    <path d="M4.5 17.5v2a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-2" />
  {:else if name === 'edit'}
    <path d="M4 20h4l10.5-10.5a2 2 0 0 0-2.8-2.8L5.2 17.2 4 20Z" />
  {:else if name === 'image'}
    <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
    <circle cx="9" cy="10" r="1.6" />
    <path d="m20.5 15.5-4.5-4.5-6 6" />
    <path d="m11.5 15.5-2.5-2.5-5.5 5.5" />
  {:else if name === 'users'}
    <circle cx="9" cy="8.5" r="3.2" />
    <path d="M3 19.5a6 6 0 0 1 12 0" />
    <circle cx="16.5" cy="9.5" r="2.5" />
    <path d="M15.5 19.5h5.5a4.5 4.5 0 0 0-4.5-4.5" />
  {/if}
</svg>

<style>
  .icon {
    flex-shrink: 0;
    display: inline-block;
    vertical-align: middle;
  }
</style>
