/**
 * Short, readable course names. IBA titles look like
 *   "BUSINESS COMMUNICATION (Class No 102025) - Fall 2026"
 *   "CALCULUS - I [000391] [MTS 101] (Class: 96802 ) - Fall 2024"
 * which are too long for a card. We drop the term suffix, bracketed codes and the class number, tidy
 * ALL-CAPS into Title Case, and keep the class (section) number separately so two sections of the
 * same course can still be told apart.
 */

const TERM_SUFFIX = /\s*[-–]\s*(fall|spring|summer|winter)\s+\d{4}\s*$/i;
/** "(Class No 102025)", "(Class: 96802 )", "(Class No.: 100497 - LAB)", "(Class No 1 / Class No: 2)" */
const CLASS_NO = /\(\s*Class\b([^)]*)\)/i;
const SMALL_WORDS = new Set(['and', 'of', 'the', 'in', 'to', 'for', 'a', 'an', 'on', 'with']);
const ROMAN = /^(i|ii|iii|iv|v|vi|vii|viii|ix|x)$/i;

function titleCase(s: string): string {
  return s
    .toLowerCase()
    .split(/(\s+|-|&)/)
    .map((w, i) => {
      if (ROMAN.test(w)) return w.toUpperCase();
      if (i > 0 && SMALL_WORDS.has(w)) return w;
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join('');
}

export interface CourseLabel {
  /** e.g. "Business Communication" */
  name: string;
  /** Class/section number, e.g. "102025", or null. */
  section: string | null;
}

export function courseLabel(title: string): CourseLabel {
  let t = title.trim().replace(TERM_SUFFIX, '');
  let section: string | null = null;
  const m = CLASS_NO.exec(t);
  if (m) {
    const inner = m[1] ?? '';
    const num = inner.match(/\d{4,}/)?.[0] ?? null;
    section = num && /\blab\b/i.test(inner) ? `${num} Lab` : num;
    t = t.replace(m[0], ' ');
  }
  t = t
    .replace(/\[[^\]]*\]/g, ' ') // [000391] [MTS 101]
    .replace(/\(\s*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s*[-–]\s*$/, '')
    .trim();
  // Only re-case shouty titles; leave "Computer Security" etc. as written.
  const letters = t.replace(/[^A-Za-z]/g, '');
  const shouty = letters.length > 3 && letters === letters.toUpperCase();
  return { name: (shouty ? titleCase(t) : t) || title.trim(), section };
}

/** One-line label for lists: "Business Communication · 102025" (or the course code when known). */
export function shortCourseName(course: { title: string; code?: string | null }): string {
  const { name, section } = courseLabel(course.title);
  return section ? `${name} · ${section}` : name;
}
