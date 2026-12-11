import { expect, test, type BrowserContext, type Page } from '@playwright/test';

const SUPABASE_RPC_GLOB = 'https://mock-pal.supabase.co/rest/v1/rpc/*';
const ALLOWED_HOSTS = new Set(['127.0.0.1', 'localhost', 'mock-pal.supabase.co']);
const VALID_QR_TOKEN = 'MNTREALETESTQR234567';
const VALID_QR_URL = `https://example.org/t/parco-1#qr=${VALID_QR_TOKEN}`;

type MockQrScanConfig =
  | { kind: 'code'; rawValue: string; delayMs?: number }
  | { kind: 'error'; errorName: 'NotAllowedError' | 'NotFoundError' | 'NotReadableError' }
  | { kind: 'hang' };

async function setMockQrScan(page: Page, config: MockQrScanConfig | null) {
  await page.evaluate((cfg) => {
    const win = window as unknown as {
      __PAL_MOCK_QR_SCAN__?: () => MockQrScanConfig;
    };
    if (cfg === null) {
      delete win.__PAL_MOCK_QR_SCAN__;
    } else {
      win.__PAL_MOCK_QR_SCAN__ = () => cfg;
    }
  }, config);
}

interface MockProfile {
  id: string;
  nickname: string;
  secret: string;
  created_at: string;
}

interface MockSession {
  id: string;
  profile_id: string;
  track_id: string;
  mode: 'run' | 'walk';
  laps_target: number;
  started_at: string;
  finished_at: string | null;
  duration_ms: number | null;
  splits_ms: number[] | null;
  status: 'running' | 'valid' | 'unverified' | 'flagged' | 'removed' | 'abandoned';
}

interface MockManualPerformance {
  id: string;
  profile_id: string;
  track_id: string;
  mode: 'run' | 'walk';
  distance_m: number;
  duration_ms: number;
  performed_on: string;
  status: 'valid' | 'flagged' | 'removed';
  created_at: string;
}

interface MockDatabase {
  profiles: Map<string, MockProfile>;
  sessions: MockSession[];
  reports: Set<string>;
  manualPerformances: MockManualPerformance[];
  manualReports: Set<string>;
  seq: number;
  offline: boolean;
}

function normalizeSecret(input: string): string {
  return input.replace(/[\s-]+/g, '').toUpperCase();
}

function createSeededDb(): MockDatabase {
  const db: MockDatabase = {
    profiles: new Map(),
    sessions: [],
    reports: new Set(),
    manualPerformances: [],
    manualReports: new Set(),
    seq: 1,
    offline: false,
  };

  // Seed another runner ("ElenaTrail") so Leaderboard & Segnala flow can be tested
  const elenaSecret = 'ELENATRAIL23456789AB';
  const elenaId = 'prof-elena-1';
  db.profiles.set(elenaSecret, {
    id: elenaId,
    nickname: 'ElenaTrail',
    secret: elenaSecret,
    created_at: new Date(Date.now() - 86_400_000 * 10).toISOString(),
  });
  db.sessions.push({
    id: 'sess-elena-3run',
    profile_id: elenaId,
    track_id: 'parco-1',
    mode: 'run',
    laps_target: 3,
    started_at: new Date(Date.now() - 3_600_000).toISOString(),
    finished_at: new Date(Date.now() - 3_300_000).toISOString(),
    duration_ms: 265_000,
    splits_ms: [88_000, 177_000, 265_000],
    status: 'valid',
  });

  // Seed a 10 km manual long-distance performance for ElenaTrail
  const todayIso = new Date().toISOString().slice(0, 10);
  db.manualPerformances.push({
    id: 'man-elena-10k',
    profile_id: elenaId,
    track_id: 'parco-1',
    mode: 'run',
    distance_m: 10000,
    duration_ms: 2_940_000, // 49:00
    performed_on: todayIso,
    status: 'valid',
    created_at: new Date(Date.now() - 3_600_000).toISOString(),
  });

  return db;
}

