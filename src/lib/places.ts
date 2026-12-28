/**
 * v6/F6 — OTM va fan bo'yicha kutubxona.
 *
 * OTM faqat ro'yxatdan tanlanadi, fanni odam o'zi yozadi: yozilishi har xil bo'lsa ham (kirillcha, boshqa tutuq belgisi) manzili bitta.
 * Bo'lim (OTM va fan) sahifasi kutubxonada SECTION_MIN ta test yig'ilganda paydo bo'ladi, kamaysa yo'qoladi.
 */
import { getDatabase, publicQuizzes, SECTION_MIN } from './db.ts';
import { slugOf } from '../../shared/slug.ts';

export interface University { slug: string; name: string; short: string | null }
export interface Subject { slug: string; name: string }
export interface Section { otm: University; fan: Subject; tests: number }

export const FAN_MAX = 60;

const cleanName = (text: string) => {
  const name = text.normalize('NFC').replace(/\s+/g, ' ').trim();
  return name.charAt(0).toUpperCase() + name.slice(1);
};

export const universityExists = (slug: string): boolean =>
  Boolean(getDatabase().prepare('SELECT 1 FROM universities WHERE slug = ? AND is_active = 1').get(slug));

/** Yozilgan fanning manzildagi nomi. Yangi bo'lsa, ro'yxatga qo'shiladi (nomi birinchi yozgan odamnikicha qoladi). Harfi yo'q matn uchun null */
export function subjectSlug(text: string): string | null {
  const slug = slugOf(text);
  if (!slug) return null;
  getDatabase().prepare('INSERT INTO subjects (slug, name) VALUES (?, ?) ON CONFLICT(slug) DO NOTHING').run(slug, cleanName(text).slice(0, FAN_MAX));
  return slug;
}

/** Test qo'shayotganda tanlash uchun ro'yxatlar. Odamlar yozgan fan bir nechta ochiq testda uchragandan keyin taklif qilinadi. */
export function listPlaces(userId?: string): { universities: (University & { aliases: string | null })[]; subjects: string[]; last: string | null } {
  const db = getDatabase();
  const subjects = db.prepare(`
    SELECT s.name FROM subjects s WHERE s.is_active = 1 AND (s.seeded = 1 OR (
      SELECT COUNT(DISTINCT q.user_id) FROM quizzes q WHERE q.subject_slug = s.slug AND q.visibility = 'public'
    ) >= ?) ORDER BY s.name COLLATE NOCASE
  `).all(SECTION_MIN) as { name: string }[];
  const last = userId && db.prepare(`
    SELECT q.university AS slug FROM quizzes q JOIN universities u ON u.slug = q.university AND u.is_active = 1
    WHERE q.user_id = ? ORDER BY q.created_at DESC, q.rowid DESC LIMIT 1
  `).get(userId) as { slug: string } | undefined;
  return {
    universities: db.prepare('SELECT slug, name, short, aliases FROM universities WHERE is_active = 1 ORDER BY sort, name').all() as any[],
    subjects: subjects.map((s) => s.name),
    last: (last && last.slug) || null,
  };
}

/** Testning OTMi va fani, egasi belgilagan bo'lsa. path: shu bo'lim sahifasi, hozir ochilgan bo'lsa */
export interface QuizPlace { otm: University | null; fan: string | null; path?: string }
export function placeOf(quiz: { university?: string | null; subject_slug?: string | null }): QuizPlace | null {
  if (!quiz.university && !quiz.subject_slug) return null;
  const db = getDatabase();
  const otm = db.prepare('SELECT slug, name, short FROM universities WHERE slug = ? AND is_active = 1').get(quiz.university || '') as University | undefined;
  const fan = db.prepare('SELECT name FROM subjects WHERE slug = ? AND is_active = 1').get(quiz.subject_slug || '') as { name: string } | undefined;
  const section = otm && fan && getSection(otm.slug, quiz.subject_slug!);
  return { otm: otm ? { ...otm } : null, fan: fan?.name ?? null, ...(section && { path: sectionPath(section) }) };
}

