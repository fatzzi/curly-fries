import { z } from 'zod';

import { log } from '@/lib/logger';

/**
 * zod schemas for raw Sakai Entity Broker (`/direct/...json`) responses.
 *
 * Sakai instances differ by version and configuration, so every field except the bare minimum is
 * optional and unknown keys are ignored. Field NAMES follow the entity descriptions published by IBA
 * (docs/iba-sakai-describe.md); the exact JSON VALUE formats (especially dates) are still unverified
 * until the real responses are seen through the Developer screen.
 */

const id = z.union([z.string(), z.number()]).transform(String);
const text = z.string().nullish();
/**
 * Sakai timestamps: epoch millis, decimal epoch seconds (java.time.Instant), `{ time }`,
 * `{ epochSecond, nano }`, `yyyyMMddHHmmssSSS` strings, ISO. Normalised by `toIso` in the mappers.
 * The object form keeps unknown keys so `epochSecond`/`nano` survive parsing.
 */
const time = z.union([z.number(), z.string(), z.looseObject({})]).nullish();
const num = z.union([z.number(), z.string()]).nullish();

export const sessionSchema = z.object({
  id: id.optional(),
  userId: text,
  userEid: text,
  active: z.boolean().nullish(),
  creationTime: time,
  lastAccessedTime: time,
  maxInactiveInterval: num,
});

export const userSchema = z.object({
  id: id,
  eid: text,
  displayName: text,
  firstName: text,
  lastName: text,
  email: text,
});

export const siteSchema = z.object({
  id: id,
  title: text,
  shortDescription: text,
  description: text,
  type: text,
  published: z.boolean().nullish(),
  props: z.record(z.string(), z.unknown()).nullish(),
});

export const contentItemSchema = z.object({
  resourceId: text,
  id: text,
  entityId: text,
  name: text,
  title: text,
  /** Either "collection" or a MIME type, depending on the Sakai version. */
  type: text,
  mimeType: text,
  url: text,
  container: text,
  size: num,
  modifiedDate: time,
  numChildren: num,
  /** Some Sakai versions nest a folder's contents here instead of listing everything flat. */
  resourceChildren: z.array(z.unknown()).nullish(),
});

export const assignmentSchema = z.object({
  id: id,
  title: text,
  context: text,
  status: text,
  instructions: text,
  entityURL: text,
  dueTime: time,
  dueDate: time,
  openTime: time,
  openDate: time,
  closeTime: time,
  closeDate: time,
  /** IBA's entity also exposes pre-formatted strings next to the Instant fields. */
  dueTimeString: text,
  openTimeString: text,
  closeTimeString: text,
  submitted: z.boolean().nullish(),
  draft: z.boolean().nullish(),
  userSubmission: z.boolean().nullish(),
  /** The signed-in student's submissions; element shape unverified (see mapper). */
  submissions: z.array(z.unknown()).nullish(),
});

export const calendarEventSchema = z.object({
  eventId: id.optional(),
  id: id.optional(),
  title: text,
  description: text,
  type: text,
  siteId: text,
  siteName: text,
  /** Set on events that Sakai generated from an assignment due date (duplicates of the assignment). */
  assignmentId: text,
  firstTime: time,
  startTime: time,
});

export const announcementSchema = z.object({
  announcementId: id.optional(),
  id: id.optional(),
  title: text,
  body: text,
  siteId: text,
  siteTitle: text,
  createdOn: time,
  createdDate: time,
});

export const lessonItemSchema = z.object({
  id: id.optional(),
  name: text,
  type: z.union([z.number(), z.string()]).nullish(),
  /** For resource items: the Sakai content resource id, e.g. /group/{siteId}/slides.pdf */
  sakaiId: text,
  url: text,
  contentType: text,
  html: text,
  sequence: num,
});

export type RawSession = z.infer<typeof sessionSchema>;
export type RawUser = z.infer<typeof userSchema>;
export type RawSite = z.infer<typeof siteSchema>;
export type RawContentItem = z.infer<typeof contentItemSchema>;
export type RawAssignment = z.infer<typeof assignmentSchema>;
export type RawCalendarEvent = z.infer<typeof calendarEventSchema>;
export type RawAnnouncement = z.infer<typeof announcementSchema>;
export type RawLessonItem = z.infer<typeof lessonItemSchema>;

/**
 * Pulls the item array out of an Entity Broker payload: `{ <name>_collection: [...] }`,
 * a bare array, or an object with a single array property. Returns null if there is none.
 */
export function extractCollection(raw: unknown, key?: string): unknown[] | null {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (key && Array.isArray(obj[key])) return obj[key] as unknown[];
    const arrays = Object.values(obj).filter(Array.isArray);
    if (arrays.length === 1) return arrays[0] as unknown[];
  }
  return null;
}

/**
 * Parses each item independently; invalid items are dropped and logged by shape only
 * (field paths, never values) so one odd record cannot break a sync.
 */
export function parseItems<S extends z.ZodType>(
  schema: S,
  raw: unknown,
  label: string,
  key?: string,
): z.infer<S>[] {
  const items = extractCollection(raw, key);
  if (!items) {
    log.warn(`${label}: response had no item list`);
    return [];
  }
  const out: z.infer<S>[] = [];
  let dropped = 0;
  for (const item of items) {
    const res = schema.safeParse(item);
    if (res.success) out.push(res.data);
    else {
      dropped++;
      if (dropped <= 3) {
        log.warn(`${label}: dropped item with unexpected shape`, {
          fields: res.error.issues.map((i) => i.path.join('.') || '(root)'),
        });
      }
    }
  }
  if (dropped > 0) log.warn(`${label}: dropped ${dropped} of ${items.length} items`);
  return out;
}