async function attachMockRpc(context: BrowserContext, db: MockDatabase) {
  await context.route(SUPABASE_RPC_GLOB, async (route) => {
    if (db.offline) {
      return route.abort('internetdisconnected');
    }
    const url = new URL(route.request().url());
    const fn = url.pathname.split('/').pop() ?? '';
    const body = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;

    const json = (data: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify(data),
      });

    if (fn === 'get_track') {
      return json({
        id: 'parco-1',
        name: 'MONTEREALE',
        lap_length_m: 290,
        min_pace_run_s_per_km: 120,
        min_pace_walk_s_per_km: 240,
        max_pace_s_per_km: 1500,
        max_session_min: 120,
        active: true,
      });
    }

    if (fn === 'create_profile') {
      const nickname = String(body.nickname ?? '').trim();
      const secret = normalizeSecret(String(body.secret ?? ''));
      for (const p of db.profiles.values()) {
        if (p.nickname.toLowerCase() === nickname.toLowerCase()) {
          return json({ message: 'ERR_NICKNAME_TAKEN' }, 400);
        }
      }
      const createdAt = new Date().toISOString();
      const profile: MockProfile = {
        id: `prof-${db.seq++}`,
        nickname,
        secret,
        created_at: createdAt,
      };
      db.profiles.set(secret, profile);
      return json({
        id: profile.id,
        nickname: profile.nickname,
        created_at: profile.created_at,
      });
    }

    const secret = normalizeSecret(String(body.secret ?? ''));
    const profile = secret ? db.profiles.get(secret) : undefined;

    if (fn === 'start_session') {
      if (!profile) return json({ message: 'ERR_UNAUTHORIZED' }, 401);
      const qrToken = normalizeSecret(String(body.qr_token ?? ''));
      if (qrToken !== VALID_QR_TOKEN) {
        return json({ message: 'ERR_INVALID_QR' }, 400);
      }
      const countdownS =
        body.countdown_s === undefined || body.countdown_s === null
          ? 5
          : Number(body.countdown_s);
      if (!Number.isInteger(countdownS) || countdownS < 0 || countdownS > 30) {
        return json({ message: 'ERR_INVALID_INPUT' }, 400);
      }
      for (const s of db.sessions) {
        if (s.profile_id === profile.id && s.status === 'running') {
          s.status = 'abandoned';
        }
      }
      const startedAt = new Date(Date.now() + countdownS * 1000).toISOString();
      const session: MockSession = {
        id: `sess-${db.seq++}`,
        profile_id: profile.id,
        track_id: String(body.track_id ?? 'parco-1'),
        mode: body.mode === 'walk' ? 'walk' : 'run',
        laps_target: Number(body.laps_target ?? 3),
        started_at: startedAt,
        finished_at: null,
        duration_ms: null,
        splits_ms: null,
        status: 'running',
      };
      db.sessions.push(session);
      return json({ session_id: session.id, started_at: session.started_at });
    }

    if (fn === 'finish_session') {
      if (!profile) return json({ message: 'ERR_UNAUTHORIZED' }, 401);
      const qrToken = normalizeSecret(String(body.qr_token ?? ''));
      if (qrToken !== VALID_QR_TOKEN) {
        return json({ message: 'ERR_INVALID_QR' }, 400);
      }
      const session = db.sessions.find(
        (s) => s.id === body.session_id && s.profile_id === profile.id,
      );
      if (!session) return json({ message: 'ERR_NOT_FOUND' }, 404);
      const durationMs = Math.max(1, Number(body.client_duration_ms ?? 1000));
      session.finished_at = new Date().toISOString();
      session.duration_ms = durationMs;
      session.splits_ms = Array.isArray(body.splits_ms)
        ? (body.splits_ms as number[])
        : null;
      session.status = 'valid';

      // Compute rank in mocked DB
      const bestByProfile = new Map<string, MockSession>();
      for (const s of db.sessions) {
        if (
          s.track_id === session.track_id &&
          s.mode === session.mode &&
          s.laps_target === session.laps_target &&
          s.status === 'valid' &&
          s.duration_ms !== null
        ) {
          const prev = bestByProfile.get(s.profile_id);
          if (!prev || s.duration_ms < prev.duration_ms!) {
            bestByProfile.set(s.profile_id, s);
          }
        }
      }
      const sorted = Array.from(bestByProfile.values()).sort(
        (a, b) => (a.duration_ms ?? 0) - (b.duration_ms ?? 0),
      );
      const rank = sorted.findIndex((s) => s.profile_id === profile.id) + 1;
      const priorBest = db.sessions.some(
        (s) =>
          s.id !== session.id &&
          s.profile_id === profile.id &&
          s.mode === session.mode &&
          s.laps_target === session.laps_target &&
          s.status === 'valid' &&
          (s.duration_ms ?? Infinity) <= durationMs,
      );

      return json({
        session_id: session.id,
        duration_ms: durationMs,
        status: session.status,
        is_personal_record: !priorBest,
        rank_month: rank > 0 ? rank : 1,
        rank_all: rank > 0 ? rank : 1,
      });
    }

    if (fn === 'discard_session') {
      if (!profile) return json({ message: 'ERR_UNAUTHORIZED' }, 401);
      const session = db.sessions.find(
        (s) => s.id === body.session_id && s.profile_id === profile.id,
      );
      if (session && session.status === 'running') {
        session.status = 'abandoned';
        return json({ discarded: true });
      }
      return json({ discarded: false });
    }

    if (fn === 'get_leaderboard') {
      const trackId = String(body.track_id ?? 'parco-1');
      const lapsTarget = Number(body.laps_target ?? 3);
      const mode = body.mode === 'walk' ? 'walk' : 'run';
      const profileById = new Map(
        Array.from(db.profiles.values()).map((p) => [p.id, p]),
      );

      const bestByProfile = new Map<string, MockSession>();
      for (const s of db.sessions) {
        if (
          s.track_id === trackId &&
          s.mode === mode &&
          s.laps_target === lapsTarget &&
          s.status === 'valid' &&
          s.duration_ms !== null
        ) {
          const prev = bestByProfile.get(s.profile_id);
          if (!prev || s.duration_ms < prev.duration_ms!) {
            bestByProfile.set(s.profile_id, s);
          }
        }
      }
      const ranked = Array.from(bestByProfile.values())
        .sort((a, b) => (a.duration_ms ?? 0) - (b.duration_ms ?? 0))
        .map((s, idx) => ({
          rank: idx + 1,
          session_id: s.id,
          nickname: profileById.get(s.profile_id)?.nickname ?? 'Anonimo',
          duration_ms: s.duration_ms!,
          finished_at: s.finished_at ?? s.started_at,
          is_me: profile ? s.profile_id === profile.id : false,
        }));

      return json({
        entries: ranked.slice(0, 50),
        my_entry: ranked.find((r) => r.is_me) ?? null,
      });
    }

    if (fn === 'get_collective_stats') {
      const trackId = String(body.track_id ?? 'parco-1');
      const period = body.period === 'all' ? 'all' : 'month';
      const profileById = new Map(
        Array.from(db.profiles.values()).map((p) => [p.id, p]),
      );

      const perProfile = new Map<
        string,
        {
          profileId: string;
          nickname: string;
          total_laps: number;
          total_distance_m: number;
          sessions_count: number;
          days: Set<string>;
        }
      >();

      let totalLaps = 0;
      let totalDistanceM = 0;
      let totalSessions = 0;

      for (const s of db.sessions) {
        if (s.track_id !== trackId || s.status !== 'valid' || s.duration_ms === null) continue;
        const distM = Math.round((s.laps_target * 290) / 10) * 10;
        const dayKey = (s.finished_at ?? s.started_at).slice(0, 10);
        totalLaps += s.laps_target;
        totalDistanceM += distM;
        totalSessions += 1;

        const existing = perProfile.get(s.profile_id) ?? {
          profileId: s.profile_id,
          nickname: profileById.get(s.profile_id)?.nickname ?? 'Anonimo',
          total_laps: 0,
          total_distance_m: 0,
          sessions_count: 0,
          days: new Set<string>(),
        };
        existing.total_laps += s.laps_target;
        existing.total_distance_m += distM;
        existing.sessions_count += 1;
        existing.days.add(dayKey);
        perProfile.set(s.profile_id, existing);
      }

      const ranked = Array.from(perProfile.values())
        .sort(
          (a, b) =>
            b.total_laps - a.total_laps ||
            b.days.size - a.days.size ||
            b.sessions_count - a.sessions_count,
        )
        .map((row, idx) => ({
          rank: idx + 1,
          nickname: row.nickname,
          total_laps: row.total_laps,
          total_distance_m: row.total_distance_m,
          sessions_count: row.sessions_count,
          active_days: row.days.size,
          is_me: profile ? row.profileId === profile.id : false,
        }));

      return json({
        period,
        totals: {
          total_laps: totalLaps,
          total_distance_m: totalDistanceM,
          total_sessions: totalSessions,
          active_runners: perProfile.size,
        },
        entries: ranked.slice(0, 50),
        my_entry: ranked.find((r) => r.is_me) ?? null,
      });
    }

    if (fn === 'get_my_stats') {
      if (!profile) return json({ message: 'ERR_UNAUTHORIZED' }, 401);
      const trackId = String(body.track_id ?? 'parco-1');
      const mine = db.sessions.filter(
        (s) =>
          s.profile_id === profile.id &&
          s.track_id === trackId &&
          s.status !== 'running' &&
          s.status !== 'abandoned',
      );
      const bestMap = new Map<string, MockSession>();
      for (const s of mine) {
        if (s.status !== 'valid' || s.duration_ms === null) continue;
        const key = `${s.mode}:${s.laps_target}`;
        const prev = bestMap.get(key);
        if (!prev || s.duration_ms < prev.duration_ms!) {
          bestMap.set(key, s);
        }
      }
      const personal_records = Array.from(bestMap.values()).map((s) => ({
        mode: s.mode,
        laps_target: s.laps_target,
        best_duration_ms: s.duration_ms!,
        achieved_at: s.finished_at ?? s.started_at,
        rank_month: 1,
        rank_all: 1,
      }));
      const recent_sessions = mine
        .slice()
        .sort((a, b) =>
          (b.finished_at ?? b.started_at).localeCompare(a.finished_at ?? a.started_at),
        )
        .slice(0, 20);

      return json({
        nickname: profile.nickname,
        created_at: profile.created_at,
        personal_records,
        recent_sessions,
      });
    }

    if (fn === 'report_session') {
      const sid = String(body.session_id ?? '');
      const key = `${sid}:${profile?.id ?? 'anon'}`;
      const already = db.reports.has(key);
      db.reports.add(key);
      return json({ reported: !already });
    }

    if (fn === 'delete_profile') {
      if (!profile) return json({ message: 'ERR_UNAUTHORIZED' }, 401);
      db.profiles.delete(profile.secret);
      db.sessions = db.sessions.filter((s) => s.profile_id !== profile.id);
      db.manualPerformances = db.manualPerformances.filter((m) => m.profile_id !== profile.id);
      return json({ deleted: true });
    }

    if (fn === 'submit_manual_distance') {
      if (!profile) return json({ message: 'ERR_UNAUTHORIZED' }, 401);
      const trackId = String(body.track_id ?? 'parco-1');
      const mode = body.mode === 'walk' ? 'walk' : 'run';
      const distanceM = Number(body.distance_m ?? 0);
      const durationMs = Number(body.duration_ms ?? 0);
      const todayIso = new Date().toISOString().slice(0, 10);
      const performedOn =
        typeof body.performed_on === 'string' && body.performed_on.length > 0
          ? body.performed_on
          : todayIso;

      if (![5000, 10000, 21097, 42195].includes(distanceM) || durationMs <= 0) {
        return json({ message: 'ERR_INVALID_INPUT' }, 400);
      }
      const pace = durationMs / distanceM;
      const minPace = mode === 'run' ? 150 : 300;
      if (pace < minPace || pace > 1500) {
        return json({ message: 'ERR_INVALID_PACE' }, 400);
      }

      const prevBest = db.manualPerformances
        .filter(
          (m) =>
            m.profile_id === profile.id &&
            m.track_id === trackId &&
            m.mode === mode &&
            m.distance_m === distanceM &&
            m.status === 'valid',
        )
        .reduce<number | null>((acc, cur) => (acc === null || cur.duration_ms < acc ? cur.duration_ms : acc), null);

      const perf: MockManualPerformance = {
        id: `man-${db.seq++}`,
        profile_id: profile.id,
        track_id: trackId,
        mode,
        distance_m: distanceM,
        duration_ms: durationMs,
        performed_on: performedOn,
        status: 'valid',
        created_at: new Date().toISOString(),
      };
      db.manualPerformances.push(perf);

      return json({
        id: perf.id,
        distance_m: perf.distance_m,
        mode: perf.mode,
        duration_ms: perf.duration_ms,
        performed_on: perf.performed_on,
        status: 'valid',
        is_personal_record: prevBest === null || durationMs < prevBest,
        rank_month: 1,
        rank_all: 1,
      });
    }

    if (fn === 'delete_manual_distance') {
      if (!profile) return json({ message: 'ERR_UNAUTHORIZED' }, 401);
      const perfId = String(body.performance_id ?? '');
      const before = db.manualPerformances.length;
      db.manualPerformances = db.manualPerformances.filter(
        (m) => !(m.id === perfId && m.profile_id === profile.id),
      );
      if (db.manualPerformances.length === before) {
        return json({ message: 'ERR_NOT_FOUND' }, 404);
      }
      return json({ deleted: true });
    }

    if (fn === 'get_long_distance_leaderboard') {
      const trackId = String(body.track_id ?? 'parco-1');
      const distanceM = Number(body.distance_m ?? 10000);
      const mode = body.mode === 'walk' ? 'walk' : 'run';
      const period = body.period === 'all' ? 'all' : 'month';
      const now = new Date();
      const monthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

      const bestByProfile = new Map<string, MockManualPerformance>();
      for (const m of db.manualPerformances) {
        if (
          m.track_id !== trackId ||
          m.distance_m !== distanceM ||
          m.mode !== mode ||
          m.status !== 'valid'
        ) {
          continue;
        }
        if (period === 'month' && !m.performed_on.startsWith(monthPrefix)) continue;
        const prev = bestByProfile.get(m.profile_id);
        if (!prev || m.duration_ms < prev.duration_ms) {
          bestByProfile.set(m.profile_id, m);
        }
      }

      const ranked = Array.from(bestByProfile.values())
        .sort((a, b) => a.duration_ms - b.duration_ms)
        .map((m, idx) => {
          const owner = Array.from(db.profiles.values()).find((p) => p.id === m.profile_id);
          return {
            rank: idx + 1,
            performance_id: m.id,
            nickname: owner?.nickname ?? 'Anonimo',
            duration_ms: m.duration_ms,
            performed_on: m.performed_on,
            is_me: profile ? m.profile_id === profile.id : false,
          };
        });

      return json({
        entries: ranked.slice(0, 50),
        my_entry: ranked.find((r) => r.is_me) ?? null,
      });
    }

    if (fn === 'report_manual_distance') {
      const pid = String(body.performance_id ?? '');
      const key = `${pid}:${profile?.id ?? 'anon'}`;
      const already = db.manualReports.has(key);
      db.manualReports.add(key);
      return json({ reported: !already });
    }

    if (fn === 'public_counters') {
      const valid = db.sessions.filter((s) => s.status === 'valid');
      return json({
        valid_sessions_7d: valid.length,
        valid_sessions_30d: valid.length,
        active_nicknames_30d: new Set(valid.map((s) => s.profile_id)).size,
      });
    }

    return json({ message: 'ERR_NOT_FOUND' }, 404);
  });
}

