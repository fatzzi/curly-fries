/** App domain models. Sakai JSON is mapped into these in src/sakai/mappers.ts. All dates are UTC ISO strings. */

export type FileKind = 'folder' | 'pdf' | 'ppt' | 'doc' | 'other';
export type FileSource = 'resources' | 'lessons' | 'both';

export type DeadlineSource = 'assignment' | 'calendar' | 'quiz' | 'manual';
export type DeadlineStatus = 'open' | 'submitted' | 'closed' | 'unknown';

export interface SakaiUser {
  id: string;
  eid: string;
  displayName: string;
  email: string | null;
}

export interface Course {
  id: string; // Sakai site id
  title: string;
  code: string | null;
  term: string | null;
}

export interface FileNode {
  id: string; // Sakai resource id (e.g. /group/{siteId}/Week1/slides.pdf) or lessons:{...}
  courseId: string;
  parentId: string | null;
  name: string;
  kind: FileKind;
  mimeType: string | null;
  size: number | null;
  remoteUrl: string | null;
  modifiedAt: string | null;
  source: FileSource;
}

export interface Deadline {
  id: string;
  courseId: string | null; // null for manual deadlines not tied to a course
  source: DeadlineSource;
  title: string;
  description: string | null; // sanitized HTML
  dueAt: string;
  openAt: string | null;
  status: DeadlineStatus;
  remoteUrl: string | null;
}

export interface Announcement {
  id: string;
  courseId: string | null;
  title: string;
  body: string; // sanitized HTML
  createdAt: string;
}

/** Everything the app learns about one course in a sync. */
export interface CourseSnapshot {
  course: Course;
  files: FileNode[];
  deadlines: Deadline[];
}

/** The seam that lets other LMSs (Moodle, Canvas) be added later. */
export interface LmsProvider {
  getCurrentUser(): Promise<SakaiUser>;
  listCourses(): Promise<Course[]>;
  listFiles(courseId: string): Promise<FileNode[]>;
  listDeadlines(courseId: string): Promise<Deadline[]>;
  listAnnouncements(): Promise<Announcement[]>;
}