// ---------- Admin ----------
const PUBLIC_COUNT = (column: string) => `(SELECT COUNT(*) FROM quizzes q WHERE q.${column} = p.slug AND q.visibility = 'public')`;
export function placesForAdmin() {
  const db = getDatabase();
  return {
    universities: db.prepare(`SELECT p.slug, p.name, p.short, p.aliases, p.is_active, ${PUBLIC_COUNT('university')} AS tests FROM universities p ORDER BY tests DESC, p.sort, p.name`).all() as any[],
    // Boshlang'ich ro'yxatdagi, hali ishlatilmagan fanlarda qiladigan ish yo'q
    subjects: db.prepare(`SELECT p.slug, p.name, p.seeded, p.is_active, ${PUBLIC_COUNT('subject_slug')} AS tests FROM subjects p
      WHERE p.seeded = 0 OR p.is_active = 0 OR EXISTS (SELECT 1 FROM quizzes q WHERE q.subject_slug = p.slug) ORDER BY tests DESC, p.name COLLATE NOCASE`).all() as any[],
  };
}

export interface PlacePatch { name?: string; short?: string | null; aliases?: string | null; isActive?: boolean }
/** Yangi OTM. Manzildagi nomi qisqa nomidan (bo'lmasa to'lig'idan) olinadi va keyin o'zgarmaydi: havolalar buzilmasin. null: bunday OTM bor */
export function addUniversity(p: { name: string; short?: string | null; aliases?: string | null }): string | null {
  const slug = slugOf(p.short || p.name);
  if (!slug) return null;
  const added = getDatabase().prepare('INSERT OR IGNORE INTO universities (slug, name, short, aliases) VALUES (?, ?, ?, ?)').run(slug, p.name, p.short || null, p.aliases || null);
  return Number(added.changes) ? slug : null;
}
export function updatePlace(kind: 'universities' | 'subjects', slug: string, p: PlacePatch): boolean {
  const set: [string, string | number | null][] = [];
  if (p.name !== undefined) set.push(['name', p.name]);
  if (p.isActive !== undefined) set.push(['is_active', p.isActive ? 1 : 0]);
  if (kind === 'universities') {
    if (p.short !== undefined) set.push(['short', p.short || null]);
    if (p.aliases !== undefined) set.push(['aliases', p.aliases || null]);
  }
  if (!set.length) return universityOrSubject(kind, slug);
  return Number(getDatabase().prepare(`UPDATE ${kind} SET ${set.map(([c]) => `${c} = ?`).join(', ')} WHERE slug = ?`).run(...set.map(([, v]) => v), slug).changes) > 0;
}
const universityOrSubject = (kind: 'universities' | 'subjects', slug: string) => Boolean(getDatabase().prepare(`SELECT 1 FROM ${kind} WHERE slug = ?`).get(slug));

const sectionOf = (r: any): Section => ({ otm: { slug: r.otm, name: r.otm_name, short: r.otm_short }, fan: { slug: r.fan, name: r.fan_name }, tests: Number(r.tests) });

/** Sahifasi bor bo'limlar, testi ko'pi oldin. Bitta fayldan ochilgan testlar bitta sanaladi. */
export function listSections(only?: { otm: string; fan: string }): Section[] {
  const { cte, values } = publicQuizzes({ section: only ?? 'all' });
  return (getDatabase().prepare(`
    ${cte}
    SELECT u.slug AS otm, u.name AS otm_name, u.short AS otm_short, s.slug AS fan, s.name AS fan_name, COUNT(*) AS tests
    FROM shown JOIN quizzes q ON q.id = shown.id
    JOIN universities u ON u.slug = q.university AND u.is_active = 1 JOIN subjects s ON s.slug = q.subject_slug AND s.is_active = 1
    GROUP BY u.slug, s.slug HAVING COUNT(*) >= ? ORDER BY tests DESC, s.name, u.sort
  `).all(...values, SECTION_MIN) as any[]).map(sectionOf);
}

export const getSection = (otm: string, fan: string): Section | null => listSections({ otm, fan })[0] ?? null;

export const sectionPath = (s: Section): string => `/library/${s.otm.slug}/${s.fan.slug}`;