function attachNetworkAndPrivacyMonitor(page: Page) {
  const disallowedRequests: string[] = [];
  page.on('request', (req) => {
    const url = req.url();
    if (url.startsWith('data:') || url.startsWith('blob:')) return;
    const hostname = new URL(url).hostname;
    if (!ALLOWED_HOSTS.has(hostname)) {
      disallowedRequests.push(url);
    }
  });
  return disallowedRequests;
}

async function assertPrivacyAndAccessibility(
  page: Page,
  context: BrowserContext,
  disallowedRequests: string[],
) {
  // Zero cookies
  expect(await context.cookies()).toEqual([]);
  expect(await page.evaluate(() => document.cookie)).toBe('');

  // Zero unauthorized external hosts
  expect(disallowedRequests).toEqual([]);

  // HTML lang + heading + form labels + primary button touch target >= 48px
  const audit = await page.evaluate(() => {
    const lang = document.documentElement.getAttribute('lang');
    const h1Count = document.querySelectorAll('h1').length;

    const unlabeledInputs: string[] = [];
    for (const el of document.querySelectorAll('input, select')) {
      const id = el.getAttribute('id');
      const hasAriaLabel = !!el.getAttribute('aria-label');
      const hasLabel = id ? !!document.querySelector(`label[for="${id}"]`) : false;
      const wrappedInLabel = !!el.closest('label');
      if (!hasAriaLabel && !hasLabel && !wrappedInLabel) {
        unlabeledInputs.push(el.outerHTML);
      }
    }

    const unnamedButtons: string[] = [];
    const undersizedButtons: Array<{ text: string; height: number }> = [];
    for (const btn of document.querySelectorAll('button')) {
      const rect = btn.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      const name = (btn.textContent ?? '').trim() || btn.getAttribute('aria-label') || '';
      if (!name) {
        unnamedButtons.push(btn.outerHTML);
      }
      if (rect.height < 48) {
        undersizedButtons.push({ text: name, height: rect.height });
      }
    }

    const horizontalOverflow =
      document.documentElement.scrollWidth > window.innerWidth + 1;

    return {
      lang,
      h1Count,
      unlabeledInputs,
      unnamedButtons,
      undersizedButtons,
      horizontalOverflow,
    };
  });

  expect(audit.lang).toBe('it');
  expect(audit.h1Count).toBeGreaterThanOrEqual(1);
  expect(audit.unlabeledInputs).toEqual([]);
  expect(audit.unnamedButtons).toEqual([]);
  expect(audit.undersizedButtons).toEqual([]);
  expect(audit.horizontalOverflow).toBe(false);
}

