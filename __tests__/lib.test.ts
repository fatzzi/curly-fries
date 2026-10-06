import { toIso } from '@/lib/dates';
import { classifyFile, isSlideKind } from '@/lib/fileTypes';
import { htmlToText, sanitizeHtml } from '@/lib/html';

describe('toIso', () => {
  it('handles epoch millis, numeric strings and { time } objects', () => {
    const iso = '2026-10-06T12:00:00.000Z';
    const ms = Date.parse(iso);
    expect(toIso(ms)).toBe(iso);
    expect(toIso(String(ms))).toBe(iso);
    expect(toIso({ time: ms, display: 'whatever' })).toBe(iso);
    expect(toIso({ time: String(ms) })).toBe(iso);
  });

  it('treats small numbers as epoch seconds', () => {
    expect(toIso(1_790_000_000)).toBe(new Date(1_790_000_000_000).toISOString());
  });

  it('parses Sakai yyyyMMddHHmmss(SSS) strings as UTC', () => {
    expect(toIso('20261006120000123')).toBe('2026-10-06T12:00:00.123Z');
    expect(toIso('20261006120000')).toBe('2026-10-06T12:00:00.000Z');
  });

  it('parses ISO strings', () => {
    expect(toIso('2026-09-01T10:00:00Z')).toBe('2026-09-01T10:00:00.000Z');
  });

  it('returns null for missing or garbage values', () => {
    for (const v of [null, undefined, '', '   ', 'not a date', {}, { time: null }, NaN, true, []]) {
      expect(toIso(v)).toBeNull();
    }
  });
});

describe('classifyFile', () => {
  it('prefers MIME type', () => {
    expect(classifyFile('x', 'application/pdf')).toBe('pdf');
    expect(
      classifyFile(
        'x',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      ),
    ).toBe('ppt');
    expect(
      classifyFile('x', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
    ).toBe('doc');
    expect(classifyFile('x', 'application/x-collection')).toBe('folder');
  });

  it('falls back to the extension', () => {
    expect(classifyFile('Notes.PDF')).toBe('pdf');
    expect(classifyFile('deck.pptx', 'application/octet-stream')).toBe('ppt');
    expect(classifyFile('essay.docx')).toBe('doc');
    expect(classifyFile('data.xlsx')).toBe('other');
    expect(classifyFile('noextension')).toBe('other');
  });

  it('knows which kinds are slides', () => {
    expect(isSlideKind('pdf')).toBe(true);
    expect(isSlideKind('ppt')).toBe(true);
    expect(isSlideKind('doc')).toBe(false);
  });
});

describe('sanitizeHtml', () => {
  it('keeps simple formatting and drops attributes', () => {
    expect(sanitizeHtml('<p class="x" onclick="evil()">Hi <b style="a:b">there</b></p>')).toBe(
      '<p>Hi <b>there</b></p>',
    );
  });

  it('removes scripts, styles and iframes with their content', () => {
    expect(sanitizeHtml('<p>a</p><script>alert(1)</script><style>p{}</style><p>b</p>')).toBe(
      '<p>a</p><p>b</p>',
    );
    expect(sanitizeHtml('ok<iframe src="x"></iframe>')).toBe('ok');
  });

  it('drops an unterminated script block', () => {
    expect(sanitizeHtml('<p>safe</p><script>alert(1)')).toBe('<p>safe</p>');
  });

  it('only keeps http(s) links', () => {
    expect(sanitizeHtml('<a href="https://x.edu/a?b=1">l</a>')).toBe(
      '<a href="https://x.edu/a?b=1">l</a>',
    );
    expect(sanitizeHtml('<a href="javascript:alert(1)">l</a>')).toBe('<a>l</a>');
  });

  it('drops unknown tags but keeps their text, and neutralises stray <', () => {
    expect(sanitizeHtml('<img src=x onerror=alert(1)>text<custom>more</custom>')).toBe('textmore');
    expect(sanitizeHtml('1 < 2')).toBe('1 &lt; 2');
  });

  it('handles empty input', () => {
    expect(sanitizeHtml(null)).toBe('');
    expect(sanitizeHtml(undefined)).toBe('');
  });
});

describe('htmlToText', () => {
  it('flattens to readable text', () => {
    expect(htmlToText('<p>One &amp; two</p><ul><li>a</li><li>b</li></ul>')).toBe('One & two\na\nb');
  });
});
