import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateSecret, formatSecret } from '../../src/lib/crypto';
import { parseTrackQrPayload } from '../../src/lib/qr-scanner';
import { parseRoute, stripQrFromLocation } from '../../src/lib/router';

describe('parseTrackQrPayload', () => {
  const TRACK_ID = 'parco-1';

  it('accepts a valid #qr= URL and returns normalized trackId and qrToken', () => {
    const token = generateSecret();
    const res = parseTrackQrPayload(`https://pal.example.com/t/${TRACK_ID}#qr=${token}`, TRACK_ID);
    expect(res).toEqual({
      ok: true,
      trackId: TRACK_ID,
      qrToken: token,
    });
  });

  it('accepts a valid ?qr= query URL', () => {
    const token = generateSecret();
    const res = parseTrackQrPayload(`https://pal.example.com/t/${TRACK_ID}?qr=${token}`, TRACK_ID);
    expect(res).toEqual({
      ok: true,
      trackId: TRACK_ID,
      qrToken: token,
    });
  });

  it('normalizes lowercase and hyphenated tokens', () => {
    const token = generateSecret();
    const formattedLower = formatSecret(token).toLowerCase();
    const res = parseTrackQrPayload(
      `https://pal.example.com/t/${TRACK_ID}#qr=${formattedLower}`,
      TRACK_ID,
    );
    expect(res).toEqual({
      ok: true,
      trackId: TRACK_ID,
      qrToken: token,
    });
  });

  it('rejects a QR belonging to a different track with wrong_track', () => {
    const token = generateSecret();
    const res = parseTrackQrPayload(`https://pal.example.com/t/altro-parco#qr=${token}`, TRACK_ID);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toBe('wrong_track');
      expect(res.message.length).toBeGreaterThan(0);
    }
  });

  it('rejects a track URL without qr token with missing_token', () => {
    const resNoHash = parseTrackQrPayload(`https://pal.example.com/t/${TRACK_ID}`, TRACK_ID);
    expect(resNoHash.ok).toBe(false);
    if (!resNoHash.ok) {
      expect(resNoHash.reason).toBe('missing_token');
    }

    const resEmptyQr = parseTrackQrPayload(`https://pal.example.com/t/${TRACK_ID}#qr=`, TRACK_ID);
    expect(resEmptyQr.ok).toBe(false);
    if (!resEmptyQr.ok) {
      expect(resEmptyQr.reason).toBe('missing_token');
    }
  });

  it('rejects invalid token formats and non-URLs with invalid_format', () => {
    const resNonUrl = parseTrackQrPayload('not-a-url-at-all', TRACK_ID);
    expect(resNonUrl.ok).toBe(false);
    if (!resNonUrl.ok) {
      expect(resNonUrl.reason).toBe('invalid_format');
    }

    const resNonHttp = parseTrackQrPayload(`javascript:alert(1)`, TRACK_ID);
    expect(resNonHttp.ok).toBe(false);
    if (!resNonHttp.ok) {
      expect(resNonHttp.reason).toBe('invalid_format');
    }

    const resNoTrackPath = parseTrackQrPayload(
      `https://pal.example.com/other#qr=${generateSecret()}`,
      TRACK_ID,
    );
    expect(resNoTrackPath.ok).toBe(false);
    if (!resNoTrackPath.ok) {
      expect(resNoTrackPath.reason).toBe('invalid_format');
    }

    const resBadToken = parseTrackQrPayload(
      `https://pal.example.com/t/${TRACK_ID}#qr=TOO-SHORT`,
      TRACK_ID,
    );
    expect(resBadToken.ok).toBe(false);
    if (!resBadToken.ok) {
      expect(resBadToken.reason).toBe('invalid_format');
    }
  });
});

describe('router QR handling & stripQrFromLocation', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('treats #qr=... hash as home view in parseRoute', () => {
    const token = generateSecret();
    expect(parseRoute({ pathname: '/t/parco-1', hash: `#qr=${token}`, search: '' })).toEqual({
      trackId: 'parco-1',
      view: 'home',
    });
  });

  it('strips #qr=... from window.location via history.replaceState and returns true', () => {
    const token = generateSecret();
    const replaceState = vi.fn();
    vi.stubGlobal('window', {
      location: {
        pathname: '/t/parco-1',
        hash: `#qr=${token}`,
        search: '',
      },
      history: {
        replaceState,
      },
    });

    expect(stripQrFromLocation()).toBe(true);
    expect(replaceState).toHaveBeenCalledTimes(1);
    expect(replaceState).toHaveBeenCalledWith(null, '', '/t/parco-1');
  });

  it('strips ?qr=... from window.location via history.replaceState and returns true', () => {
    const token = generateSecret();
    const replaceState = vi.fn();
    vi.stubGlobal('window', {
      location: {
        pathname: '/t/parco-1',
        hash: '',
        search: `?qr=${token}`,
      },
      history: {
        replaceState,
      },
    });

    expect(stripQrFromLocation()).toBe(true);
    expect(replaceState).toHaveBeenCalledTimes(1);
    expect(replaceState).toHaveBeenCalledWith(null, '', '/t/parco-1');
  });

  it('returns false and does not call replaceState when no qr parameter is present', () => {
    const replaceState = vi.fn();
    vi.stubGlobal('window', {
      location: {
        pathname: '/t/parco-1',
        hash: '#leaderboard',
        search: '',
      },
      history: {
        replaceState,
      },
    });

    expect(stripQrFromLocation()).toBe(false);
    expect(replaceState).not.toHaveBeenCalled();
  });
});