test.describe('Classifica Podisti — Full E2E & Privacy/A11y Audit', () => {
  test('full journey: QR hash strip, camera denied, QR start + countdown + cancel, GIRO cap, STOP 60s expiry & QR finish, share/privacy, leaderboard + report, profile + 20 sessions + sparkline, restore & cascade delete', async ({
    browser,
  }) => {
    const db = createSeededDb();

    // Grant clipboard permissions so Copy / Share tests work seamlessly
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      locale: 'it-IT',
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    await attachMockRpc(context, db);
    const page = await context.newPage();
    const disallowed = attachNetworkAndPrivacyMonitor(page);

    // 1. /t/parco-1#qr=... -> immediate #qr= strip on landing & no QR token stored in localStorage
    await page.goto(`/t/parco-1#qr=${VALID_QR_TOKEN}`);
    await expect(page.getByRole('heading', { name: 'Benvenuto in pista' })).toBeVisible();
    await expect(page.locator('header.top-bar.top-bar-onboarding')).toBeVisible();
    await expect(page.locator('header.top-bar .brand-title')).toHaveText('PODISTI ANONIMI LORETO');
    await expect(page.locator('header.top-bar .track-pill')).toHaveCount(0);
    await expect(page.locator('header.top-bar').getByRole('button', { name: 'Info e privacy' })).toHaveCount(0);
    await expect(page.locator('footer.app-footer').getByRole('button', { name: 'Info e privacy' })).toBeVisible();
    expect(await page.evaluate(() => window.location.hash)).toBe('');
    const storedContainingQr = await page.evaluate((token) => {
      const hits: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key) continue;
        const val = localStorage.getItem(key) ?? '';
        if (val.includes(token)) hits.push(key);
      }
      return hits;
    }, VALID_QR_TOKEN);
    expect(storedContainingQr).toEqual([]);
    await assertPrivacyAndAccessibility(page, context, disallowed);

    // Open Leaderboard directly from Onboarding without registering
    await page.getByRole('button', { name: 'Vedi classifica' }).click();
    await expect(page.getByRole('heading', { name: 'Classifica' })).toBeVisible();
    await expect(page.getByText('ElenaTrail')).toBeVisible();
    await expect(page.getByText('1 giro ≈ 290 m')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Crea profilo o accedi' })).toBeVisible();
    await assertPrivacyAndAccessibility(page, context, disallowed);
    await page.getByRole('button', { name: 'Crea profilo o accedi' }).click();
    await expect(page.getByRole('heading', { name: 'Benvenuto in pista' })).toBeVisible();

    // Reach Privacy directly from Onboarding 18+/privacy notice & verify GDPR Art. 13/11 copy
    await expect(
      page.getByText('Nessuna email, nessun cookie, nessun tracciamento — solo un nickname.'),
    ).toBeVisible();
    await expect(page.getByText(/non usare nome e cognome reali/i)).toBeVisible();
    await expect(page.getByText(/dichiari di avere almeno 18 anni/i)).toBeVisible();
    await page.getByRole('link', { name: 'Informativa privacy' }).click();
    await expect(page.getByRole('heading', { name: 'Info e privacy' })).toBeVisible();
    await expect(page.getByText('Alessandro Nardi')).toBeVisible();
    await expect(page.getByText('giastspam@gmail.com').first()).toBeVisible();
    await expect(page.getByText(/Supabase/)).toBeVisible();
    await expect(page.getByText(/Cloudflare Pages/)).toBeVisible();
    await expect(page.getByText(/art\. 6\.1\.b GDPR/)).toBeVisible();
    await expect(page.getByText(/artt\. 15–22 GDPR/)).toBeVisible();
    await expect(page.getByText(/garanteprivacy\.it/)).toBeVisible();
    await expect(page.getByText(/art\. 11 GDPR/).first()).toBeVisible();
    await expect(page.getByText(/micro-diario/i)).toBeVisible();
    await expect(page.getByText(/Fotocamera solo in locale per il QR/)).toBeVisible();
    await assertPrivacyAndAccessibility(page, context, disallowed);
    await page.getByRole('button', { name: 'Indietro' }).click();

    // Complete Onboarding
    await page.getByLabel('Scegli un nickname').fill('MarcoRun');
    await page.getByRole('button', { name: 'Crea profilo' }).click();

    await expect(page.getByRole('heading', { name: 'Salva il tuo codice segreto' })).toBeVisible();
    const codeBox = page.getByLabel('Codice segreto di recupero');
    const recoveryCode = (await codeBox.textContent())?.trim() ?? '';
    expect(recoveryCode).toMatch(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){4}$/);

    // Copy + mandatory checkbox before Continua unlocks
    await page.getByRole('button', { name: 'Copia' }).click();
    await expect(page.getByRole('button', { name: 'Copiato negli appunti' })).toBeVisible();
    const continueBtn = page.getByRole('button', { name: 'Continua' });
    await expect(continueBtn).toBeDisabled();
    await page.getByLabel('Ho salvato il codice').check();
    await expect(continueBtn).toBeEnabled();
    await continueBtn.click();

    // 2. Home view: Corsa/Camminata + laps + countdown options + Privacy + Camera permission denied
    await expect(page.getByRole('heading', { name: 'Ciao, MarcoRun' })).toBeVisible();
    await expect(page.locator('header.top-bar .track-pill')).toHaveCount(0);
    await expect(page.locator('header.top-bar .brand-title')).toHaveText('PODISTI ANONIMI LORETO');
    await expect(page.getByText('1 giro ≈ 290 m')).toBeVisible();
    await assertPrivacyAndAccessibility(page, context, disallowed);

    await page.getByRole('button', { name: 'Info e privacy' }).first().click();
    await expect(page.getByRole('heading', { name: 'Info e privacy' })).toBeVisible();
    await page.getByRole('button', { name: 'Chiudi informativa' }).click();

    await page.getByRole('button', { name: 'Camminata' }).click();
    await page.getByRole('button', { name: 'Corsa' }).click();
    await page.getByRole('button', { name: '3 giri', exact: true }).click();

    // Verify 5 s, 10 s, 15 s countdown selector and persistence
    await expect(page.getByRole('button', { name: '5 s', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '10 s', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '15 s', exact: true })).toBeVisible();
    await page.getByRole('button', { name: '10 s', exact: true }).click();
    expect(await page.evaluate(() => localStorage.getItem('pal_v1_countdown_sec'))).toBe('10');
    await page.getByRole('button', { name: '5 s', exact: true }).click();
    expect(await page.evaluate(() => localStorage.getItem('pal_v1_countdown_sec'))).toBe('5');

    // Camera permission denied -> Italian Safari/Chrome guidance + Riprova fotocamera + A11y check
    await setMockQrScan(page, { kind: 'error', errorName: 'NotAllowedError' });
    await page.getByRole('button', { name: 'Scansiona QR e VIA!' }).click();
    await expect(page.getByRole('heading', { name: 'Scansiona QR di partenza' })).toBeVisible();
    await expect(page.getByText(/Accesso alla fotocamera negato/)).toBeVisible();
    await expect(page.getByText(/Safari o Chrome/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Riprova fotocamera' })).toBeVisible();
    await assertPrivacyAndAccessibility(page, context, disallowed);
    await page.getByRole('button', { name: 'Annulla', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Scansiona QR di partenza' })).toHaveCount(0);

    // 3. Start QR -> Countdown -> Annulla partenza -> Restart -> Countdown -> LIVE
    await setMockQrScan(page, { kind: 'code', rawValue: VALID_QR_URL, delayMs: 100 });
    await page.getByRole('button', { name: 'Scansiona QR e VIA!' }).click();
    await expect(page.getByText('PREPARATI ALLA PARTENZA')).toBeVisible();
    await assertPrivacyAndAccessibility(page, context, disallowed);
    await page.getByRole('button', { name: 'Annulla partenza' }).click();
    await expect(page.getByRole('heading', { name: 'Ciao, MarcoRun' })).toBeVisible();

    // Restart with valid QR and let 5s countdown finish into LIVE timer
    await page.getByRole('button', { name: 'Scansiona QR e VIA!' }).click();
    await expect(page.getByText('PREPARATI ALLA PARTENZA')).toBeVisible();
    await expect(page.getByText('Giro 1 di 3')).toBeVisible({ timeout: 10_000 });
    await assertPrivacyAndAccessibility(page, context, disallowed);

    await page.getByRole('button', { name: 'Info e privacy' }).first().click();
    await expect(page.getByRole('heading', { name: 'Info e privacy' })).toBeVisible();
    await page.getByRole('button', { name: 'Indietro' }).click();

    // 4. Intermediate GIRO cap on 3 laps (max 2 splits; 3rd lap disables GIRO)
    await page.waitForTimeout(300);
    await page.getByRole('button', { name: /GIRO \(0\)/ }).click();
    await expect(page.getByRole('button', { name: /GIRO \(1\)/ })).toBeVisible();
    await expect(page.getByText(/Ultimo intertempo \(1\)/)).toBeVisible();
    await expect(page.getByText('Giro 2 di 3')).toBeVisible();

    await page.waitForTimeout(250);
    await page.getByRole('button', { name: /GIRO \(1\)/ }).click();
    await expect(page.getByText(/Ultimo intertempo \(2\)/)).toBeVisible();
    await expect(page.getByText('Giro 3 di 3')).toBeVisible();
    const finalLapBtn = page.getByRole('button', { name: 'Ultimo giro — usa STOP al traguardo' });
    await expect(finalLapBtn).toBeVisible();
    await expect(finalLapBtn).toBeDisabled();

    // 5. STOP freeze -> Riprendi corsa -> 60s expiry decay -> Final QR validation
    await setMockQrScan(page, { kind: 'hang' });
    await page.getByRole('button', { name: 'STOP', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Scansiona QR di arrivo' })).toBeVisible();
    await expect(page.getByText('Tempo congelato')).toBeVisible();
    await expect(page.getByText(/Scade tra/)).toBeVisible();
    await assertPrivacyAndAccessibility(page, context, disallowed);
    await page.getByRole('button', { name: 'Riprendi corsa' }).click();
    await expect(page.getByRole('heading', { name: 'Scansiona QR di arrivo' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'STOP', exact: true })).toBeVisible();

    // Click STOP again while hanging, then simulate 60s elapsed -> stop decays without saving
    await page.getByRole('button', { name: 'STOP', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Scansiona QR di arrivo' })).toBeVisible();
    await page.evaluate(() => {
      const raw = localStorage.getItem('pal_v1_active_timer');
      if (!raw) throw new Error('Missing pal_v1_active_timer');
      const state = JSON.parse(raw) as { pendingStopAtClientMs: number | null };
      state.pendingStopAtClientMs = Date.now() - 61_000;
      localStorage.setItem('pal_v1_active_timer', JSON.stringify(state));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect(page.getByRole('heading', { name: 'Scansiona QR di arrivo' })).toHaveCount(0);
    await expect(page.getByText(/Finestra QR scaduta \(60 s\)/)).toBeVisible();

    const marcoBeforeFinish = Array.from(db.profiles.values()).find(
      (p) => p.nickname === 'MarcoRun',
    )!;
    expect(
      db.sessions.filter((s) => s.profile_id === marcoBeforeFinish.id && s.status === 'valid'),
    ).toHaveLength(0);

    // Final STOP with valid QR -> automatic save -> ResultView
    await setMockQrScan(page, { kind: 'code', rawValue: VALID_QR_URL, delayMs: 150 });
    await page.getByRole('button', { name: 'STOP', exact: true }).click();

    // 6. Result view + Share URL check (no #qr=) + Privacy
    await expect(page.getByRole('heading', { name: 'Risultato sessione' })).toBeVisible();
    await expect(page.getByText('Nuovo record personale')).toBeVisible();
    await assertPrivacyAndAccessibility(page, context, disallowed);

    await page.getByRole('button', { name: 'Condividi' }).click();
    await expect(page.getByRole('button', { name: 'Risultato copiato negli appunti' })).toBeVisible();
    const sharedText = await page.evaluate(() => navigator.clipboard.readText());
    expect(sharedText).toContain('/t/parco-1');
    expect(sharedText).not.toContain('#qr=');
    expect(sharedText).not.toContain(VALID_QR_TOKEN);

    await page.getByRole('button', { name: 'Info e privacy' }).first().click();
    await expect(page.getByRole('heading', { name: 'Info e privacy' })).toBeVisible();
    await expect(page.getByText(/Fotocamera solo in locale per il QR/)).toBeVisible();
    await page.getByRole('button', { name: 'Indietro' }).click();

    await page.getByRole('button', { name: 'Vedi classifica' }).click();

    // 5. Leaderboard view: Mese/Sempre + Segnala + Privacy
    await expect(page.getByRole('heading', { name: 'Classifica' })).toBeVisible();
    await expect(page.getByText('MarcoRun')).toBeVisible();
    await expect(page.getByText('ElenaTrail')).toBeVisible();
    await assertPrivacyAndAccessibility(page, context, disallowed);

    await page.getByRole('button', { name: 'Sempre' }).click();
    await page.getByRole('button', { name: 'Mese' }).click();

    await page.getByRole('button', { name: 'Segnala tempo di ElenaTrail' }).click();
    await page.getByRole('button', { name: 'Conferma' }).click();
    await expect(page.getByText('Segnalato')).toBeVisible();

    await page.getByRole('button', { name: 'Info e privacy' }).first().click();
    await expect(page.getByRole('heading', { name: 'Info e privacy' })).toBeVisible();
    await page.getByRole('button', { name: 'Indietro' }).click();

    await page.getByRole('button', { name: 'Torna al cronometro' }).click();

    // 6. Seed 19 more valid sessions for MarcoRun so Profile displays 20 sessions + Sparkline
    const marco = Array.from(db.profiles.values()).find((p) => p.nickname === 'MarcoRun')!;
    for (let i = 1; i <= 19; i++) {
      const t = Date.now() - i * 3_600_000;
      db.sessions.push({
        id: `sess-marco-seed-${i}`,
        profile_id: marco.id,
        track_id: 'parco-1',
        mode: 'run',
        laps_target: 3,
        started_at: new Date(t - 250_000).toISOString(),
        finished_at: new Date(t).toISOString(),
        duration_ms: 240_000 + i * 1_500,
        splits_ms: [80_000, 160_000, 240_000 + i * 1_500],
        status: 'valid',
      });
    }

    await page.getByRole('button', { name: 'Profilo' }).click();
    await expect(page.getByRole('heading', { name: 'MarcoRun' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Record personali' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Andamento progressi' })).toBeVisible();
    await expect(page.getByRole('img', { name: /Andamento tempi corsa 3 giri/ })).toBeVisible();
    await expect(page.getByText(/Prima:/)).toBeVisible();
    await expect(page.getByText(/Migliore:/)).toBeVisible();
    await expect(page.getByText(/Ultima:/)).toBeVisible();

    // Verify 20 sessions rendered & expandable splits
    await expect(page.locator('.session-item')).toHaveCount(20);
    await page.getByRole('button', { name: /Mostra intertempi/ }).first().click();
    await expect(page.locator('.splits-list').first()).toBeVisible();

    // Show recovery code
    await page.getByRole('button', { name: 'Mostra il mio codice di recupero' }).click();
    await expect(page.getByText(recoveryCode)).toBeVisible();

    // Reach Privacy from Profile
    await page.getByRole('button', { name: 'Info e privacy' }).first().click();
    await expect(page.getByRole('heading', { name: 'Info e privacy' })).toBeVisible();
    await page.getByRole('button', { name: 'Indietro' }).click();

    await assertPrivacyAndAccessibility(page, context, disallowed);
    await context.close();

    // 7. Restore profile on a FRESH BrowserContext + Delete profile cascade
    const freshContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      locale: 'it-IT',
    });
    await attachMockRpc(freshContext, db);
    const freshPage = await freshContext.newPage();
    const freshDisallowed = attachNetworkAndPrivacyMonitor(freshPage);

    await freshPage.goto('/t/parco-1');
    await freshPage.getByRole('button', { name: 'Hai già un codice? Ripristina profilo' }).click();
    await freshPage.getByLabel('Codice di recupero').fill(recoveryCode);
    await freshPage.getByRole('button', { name: 'Ripristina profilo' }).click();

    await expect(freshPage.getByRole('heading', { name: 'Ciao, MarcoRun' })).toBeVisible();
    await freshPage.getByRole('button', { name: 'Profilo' }).click();
    await expect(freshPage.locator('.session-item')).toHaveCount(20);

    // Double confirmation delete profile -> clears localStorage & server DB
    await freshPage.getByRole('button', { name: 'Elimina profilo e dati' }).click();
    await freshPage.getByRole('button', { name: 'Sì, procedi' }).click();
    await freshPage.getByRole('button', { name: 'Elimina definitivamente' }).click();

    await expect(freshPage.getByRole('heading', { name: 'Benvenuto in pista' })).toBeVisible();
    const remainingKeys = await freshPage.evaluate(() =>
      Object.keys(localStorage).filter((k) => k.startsWith('pal_v1_')),
    );
    expect(remainingKeys).toEqual([]);
    expect(db.profiles.has(normalizeSecret(recoveryCode))).toBe(false);
    expect(db.sessions.filter((s) => s.profile_id === marco.id)).toEqual([]);

    await assertPrivacyAndAccessibility(freshPage, freshContext, freshDisallowed);
    await freshContext.close();
  });

  test('offline Service Worker app shell & queued finish retry when network returns', async ({
    browser,
  }) => {
    const db = createSeededDb();
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      locale: 'it-IT',
    });
    await attachMockRpc(context, db);
    const page = await context.newPage();
    const disallowed = attachNetworkAndPrivacyMonitor(page);

    await page.goto('/t/parco-1');

    // Wait for Service Worker to activate and cache app shell
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });

    // Create profile
    await page.getByLabel('Scegli un nickname').fill('OfflineRunner');
    await page.getByRole('button', { name: 'Crea profilo' }).click();
    await page.getByLabel('Ho salvato il codice').check();
    await page.getByRole('button', { name: 'Continua' }).click();

    // Start session online via QR scan + wait for 5s countdown -> LIVE
    await setMockQrScan(page, { kind: 'code', rawValue: VALID_QR_URL, delayMs: 100 });
    await page.getByRole('button', { name: 'Scansiona QR e VIA!' }).click();
    await expect(page.getByText('PREPARATI ALLA PARTENZA')).toBeVisible();
    await expect(page.getByText('Giro 1 di 3')).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(300);

    // Go offline before stopping, then STOP + valid QR scan -> queued with qr_token
    db.offline = true;
    await context.setOffline(true);
    await setMockQrScan(page, { kind: 'code', rawValue: VALID_QR_URL, delayMs: 100 });
    await page.getByRole('button', { name: 'STOP', exact: true }).click();

    // ResultView shows offline queued banner & localStorage queue stores qr_token
    await expect(page.getByText(/In attesa di rete: salverò il tempo appena torni online/)).toBeVisible();
    const queuedItems = await page.evaluate(() => {
      const raw = localStorage.getItem('pal_v1_finish_queue');
      return raw ? (JSON.parse(raw) as Array<{ qr_token?: string }>) : [];
    });
    expect(queuedItems).toHaveLength(1);
    expect(queuedItems[0]?.qr_token).toBe(VALID_QR_TOKEN);

    // Reload app offline -> Service Worker serves cached app shell & pending banner persists
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Ciao, OfflineRunner' })).toBeVisible();
    await expect(page.getByText(/1 sessione in attesa di rete/)).toBeVisible();

    // Network returns -> online event triggers automatic retry & empties queue
    db.offline = false;
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));

    await expect(page.getByText(/1 sessione in attesa di rete/)).toHaveCount(0);
    const queueAfterFlush = await page.evaluate(() =>
      localStorage.getItem('pal_v1_finish_queue'),
    );
    expect(queueAfterFlush).toBeNull();

    // Verify the session was saved on mocked backend
    const offlineProfile = Array.from(db.profiles.values()).find(
      (p) => p.nickname === 'OfflineRunner',
    )!;
    const saved = db.sessions.filter(
      (s) => s.profile_id === offlineProfile.id && s.status === 'valid',
    );
    expect(saved).toHaveLength(1);

    await assertPrivacyAndAccessibility(page, context, disallowed);
    await context.close();
  });

  test('M7 free run without QR, ghost pacer live delta, PNG postcard, and local profile log', async ({
    browser,
  }) => {
    const db = createSeededDb();
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      locale: 'it-IT',
    });
    await attachMockRpc(context, db);
    const page = await context.newPage();
    const disallowed = attachNetworkAndPrivacyMonitor(page);

    await page.goto('/t/parco-1');

    // Create profile
    await page.getByLabel('Scegli un nickname').fill('FreeRunner');
    await page.getByRole('button', { name: 'Crea profilo' }).click();
    await page.getByLabel('Ho salvato il codice').check();
    await page.getByRole('button', { name: 'Continua' }).click();
    await expect(page.getByRole('heading', { name: 'Ciao, FreeRunner' })).toBeVisible();

    const serverSessionsBefore = db.sessions.length;

    // Configure optional ghost pacer (Passo target)
    await page.getByRole('button', { name: /Lepre virtuale/ }).click();
    await page.getByRole('button', { name: 'Passo', exact: true }).click();
    await expect(page.getByText(/Passaggio atteso:/)).toBeVisible();

    // Start free run in 1 tap (no QR, no countdown)
    await page.getByRole('button', { name: 'Allenamento libero (senza QR)' }).click();
    await expect(page.getByText(/Allenamento libero · Corsa · Solo locale/)).toBeVisible();
    await expect(page.getByText(/Lepre · Passo/)).toBeVisible();

    // Record 1 lap split and verify pacer delta appears
    await page.waitForTimeout(250);
    await page.getByRole('button', { name: /GIRO \+1 \(0\)/ }).click();
    await expect(page.getByText(/Ultimo giro \(G1\):/)).toBeVisible();
    await expect(page.getByText(/G1:/)).toBeVisible();

    // STOP immediately finishes locally without opening QR scanner
    await page.getByRole('button', { name: 'STOP', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Allenamento libero' })).toBeVisible();
    await expect(page.getByText(/Salvato solo in locale:/)).toBeVisible();

    // Server DB must NOT have been touched by free run
    expect(db.sessions.length).toBe(serverSessionsBefore);

    // Generate PNG postcard (triggers download in headless browser)
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Cartolina PNG' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^pal-montereale-\d{8}\.png$/);
    await expect(page.getByRole('button', { name: 'PNG salvato' })).toBeVisible();

    // Open Profile and verify free run appears in local activity history with "Libero" badge
    await page.getByRole('button', { name: 'Nuova corsa' }).click();
    await page.getByRole('button', { name: 'Profilo' }).click();
    await expect(page.locator('.session-item')).toHaveCount(1);
    await expect(page.locator('.session-item').first().getByText('Libero')).toBeVisible();

    await assertPrivacyAndAccessibility(page, context, disallowed);
    await context.close();
  });

  test('M8 park collective counter banner in Home and Costanza e Volume leaderboard tab', async ({
    browser,
  }) => {
    const db = createSeededDb();
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      locale: 'it-IT',
    });
    await attachMockRpc(context, db);
    const page = await context.newPage();
    const disallowed = attachNetworkAndPrivacyMonitor(page);

    await page.goto('/t/parco-1');

    // Create profile
    await page.getByLabel('Scegli un nickname').fill('ParkTeam');
    await page.getByRole('button', { name: 'Crea profilo' }).click();
    await page.getByLabel('Ho salvato il codice').check();
    await page.getByRole('button', { name: 'Continua' }).click();

    // Home shows the monthly collective park counter strip from seeded valid sessions
    const parkStrip = page.getByRole('button', { name: /Contatore del parco questo mese/ });
    await expect(parkStrip).toBeVisible();
    await expect(parkStrip).toContainText(/Il Parco questo mese/);

    // Clicking the strip opens LeaderboardView directly on "Costanza e Volume"
    await parkStrip.click();
    await expect(page.getByRole('heading', { name: 'Contatore del Parco' })).toBeVisible();
    await expect(page.getByText(/Obiettivo del parco/)).toBeVisible();

    // Seeded runners appear ranked by laps with active days & sessions
    const list = page.getByRole('list', { name: 'Classifica costanza e volume' });
    await expect(list).toBeVisible();
    await expect(list.locator('.lb-row').first()).toContainText(/giri/);
    await expect(list.locator('.lb-row').first()).toContainText(/giorn/);

    // Switch period to "Sempre" and verify banner updates
    await page.getByRole('button', { name: 'Sempre', exact: true }).click();
    await expect(page.getByText('Da sempre')).toBeVisible();

    // Switch back to "Tempi migliori" tab
    await page.getByRole('button', { name: 'Tempi migliori' }).click();
    await expect(page.getByRole('list', { name: 'Primi 50 in classifica' })).toBeVisible();

    await assertPrivacyAndAccessibility(page, context, disallowed);
    await context.close();
  });

  test('M9 manual long distances: pace validation, submit, leaderboard, profile badge, report & delete', async ({
    browser,
  }) => {
    const db = createSeededDb();
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      locale: 'it-IT',
    });
    await attachMockRpc(context, db);
    const page = await context.newPage();
    const disallowed = attachNetworkAndPrivacyMonitor(page);

    await page.goto('/t/parco-1');

    // Create profile
    await page.getByLabel('Scegli un nickname').fill('MaraRunner');
    await page.getByRole('button', { name: 'Crea profilo' }).click();
    await page.getByLabel('Ho salvato il codice').check();
    await page.getByRole('button', { name: 'Continua' }).click();

    // Open Leaderboard and switch to "Lunghe distanze"
    await page.getByRole('button', { name: 'Classifica', exact: true }).click();
    await page.getByRole('button', { name: 'Lunghe distanze' }).click();
    await expect(page.getByText(/Lunghe distanze · Autodichiarate/)).toBeVisible();

    // Seeded 10 km entry for ElenaTrail is visible
    const longList = page.getByRole('list', { name: 'Classifica lunghe distanze' });
    await expect(longList).toBeVisible();
    await expect(longList.getByText('ElenaTrail')).toBeVisible();

    // Open manual form and test live pace plausibility guard
    await page.getByRole('button', { name: 'Inserisci il tuo tempo' }).click();
    await page.getByLabel('Ore').fill('0');
    await page.getByLabel('Minuti').fill('15');
    await page.getByLabel('Secondi').fill('0');
    await expect(page.getByText(/Passo troppo veloce/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Salva tempo autodichiarato' })).toBeDisabled();

    // Enter a realistic 10 km time (45:30 -> 4:33 /km) and submit
    await page.getByLabel('Minuti').fill('45');
    await page.getByLabel('Secondi').fill('30');
    await expect(page.getByText(/Passo stimato:/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Salva tempo autodichiarato' })).toBeEnabled();
    await page.getByRole('button', { name: 'Salva tempo autodichiarato' }).click();

    await expect(page.getByText(/Tempo salvato! Nuovo record personale su 10 km/)).toBeVisible();
    await expect(longList.getByText('MaraRunner')).toBeVisible();

    // Report ElenaTrail's manual entry
    await page.getByRole('button', { name: 'Segnala tempo di ElenaTrail' }).click();
    await page.getByRole('button', { name: 'Conferma' }).click();
    await expect(longList.getByText('Segnalato')).toBeVisible();

    await assertPrivacyAndAccessibility(page, context, disallowed);

    // Check Profile local activity log shows the self-declared 10 km with "Autodichiarata" badge
    await page.getByRole('button', { name: 'Indietro' }).click();
    await page.getByRole('button', { name: 'Profilo' }).click();
    await expect(page.locator('.session-item').first()).toContainText('10 km');
    await expect(page.locator('.session-item').first().getByText('Autodichiarata')).toBeVisible();

    // Go back to Long Distances leaderboard and delete own entry
    await page.getByRole('button', { name: 'Indietro' }).click();
    await page.getByRole('button', { name: 'Classifica', exact: true }).click();
    await page.getByRole('button', { name: 'Lunghe distanze' }).click();
    await page.getByRole('button', { name: 'Elimina il tuo tempo su 10 km' }).click();
    await page.getByRole('button', { name: 'Elimina', exact: true }).click();
    await expect(longList.getByText('MaraRunner')).toHaveCount(0);

    await context.close();
  });
});
