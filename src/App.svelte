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
  import { computeWeeklyGoalProgress } from './lib/analytics';
  import {
    getLocalActivities,
    getWeeklyGoal,
    upsertLocalActivity,
    type LocalActivityEntry,
    type WeeklyGoal,
  } from './lib/local-log';
  import { equivalentDistanceM } from './lib/pace';
  import {
    navigateTo,
    onRouteChange,
    parseRoute,
    stripQrFromLocation,
    type AppView,
    type ParsedRoute,
  } from './lib/router';
  import { getCollectiveStats, getTrack, RpcError } from './lib/rpc';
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
  import type { CollectiveTotals, SessionMode, TrackInfo } from './types/rpc';
  import Icon from './components/Icon.svelte';
  import PalLogo from './components/PalLogo.svelte';
  import HomeView from './views/HomeView.svelte';
  import LeaderboardView, { type LeaderboardTab } from './views/LeaderboardView.svelte';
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
  let localActivities = $state<LocalActivityEntry[]>(getLocalActivities(initialRoute.trackId));
  let weeklyGoal = $state<WeeklyGoal | null>(getWeeklyGoal());
  let parkMonthTotals = $state<CollectiveTotals | null>(null);
  let leaderboardInitialTab = $state<LeaderboardTab>('times');

  const weeklyGoalProgress = $derived(
    weeklyGoal ? computeWeeklyGoalProgress(localActivities, weeklyGoal) : null,
  );

  function refreshLocalData(targetTrackId: string = trackInfo.id) {
    localActivities = getLocalActivities(targetTrackId);
    weeklyGoal = getWeeklyGoal();
  }

  function recordFinishedOutcomeLocally(outcome: TimerFinishedOutcome) {
    const id = outcome.kind === 'synced' ? outcome.result.session_id : outcome.sessionId;
    const durationMs =
      outcome.kind === 'synced'
        ? outcome.result.duration_ms
        : outcome.kind === 'free'
          ? outcome.durationMs
          : outcome.clientDurationMs;
    const status =
      outcome.kind === 'synced'
        ? outcome.result.status
        : outcome.kind === 'free'
          ? 'valid'
          : 'unverified';
    const source = outcome.kind === 'free' ? 'free_run' : 'qr_session';

    upsertLocalActivity({
      id,
      trackId: trackInfo.id,
      source,
      mode: outcome.mode,
      laps: outcome.lapsTarget,
      distanceM: equivalentDistanceM(outcome.lapsTarget, trackInfo.lap_length_m),
      durationMs,
      splitsMs: outcome.splitsMs,
      completedAt: new Date().toISOString(),
      status,
    });
    refreshLocalData();
  }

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

  async function refreshCollectiveTotals(trackId: string) {
    try {
      const res = await getCollectiveStats({
        track_id: trackId,
        period: 'month',
        secret: profile?.secret ?? null,
      });
      parkMonthTotals = res.totals;
    } catch {
      // Silenzioso se offline o migrazione non ancora applicata
    }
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
    void refreshCollectiveTotals(trackId);
  }

  onMount(() => {
    if (initialTimer && initialProfile && initialRoute.view !== 'timer') {
      navigateTo('timer', initialTimer.trackId);
    }

    const stopRoute = onRouteChange((next) => {
      route = next;
      if (next.trackId !== trackInfo.id) {
        trackInfo = getCachedTrackInfo(next.trackId) ?? fallbackTrack(next.trackId);
        refreshLocalData(next.trackId);
        void refreshTrack(next.trackId);
      }
    });

    const stopSyncEvents = onSyncQueueStatus((event) => {
      pendingSyncCount = event.pendingCount;
      if (event.type === 'synced') {
        const existingLocal = getLocalActivities().find((a) => a.id === event.session_id);
        if (existingLocal) {
          upsertLocalActivity({
            ...existingLocal,
            durationMs: event.result.duration_ms,
            status: event.result.status,
          });
          refreshLocalData();
        }
        if (
          lastOutcome?.kind === 'queued' &&
          lastOutcome.sessionId === event.session_id
        ) {
          lastOutcome = {
            kind: 'synced',
            mode: lastOutcome.mode,
            lapsTarget: lastOutcome.lapsTarget,
            splitsMs: lastOutcome.splitsMs,
            result: event.result,
          };
        }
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
  <header class="top-bar" class:top-bar-onboarding={effectiveView === 'onboarding'}>
    <div class="brand-block">
      <div class="brand-mark brand-mark-logo" aria-hidden="true">
        <PalLogo size={effectiveView === 'onboarding' ? 68 : 56} />
      </div>
      <div class="brand-copy">
        <p class="brand-title">PODISTI ANONIMI LORETO</p>
        <div class="brand-title-row">
          <span class="brand-kicker">{trackInfo.name}</span>
        </div>
      </div>
    </div>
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
        onOpenLeaderboard={() => openView('leaderboard')}
        onOpenPrivacy={() => openView('privacy')}
      />
    {:else if effectiveView === 'timer' && profile && activeTimer}
      <TimerView
        {profile}
        {trackInfo}
        initialState={activeTimer}
        onFinished={(outcome) => {
          activeTimer = null;
          lastOutcome = outcome;
          recordFinishedOutcomeLocally(outcome);
          if (outcome.kind === 'synced') {
            void refreshCollectiveTotals(trackInfo.id);
          }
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
        nickname={profile?.nickname}
        outcome={lastOutcome}
        onHome={() => openView('home')}
        onLeaderboard={() => openView('leaderboard')}
        onLocalDataChanged={() => refreshLocalData()}
      />
    {:else if effectiveView === 'leaderboard'}
      <LeaderboardView
        {trackInfo}
        {profile}
        initialMode={selectedMode}
        initialLaps={selectedLaps}
        initialTab={leaderboardInitialTab}
        onBackHome={() => openView(profile ? 'home' : 'onboarding')}
      />
    {:else if effectiveView === 'profile' && profile}
      <ProfileView
        {profile}
        {trackInfo}
        onProfileUpdated={(updated) => {
          profile = updated;
          refreshLocalData();
        }}
        onProfileDeleted={() => {
          profile = null;
          activeTimer = null;
          lastOutcome = null;
          localActivities = [];
          weeklyGoal = null;
          openView('onboarding');
        }}
        onLocalDataChanged={() => refreshLocalData()}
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
        {weeklyGoalProgress}
        {localActivities}
        {parkMonthTotals}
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
        onOpenLeaderboard={() => {
          leaderboardInitialTab = 'times';
          openView('leaderboard');
        }}
        onOpenCollectiveLeaderboard={() => {
          leaderboardInitialTab = 'collective';
          openView('leaderboard');
        }}
        onOpenProfile={() => openView('profile')}
        onRetryTrack={() => void refreshTrack(trackInfo.id)}
      />
    {/if}
  </main>

  <footer class="app-footer">
    <button
      type="button"
      class="btn btn-ghost btn-sm footer-privacy-btn"
      aria-current={effectiveView === 'privacy' ? 'page' : undefined}
      onclick={() => {
        if (effectiveView !== 'privacy') openView('privacy');
      }}
    >
      <Icon name="shield" size={17} />
      <span>Info e privacy</span>
    </button>
    <span class="footer-meta">
      Percorso {trackInfo.name} · Zero tracciamento
    </span>
  </footer>
</div>

<style>
  .brand-copy {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    min-width: 0;
  }

  .brand-title-row {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    flex-wrap: wrap;
  }

  .top-bar-onboarding .brand-copy {
    align-items: center;
  }

  .top-bar-onboarding .brand-title-row {
    justify-content: center;
  }

  .footer-privacy-btn {
    padding: 0.45rem 0.9rem;
  }

  .footer-privacy-btn[aria-current='page'] {
    background-color: var(--accent-soft);
  }

  .footer-meta {
    line-height: 1.35;
  }
</style>
