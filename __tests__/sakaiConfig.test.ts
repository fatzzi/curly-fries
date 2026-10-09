/** @jest-environment node */
import {
  isAllowedNavigation,
  looksLoggedIn,
  normalizeBaseUrl,
  registrableDomain,
  webLoginUrl,
} from '@/sakai/config';
import { MemoryCookieJar, parseSetCookie, splitSetCookie } from '@/sakai/cookies';
import { redact, REDACTED } from '@/lib/redact';

describe('normalizeBaseUrl', () => {
  it('normalises to an https origin', () => {
    for (const input of [
      'lms.iba.edu.pk',
      ' https://lms.iba.edu.pk/ ',
      'https://LMS.iba.edu.pk/portal/xlogin?x=1#top',
    ]) {
      expect(normalizeBaseUrl(input)).toEqual({
        ok: true,
        baseUrl: 'https://lms.iba.edu.pk',
        host: 'lms.iba.edu.pk',
      });
    }
  });

  it('rejects http except for local hosts in dev', () => {
    expect(normalizeBaseUrl('http://lms.iba.edu.pk', { allowInsecureLocal: true }).ok).toBe(false);
    expect(normalizeBaseUrl('http://localhost:8787', { allowInsecureLocal: true })).toMatchObject({
      ok: true,
      baseUrl: 'http://localhost:8787',
    });
    expect(normalizeBaseUrl('http://10.0.2.2:8787', { allowInsecureLocal: true }).ok).toBe(true);
    expect(normalizeBaseUrl('http://localhost:8787', { allowInsecureLocal: false }).ok).toBe(false);
  });

  it('rejects junk', () => {
    for (const input of [
      '',
      '   ',
      'ftp://x.edu',
      'https://user:pw@x.edu',
      'https://intranet',
      'ht!tp://',
    ]) {
      expect(normalizeBaseUrl(input).ok).toBe(false);
    }
  });
});

describe('WebView navigation allow-list', () => {
  const base = 'https://lms.iba.edu.pk';

  it('allows the university domain and its subdomains', () => {
    expect(isAllowedNavigation('https://lms.iba.edu.pk/portal', base)).toBe(true);
    expect(isAllowedNavigation('https://sso.iba.edu.pk/login', base)).toBe(true);
    expect(isAllowedNavigation('about:blank', base)).toBe(true);
  });

  it('blocks other hosts, look-alikes, plain http and odd schemes', () => {
    expect(isAllowedNavigation('https://evil.example.com/', base)).toBe(false);
    expect(isAllowedNavigation('https://iba.edu.pk.evil.com/', base)).toBe(false);
    expect(isAllowedNavigation('https://notiba.edu.pk/', base)).toBe(false);
    expect(isAllowedNavigation('https://edu.pk/', base)).toBe(false);
    expect(isAllowedNavigation('http://lms.iba.edu.pk/', base)).toBe(false);
    expect(isAllowedNavigation('javascript:alert(1)', base)).toBe(false);
    expect(isAllowedNavigation('not a url', base)).toBe(false);
  });

  it('allows user-approved SSO hosts', () => {
    expect(isAllowedNavigation('https://login.microsoftonline.com/x', base)).toBe(false);
    expect(
      isAllowedNavigation('https://login.microsoftonline.com/x', base, [
        'login.microsoftonline.com',
      ]),
    ).toBe(true);
  });

  it('only allows the exact local host for local dev servers', () => {
    expect(isAllowedNavigation('http://localhost:8787/portal', 'http://localhost:8787')).toBe(true);
    expect(isAllowedNavigation('http://evil.localhost/', 'http://localhost:8787')).toBe(false);
  });

  it('computes registrable domains', () => {
    expect(registrableDomain('lms.iba.edu.pk')).toBe('iba.edu.pk');
    expect(registrableDomain('lms.example.edu')).toBe('example.edu');
    expect(registrableDomain('vle.uni.ac.uk')).toBe('uni.ac.uk');
    expect(registrableDomain('example.edu')).toBe('example.edu');
  });
});

describe('login detection', () => {
  const base = 'https://lms.iba.edu.pk';
  it('recognises logged-in portal pages only', () => {
    expect(looksLoggedIn('https://lms.iba.edu.pk/portal', base)).toBe(true);
    expect(looksLoggedIn('https://lms.iba.edu.pk/portal/site/abc', base)).toBe(true);
    expect(looksLoggedIn('https://lms.iba.edu.pk/portal/xlogin', base)).toBe(false);
    expect(looksLoggedIn('https://lms.iba.edu.pk/portal/login', base)).toBe(false);
    expect(looksLoggedIn('https://other.edu/portal', base)).toBe(false);
    expect(webLoginUrl(base)).toBe('https://lms.iba.edu.pk/portal/login');
  });
});

describe('cookies', () => {
  it('parses Set-Cookie lines', () => {
    expect(parseSetCookie('JSESSIONID=abc.node1; Path=/; HttpOnly; Secure')).toEqual({
      name: 'JSESSIONID',
      value: 'abc.node1',
      path: '/',
      httpOnly: true,
      secure: true,
    });
    expect(parseSetCookie('garbage')).toBeNull();
  });

  it('splits combined headers without breaking Expires dates', () => {
    expect(
      splitSetCookie('a=1; Expires=Wed, 21 Oct 2026 07:28:00 GMT; Path=/, b=2; Path=/x'),
    ).toEqual(['a=1; Expires=Wed, 21 Oct 2026 07:28:00 GMT; Path=/', 'b=2; Path=/x']);
  });

  it('memory jar captures, expires, restores and clears', async () => {
    const jar = new MemoryCookieJar();
    jar.capture(new Response('', { headers: { 'set-cookie': 'a=1; Path=/' } }));
    const headers = new Headers();
    await jar.attach(headers);
    expect(headers.get('cookie')).toBe('a=1');
    jar.capture(
      new Response('', { headers: { 'set-cookie': 'a=; Expires=Thu, 01 Jan 1970 00:00:00 GMT' } }),
    );
    const after = new Headers();
    await jar.attach(after);
    expect(after.has('cookie')).toBe(false);

    await jar.restore([{ name: 'x', value: 'y' }]);
    expect(await jar.snapshot()).toEqual([{ name: 'x', value: 'y' }]);
    await jar.clear();
    expect(await jar.downloadHeader()).toBeNull();
  });
});

describe('redact', () => {
  it('masks personal fields and emails but keeps structure', () => {
    const out = JSON.parse(
      redact(
        JSON.stringify({
          id: 'student-1',
          eid: '26001',
          displayName: 'Demo Student',
          email: 'demo@example.edu',
          title: 'Mail me at someone@school.edu',
          nested: [{ firstName: 'A', size: 5 }],
        }),
      ),
    );
    expect(out).toEqual({
      id: 'student-1',
      eid: REDACTED,
      displayName: REDACTED,
      email: REDACTED,
      title: `Mail me at ${REDACTED}`,
      nested: [{ firstName: REDACTED, size: 5 }],
    });
  });

  it('handles non-JSON text', () => {
    expect(redact('<p>contact a@b.co</p>')).toBe(`<p>contact ${REDACTED}</p>`);
  });
});
