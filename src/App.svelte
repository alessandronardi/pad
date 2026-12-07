<script lang="ts">
  import { onMount } from 'svelte';
  import {
    LAP_LENGTH_M,
    LAPS_OPTIONS,
    MAX_PACE_S_PER_KM,
    MAX_SESSION_MIN,
    MIN_PACE_RUN_S_PER_KM,
    MIN_PACE_WALK_S_PER_KM,
    TRACK_ID,
    TRACK_NAME,
  } from './config';
  import {
    navigateTo,
    onRouteChange,
    parseRoute,
    stripQrFromLocation,
    type AppView,
    type ParsedRoute,
  } from './lib/router';
  import { getTrack, RpcError } from './lib/rpc';
  import {
    getCachedTrackInfo,
    getStoredCountdownSec,
    getStoredProfile,
    saveCachedTrackInfo,
    saveStoredCountdownSec,
    type StoredProfile,
  } from './lib/storage';
  import {
    getPendingFinishes,
    initSyncQueueLifecycle,
    onSyncQueueStatus,
  } from './lib/sync-queue';
  import { getTimerState, type ActiveTimerState } from './lib/timer';
  import type { SessionMode, TrackInfo } from './types/rpc';
  import Icon from './components/Icon.svelte';
  import PalLogo from './components/PalLogo.svelte';
  import HomeView from './views/HomeView.svelte';
  import LeaderboardView from './views/LeaderboardView.svelte';
  import OnboardingView from './views/OnboardingView.svelte';
  import PrivacyView from './views/PrivacyView.svelte';
  import ProfileView from './views/ProfileView.svelte';
  import ResultView from './views/ResultView.svelte';
  import TimerView, { type TimerFinishedOutcome } from './views/TimerView.svelte';

  function fallbackTrack(trackId: string): TrackInfo {
    return {
      id: trackId || TRACK_ID,
      name: TRACK_NAME,
      lap_length_m: LAP_LENGTH_M,
      min_pace_run_s_per_km: MIN_PACE_RUN_S_PER_KM,
      min_pace_walk_s_per_km: MIN_PACE_WALK_S_PER_KM,
      max_pace_s_per_km: MAX_PACE_S_PER_KM,
      max_session_min: MAX_SESSION_MIN,
      active: true,
    };
  }

  stripQrFromLocation();

  const initialRoute = parseRoute();
  const initialProfile = getStoredProfile();
  const initialTimer = getTimerState();

  let route = $state<ParsedRoute>(initialRoute);
  let profile = $state<StoredProfile | null>(initialProfile);
  let trackInfo = $state<TrackInfo>(
    getCachedTrackInfo(initialRoute.trackId) ?? fallbackTrack(initialRoute.trackId),
  );
  let activeTimer = $state<ActiveTimerState | null>(initialTimer);
  let lastOutcome = $state<TimerFinishedOutcome | null>(null);

  let selectedMode = $state<SessionMode>('run');
  let selectedLaps = $state<number>(LAPS_OPTIONS[1] ?? 3);
  let selectedCountdownSec = $state<number>(getStoredCountdownSec());
  let isWaking = $state(false);
  let pendingSyncCount = $state(getPendingFinishes().length);
  let previousNonPrivacyView = $state<AppView>('home');

  const effectiveView = $derived.by((): AppView => {
    if (route.view === 'privacy') return 'privacy';
    if (!profile) {
      if (route.view === 'leaderboard') return 'leaderboard';
      return 'onboarding';
    }
    if (route.view === 'onboarding') return 'home';
    if (route.view === 'timer' && !activeTimer) return 'home';
    if (route.view === 'result' && !lastOutcome) return 'home';
    return route.view;
  });

  function openView(view: AppView) {
    if (view === 'privacy' && effectiveView !== 'privacy') {
      previousNonPrivacyView = effectiveView;
    }
    navigateTo(view, trackInfo.id);
  }

  async function refreshTrack(trackId: string) {
    try {
      const fresh = await getTrack({ track_id: trackId });
      trackInfo = fresh;
      saveCachedTrackInfo(fresh);
      isWaking = false;
    } catch (err) {
      if (err instanceof RpcError && err.isWaking) {
        isWaking = true;
      }
    }
  }

  onMount(() => {
    if (initialTimer && initialProfile && initialRoute.view !== 'timer') {
      navigateTo('timer', initialTimer.trackId);
    }

    const stopRoute = onRouteChange((next) => {
      route = next;
      if (next.trackId !== trackInfo.id) {
        trackInfo = getCachedTrackInfo(next.trackId) ?? fallbackTrack(next.trackId);
        void refreshTrack(next.trackId);
      }
    });

    const stopSyncEvents = onSyncQueueStatus((event) => {
      pendingSyncCount = event.pendingCount;
      if (
        event.type === 'synced' &&
        lastOutcome?.kind === 'queued' &&
        lastOutcome.sessionId === event.session_id
      ) {
        lastOutcome = {
          kind: 'synced',
          mode: lastOutcome.mode,
          lapsTarget: lastOutcome.lapsTarget,
          result: event.result,
        };
      }
    });

    const stopQueueLifecycle = initSyncQueueLifecycle();
    void refreshTrack(route.trackId);

    return () => {
      stopRoute();
      stopSyncEvents();
      stopQueueLifecycle();
    };
  });
