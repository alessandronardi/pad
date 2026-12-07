/**
 * Parser e navigatore client-side leggero per `/t/:trackId` e vista corrente.
 * Supporta navigazione via hash (`#leaderboard`) e query (`?view=leaderboard`).
 */

import { TRACK_ID } from '../config';

export type AppView =
  | 'home'
  | 'timer'
  | 'result'
  | 'leaderboard'
  | 'profile'
  | 'privacy'
  | 'onboarding';

const VALID_VIEWS = new Set<AppView>([
  'home',
  'timer',
  'result',
  'leaderboard',
  'profile',
  'privacy',
  'onboarding',
]);

export interface ParsedRoute {
  trackId: string;
  view: AppView;
}

export interface RouteLocationLike {
  pathname: string;
  hash?: string;
  search?: string;
}

const listeners = new Set<(route: ParsedRoute) => void>();

function normalizeView(raw: string | null | undefined): AppView {
  if (!raw) return 'home';
  const stripped = raw.replace(/^#\/?/, '').trim();
  if (!stripped || stripped.toLowerCase().startsWith('qr=') || new URLSearchParams(stripped).has('qr')) {
    return 'home';
  }
  const cleaned = stripped.toLowerCase() as AppView;
  return VALID_VIEWS.has(cleaned) ? cleaned : 'home';
}

/**
 * Estrae `trackId` da `/t/:trackId` (default `CONFIG.TRACK_ID`) e la vista da hash o query.
 */
export function parseRoute(loc?: RouteLocationLike): ParsedRoute {
  const target: RouteLocationLike =
    loc ??
    (typeof window !== 'undefined'
      ? {
          pathname: window.location.pathname,
          hash: window.location.hash,
          search: window.location.search,
        }
      : { pathname: `/t/${TRACK_ID}`, hash: '', search: '' });

  const trackMatch = target.pathname.match(/\/t\/([^/?#]+)/i);
  const trackId = trackMatch?.[1] ? decodeURIComponent(trackMatch[1]) : TRACK_ID;

  let view: AppView = 'home';
  if (target.hash && target.hash.length > 1) {
    view = normalizeView(target.hash);
  } else if (target.search) {
    const params = new URLSearchParams(target.search);
    view = normalizeView(params.get('view'));
  }

  return { trackId, view };
}

/**
 * Costruisce l'URL canonico `/t/:trackId` con eventuale hash della vista.
 */
export function buildRouteUrl(trackId: string, view: AppView = 'home'): string {
  const base = `/t/${encodeURIComponent(trackId || TRACK_ID)}`;
  return view === 'home' ? base : `${base}#${view}`;
}

/**
 * Rimuove immediatamente il parametro `qr` da hash o query dell'URL corrente tramite
 * `history.replaceState`, senza salvare o persistere il token in alcun modo.
 * Restituisce `true` se un parametro `qr` era presente ed è stato rimosso.
 */
export function stripQrFromLocation(): boolean {
  if (typeof window === 'undefined' || typeof window.location === 'undefined') {
    return false;
  }

  const hashBody = (window.location.hash ?? '').replace(/^#/, '');
  const hasQrInHash = hashBody.length > 0 && new URLSearchParams(hashBody).has('qr');
  const hasQrInSearch =
    typeof window.location.search === 'string' &&
    window.location.search.length > 0 &&
    new URLSearchParams(window.location.search).has('qr');

  if (!hasQrInHash && !hasQrInSearch) {
    return false;
  }

  const parsed = parseRoute();
  const cleanUrl = buildRouteUrl(parsed.trackId, parsed.view);

  if (typeof window.history !== 'undefined' && typeof window.history.replaceState === 'function') {
    window.history.replaceState(null, '', cleanUrl);
  }

  return true;
}

/**
 * Naviga verso una vista aggiornando la cronologia del browser senza ricaricare la pagina.
 */
export function navigateTo(view: AppView, trackId?: string): ParsedRoute {
  const current = parseRoute();
  const nextTrackId = trackId ?? current.trackId;
  const nextRoute: ParsedRoute = { trackId: nextTrackId, view };

  if (typeof window !== 'undefined' && typeof window.history !== 'undefined') {
    const nextUrl = buildRouteUrl(nextTrackId, view);
    const currentUrl = `${window.location.pathname}${window.location.hash}`;
    if (currentUrl !== nextUrl) {
      window.history.pushState(null, '', nextUrl);
    }
  }

  for (const listener of listeners) {
    listener(nextRoute);
  }

  return nextRoute;
}

/**
 * Sottoscrive i cambi rotta (`popstate`, `hashchange` e `navigateTo`).
 */
export function onRouteChange(listener: (route: ParsedRoute) => void): () => void {
  listeners.add(listener);

  const handleBrowserChange = () => {
    listener(parseRoute());
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('popstate', handleBrowserChange);
    window.addEventListener('hashchange', handleBrowserChange);
  }

  return () => {
    listeners.delete(listener);
    if (typeof window !== 'undefined') {
      window.removeEventListener('popstate', handleBrowserChange);
      window.removeEventListener('hashchange', handleBrowserChange);
    }
  };
}