</script>

<div class="app-shell">
  <header class="top-bar">
    <div class="brand-block">
      <div class="brand-mark brand-mark-logo" aria-hidden="true">
        <PalLogo size={40} />
      </div>
      <div class="brand-copy">
        <p class="brand-title">Podisti Anonimi Loreto</p>
        <div class="brand-title-row">
          <span class="brand-kicker">{trackInfo.name}</span>
          <span class="track-pill tabular">{trackInfo.lap_length_m} m</span>
        </div>
      </div>
    </div>

    {#if effectiveView !== 'privacy'}
      <button
        type="button"
        class="btn btn-ghost btn-sm"
        onclick={() => openView('privacy')}
      >
        <Icon name="shield" size={18} />
        <span>Info e privacy</span>
      </button>
    {/if}
  </header>

  <main class="view-main">
    {#if effectiveView === 'privacy'}
      <PrivacyView onBack={() => openView(previousNonPrivacyView)} />
    {:else if effectiveView === 'onboarding'}
      <OnboardingView
        trackId={trackInfo.id}
        onComplete={(created) => {
          profile = created;
          openView('home');
        }}
      />
    {:else if effectiveView === 'timer' && profile && activeTimer}
      <TimerView
        {profile}
        {trackInfo}
        initialState={activeTimer}
        onFinished={(outcome) => {
          activeTimer = null;
          lastOutcome = outcome;
          openView('result');
        }}
        onDiscarded={() => {
          activeTimer = null;
          openView('home');
        }}
      />
    {:else if effectiveView === 'result' && lastOutcome}
      <ResultView
        {trackInfo}
        outcome={lastOutcome}
        onHome={() => openView('home')}
        onLeaderboard={() => openView('leaderboard')}
      />
    {:else if effectiveView === 'leaderboard'}
      <LeaderboardView
        {trackInfo}
        {profile}
        initialMode={selectedMode}
        initialLaps={selectedLaps}
        onBackHome={() => openView(profile ? 'home' : 'onboarding')}
      />
    {:else if effectiveView === 'profile' && profile}
      <ProfileView
        {profile}
        {trackInfo}
        onProfileUpdated={(updated) => {
          profile = updated;
        }}
        onProfileDeleted={() => {
          profile = null;
          activeTimer = null;
          lastOutcome = null;
          openView('onboarding');
        }}
        onBackHome={() => openView('home')}
      />
    {:else if profile}
      <HomeView
        {profile}
        {trackInfo}
        {selectedMode}
        {selectedLaps}
        {selectedCountdownSec}
        {isWaking}
        {pendingSyncCount}
        onSelectMode={(m) => (selectedMode = m)}
        onSelectLaps={(l) => (selectedLaps = l)}
        onSelectCountdown={(sec) => {
          selectedCountdownSec = sec;
          saveStoredCountdownSec(sec);
        }}
        onSessionStarted={(timer) => {
          activeTimer = timer;
          openView('timer');
        }}
        onOpenLeaderboard={() => openView('leaderboard')}
        onOpenProfile={() => openView('profile')}
        onRetryTrack={() => void refreshTrack(trackInfo.id)}
      />
    {/if}
  </main>

  <footer class="app-footer">
    <span class="tabular">
      Percorso {trackInfo.name} · Anello {trackInfo.lap_length_m} m · Zero tracciamento
    </span>
  </footer>
</div>

<style>
  .brand-copy {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .brand-title-row {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    flex-wrap: wrap;
  }
</style>
