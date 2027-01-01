/**
 * v6/F9.3 — Majburiy obuna. Bot, sayt va Mini App shu bitta funksiyadan (`gateFor`) so'raydi, klientga ishonilmaydi.
 *
 *  - Standart o'chiq. O'chiq bo'lsa, Telegram'dan hech narsa so'ralmaydi.
 *  - Bilib bo'lmasa (Telegram javob bermadi, bot admin emas, baza xatosi), odam o'tkaziladi: kanaldagi nosozlik ishni to'xtatmaydi.
 *  - To'siq faqat yangi fayl va yangi test oldida turadi. Yechish, natija, xona va to'lov yo'llari bu funksiyani umuman chaqirmaydi.
 */
import { getDatabase, getUser } from '../lib/db.ts';
import { env } from '../lib/env.ts';
import { getEffectiveEntitlements, inTransaction } from '../lib/entitlements.ts';
import { reportError } from '../lib/error-report.ts';
import { track } from '../lib/events.ts';
import { escapeHtml } from '../lib/security.ts';
import { getSetting, setSetting } from '../lib/settings.ts';
import { canTellAdmins, tellAdmins } from './telegram-bot.ts';
import { tgName } from '../../shared/about.ts';
import { GATE_MAX, GATE_STOPS, type GateAction, type GateChat, type GateWhen } from '../../shared/gate.ts';
import { tashkentDay } from '../../shared/tashkent.ts';

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
/** A'zolik qancha vaqt qayta so'ralmaydi */
const MEMBER_MS = 6 * HOUR, STRANGER_MS = 30_000;
/** "A'zo bo'ldim" bosilganda Telegram'dan yangidan so'raladi, lekin ketma-ket bosilsa shundan tez emas */
const PRESS_MS = 3000;
/** Kanal javob bermasa, shuncha vaqt odamlar tekshirilmay o'tadi: har kim 4 soniyadan kutib qolmaydi */
const BROKEN_MS = MINUTE;
/** Botning adminligi faqat kimdir to'xtatilishidan oldin va daqiqasiga ko'pi bilan bir marta so'raladi */
const BOT_ADMIN_MS = MINUTE;
const TIMEOUT_MS = 4000;
/** Ekranni ko'rib, shuncha vaqtda a'zo bo'lmagan odam "ketdi" deb sanaladi */
const LEFT_MS = DAY;
const WAIT_DAYS = 7;
const WAIT_FILES = 10;
const CACHE_MAX = 20_000;

// ====================== SOZLAMA ======================
export const isGateOn = () => getSetting('gate_enabled', 'false') === 'true';
export function gateWhen(): GateWhen {
  const saved = getSetting('gate_when');
  return saved && saved in GATE_STOPS ? (saved as GateWhen) : 'second';
}
export function saveGate(next: { enabled?: boolean; when?: GateWhen }, adminId: string): void {
  if (next.enabled !== undefined) setSetting('gate_enabled', String(next.enabled), adminId);
  if (next.when) setSetting('gate_when', next.when, adminId);
}

/** admin: bot u yerda admin emas yoki kanal topilmadi, telegram: Telegram javob bermadi */
type Problem = 'admin' | 'telegram';
interface Row extends GateChat { chat_id: string; enabled: number; ends_on: string | null; problem: Problem | null; told: Problem | null; told_at: number | null }

const rows = () => getDatabase().prepare('SELECT * FROM gate_channels ORDER BY created_at, chat_id').all() as unknown as Row[];
const isOver = (c: Row) => Boolean(c.ends_on && c.ends_on < tashkentDay());
const activeChats = () => rows().filter((c) => c.enabled && !isOver(c));

// ====================== TELEGRAM ======================
type Reply = { ok: true; result: any } | { ok: false; code: number; description: string };
/** code 0: javob kelmadi. Xato matniga manzil (unda token bor) tushmaydi */
async function ask(method: string, body: object): Promise<Reply> {
  try {
    const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const d: any = await res.json();
    return d.ok ? { ok: true, result: d.result } : { ok: false, code: Number(d.error_code) || 0, description: String(d.description ?? '') };
  } catch {
    return { ok: false, code: 0, description: '' };
  }
}
const silent = (code: number) => code === 0 || code === 429 || code >= 500;

/** null: Telegram javob bermadi */
async function askBotAdmin(chatId: string): Promise<boolean | null> {
  const r = await ask('getChatMember', { chat_id: chatId, user_id: Number(env.TELEGRAM_BOT_TOKEN!.split(':')[0]) });
  if (r.ok === false) return silent(r.code) ? null : false;
  return ['creator', 'administrator'].includes(r.result?.status);
}

// ====================== TEKSHIRUV ======================
/** `kanal:odam` -> natija. Faqat xotirada: server qayta yonsa, yangidan so'raladi */
const seen = new Map<string, { member: boolean; at: number }>();
const brokenUntil = new Map<string, number>();
const botAdminUntil = new Map<string, number>();
/** Testlar uchun: server qayta yongandek */
export function forgetGate(): void { seen.clear(); brokenUntil.clear(); botAdminUntil.clear(); }

const isFresh = (s: { member: boolean; at: number }, now: number) => now - s.at < (s.member ? MEMBER_MS : STRANGER_MS);
function remember(key: string, member: boolean, now: number): void {
  if (seen.size >= CACHE_MAX) for (const [k, s] of seen) if (!isFresh(s, now)) seen.delete(k);
  // Hammasi yangi bo'lsa, eng eskisi chiqadi
  if (seen.size >= CACHE_MAX) seen.delete(seen.keys().next().value!);
  seen.delete(key);
  seen.set(key, { member, at: now });
}

const PROBLEM_TEXT: Record<Problem, string> = {
  admin: "Bot u yerda admin emas yoki kanal topilmadi. Botni admin qilib qo'shing va admin panelda «Tekshirish» ni bosing.",
  telegram: "Telegram javob bermadi. O'zi tiklanadi, hozir qiladigan ish yo'q.",
};
/** Tekshirib bo'lmadi. Bitta nosozlik haqida adminga bitta xabar boradi, uzilib-ulanib tursa ham kuniga bittadan ko'p emas */
function broken(c: Row, why: Problem, now: number): null {
  brokenUntil.set(c.chat_id, now + BROKEN_MS);
  botAdminUntil.delete(c.chat_id);
  if (c.problem === why || c.problem === 'admin') return null;
  const tell = c.told !== why || (c.told_at ?? 0) < now - DAY;
  // Bir vaqtda ikki odam tekshirilgan bo'lsa, xabarni faqat birinchisi yuboradi
  const { changes } = getDatabase().prepare(`UPDATE gate_channels SET problem = ?${tell ? ', told = ?, told_at = ?' : ''} WHERE chat_id = ? AND problem IS ?`)
    .run(why, ...(tell ? [why, now] : []), c.chat_id, c.problem);
  if (Number(changes) && tell && canTellAdmins()) {
    void tellAdmins(`<b>Majburiy obuna tekshirilmayapti</b>\n${escapeHtml(c.title)}\n\n${PROBLEM_TEXT[why]}\n\nUngacha odamlar bu kanalga a'zo bo'lmasdan ham o'taveradi.`).catch(() => {});
  }
  return null;
}
const healthy = (chatId: string) => { brokenUntil.delete(chatId); getDatabase().prepare('UPDATE gate_channels SET problem = NULL WHERE chat_id = ? AND problem IS NOT NULL').run(chatId); };

/** null: bilib bo'lmadi, odam o'tadi */
async function isMember(c: Row, uid: string, pressed: boolean): Promise<boolean | null> {
  const now = Date.now();
  if ((brokenUntil.get(c.chat_id) ?? 0) > now) return null;
  const key = `${c.chat_id}:${uid}`;
  const known = seen.get(key);
  if (known && isFresh(known, now) && !(pressed && !known.member && now - known.at >= PRESS_MS)) return known.member;

  const r = await ask('getChatMember', { chat_id: c.chat_id, user_id: Number(uid) });
  if (r.ok === false) {
    // Telegram shu odamning o'zini taniy olmadi: kanal joyida, adminga yoziladigan gap yo'q
    if (/user not found|user_id_invalid|participant_id_invalid|member not found|invalid user/i.test(r.description)) return null;
    return broken(c, silent(r.code) ? 'telegram' : 'admin', now);
  }
  const { status, is_member } = r.result ?? {};
  const member = ['creator', 'administrator', 'member'].includes(status) || (status === 'restricted' && is_member === true);
  // Bot admin bo'lmasa, "a'zo emas" degan javobga ishonib bo'lmaydi: odamni to'xtatishdan oldin tekshiriladi
  if ((!member && (botAdminUntil.get(c.chat_id) ?? 0) <= now) || c.problem) {
    const admin = await askBotAdmin(c.chat_id);
    if (!admin) return broken(c, admin === null ? 'telegram' : 'admin', now);
    botAdminUntil.set(c.chat_id, now + BOT_ADMIN_MS);
    if (c.problem) healthy(c.chat_id);
  }
  remember(key, member, now);
  return member;
}

const isAdmin = (uid: string) => env.ADMIN_TELEGRAM_IDS.includes(uid) || ['admin', 'superadmin'].includes(String(getUser(uid)?.role));
const hadFile = (uid: string) => Boolean(getDatabase().prepare("SELECT 1 FROM events WHERE user_id = ? AND name = 'file_upload' LIMIT 1").get(uid));

/** Kim so'ralgani va kim qo'shilgani. Voqealar shu yerda yoziladi: bot ham, sayt ham bir xil sanaladi */
function note(uid: string, chats: Row[], answers: (boolean | null)[], action: GateAction, pressed: boolean): void {
  const now = Date.now();
  const db = getDatabase();
  let joined = 0;
  inTransaction(() => chats.forEach((c, i) => {
    if (answers[i] === true) joined += Number(db.prepare('UPDATE gate_asks SET joined_at = ?, left_at = NULL WHERE user_id = ? AND chat_id = ? AND joined_at IS NULL').run(now, uid, c.chat_id).changes);
    if (answers[i] === false) db.prepare(`
      INSERT INTO gate_asks (user_id, chat_id, asked_at) VALUES (?, ?, ?)
      ON CONFLICT(user_id, chat_id) DO UPDATE SET asked_at = excluded.asked_at, joined_at = NULL, left_at = NULL
    `).run(uid, c.chat_id, now);
  }));
  if (answers.includes(false)) { if (!pressed) track('gate_view', uid, { for: action }); } else if (joined) track('gate_pass', uid, { for: action });
}

/**
 * Odam to'xtashi kerakmi. null: yo'q, davom etaversin. Ro'yxat: qaysi kanallarga hali a'zo emas.
 * pressed: odam "A'zo bo'ldim" tugmasini bosdi.
 */
export async function gateFor(uid: string | undefined, action: GateAction, { pressed = false } = {}): Promise<GateChat[] | null> {
  try {
    // Mehmon va sinov hisobida Telegram raqami yo'q
    if (!uid || !/^\d{1,16}$/.test(uid) || !env.TELEGRAM_BOT_TOKEN || !isGateOn()) return null;
    const when = gateWhen();
    if (!GATE_STOPS[when].includes(action) || (when === 'second' && !hadFile(uid))) return null;
    const chats = activeChats();
    if (!chats.length || isAdmin(uid) || getEffectiveEntitlements(uid).plan !== 'free') return null;
    const answers = await Promise.all(chats.map((c) => isMember(c, uid, pressed)));
    note(uid, chats, answers, action, pressed);
    const left = chats.filter((_, i) => answers[i] === false).map(({ title, url, kind }) => ({ title, url, kind }));
    return left.length ? left : null;
  } catch (e) {
    reportError('Majburiy obunani tekshirish', e);
    return null;
  }
}

/** Yarim soatda bir: bir kun ichida a'zo bo'lmaganlar "ketdi" deb yoziladi, kerak bo'lmay qolgan fayllar unutiladi */
export function closeGateAsks(now = Date.now()): number {
  const db = getDatabase();
  db.prepare('DELETE FROM gate_waits WHERE updated_at < ?').run(now - WAIT_DAYS * DAY);
  const chats = isGateOn() ? activeChats().map((c) => c.chat_id) : [];
  if (!chats.length) return 0;
  const gone = db.prepare(`
    UPDATE gate_asks SET left_at = ? WHERE joined_at IS NULL AND left_at IS NULL AND asked_at < ? AND chat_id IN (${chats.map(() => '?').join()}) RETURNING user_id
  `).all(now, now - LEFT_MS, ...chats) as { user_id: string }[];
  const people = new Set(gone.map((g) => g.user_id));
  for (const uid of people) track('gate_leave', uid);
  return people.size;
}

// ====================== KUTIB TURGAN FAYLLAR (bot) ======================
/** id: Telegram'dagi fayl raqami, key: shu faylning o'zgarmas belgisi */
export interface HeldFile { id: string; key: string; name: string; mime?: string }
interface Held { files: HeldFile[]; message: number | null }

export function heldFiles(uid: string): Held {
  const row = getDatabase().prepare('SELECT files, message_id FROM gate_waits WHERE user_id = ?').get(uid) as { files: string; message_id: number } | undefined;
  return row ? { files: JSON.parse(row.files), message: row.message_id } : { files: [], message: null };
}
/** Ro'yxatga yangi fayl qo'shilgani. Bir xil fayl ikki marta turmaydi */
export const addHeld = (files: HeldFile[], file: HeldFile) => [...files.filter((f) => f.key !== file.key), file].slice(-WAIT_FILES);
export function holdFiles(uid: string, files: HeldFile[], messageId: number): void {
  getDatabase().prepare(`
    INSERT INTO gate_waits (user_id, files, message_id, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET files = excluded.files, message_id = excluded.message_id, updated_at = excluded.updated_at
  `).run(uid, JSON.stringify(files), messageId, Date.now());
}
export function takeHeld(uid: string): Held {
  const held = heldFiles(uid);
  if (held.message) getDatabase().prepare('DELETE FROM gate_waits WHERE user_id = ?').run(uid);
  return held;
}

// ====================== ADMIN PANEL ======================
export interface FoundChat extends GateChat { chatId: string }
type Found = { ok: true; chat: FoundChat } | { ok: false; message: string };

/** @nom, t.me/nom, -100... raqami yoki yopiq kanal postining havolasi (t.me/c/123/5) */
function chatIdOf(text: string): string | null {
  const raw = text.trim();
  const post = /(?:t|telegram)\.me\/c\/(\d{5,16})(?:\/|$)/i.exec(raw);
  if (post) return `-100${post[1]}`;
  if (/^-\d{5,20}$/.test(raw)) return raw;
  const name = tgName(raw).split(/[/?]/)[0];
  return /^[A-Za-z]\w{3,31}$/.test(name) ? `@${name}` : null;
}
const inviteOf = (text: string) => (/^(?:https?:\/\/)?(?:t|telegram)\.me\/(\+[\w-]{8,64}|joinchat\/[\w-]{8,64})\/?$/i.exec(text.trim())?.[1] ?? null);

/** Kanal bormi, bot u yerda adminmi va odam qaysi havoladan kiradi */
export async function findChat(text: string, link = ''): Promise<Found> {
  const no = (message: string): Found => ({ ok: false, message });
  if (!env.TELEGRAM_BOT_TOKEN) return no("Bot ulanmagan, kanalni tekshirib bo'lmaydi.");
  const id = chatIdOf(text);
  if (!id) return no("Kanalni @nom ko'rinishida yozing. Xususiy kanalning -100 bilan boshlanadigan raqami yoki undagi biror postning havolasi kerak.");
  const invite = inviteOf(link);
  if (link.trim() && !invite) return no("Taklif havolasi https://t.me/+ bilan boshlansin.");
  const how = `Kanal sozlamalarida «Administratorlar» bo'limini oching, @${env.TELEGRAM_BOT_USERNAME} ni admin qilib qo'shing va yana tekshiring.`;
  const r = await ask('getChat', { chat_id: id });
  if (r.ok === false) return no(silent(r.code) ? "Telegram javob bermadi. Birozdan keyin qayta tekshiring." : `Bot bunday kanal yoki guruhni ko'rmayapti. Nomi yoki raqami to'g'rimi? ${how}`);
  const { id: chatId, type, title, username, invite_link } = r.result ?? {};
  if (!['channel', 'supergroup', 'group'].includes(type)) return no("Bu kanal ham, guruh ham emas.");
  const admin = await askBotAdmin(String(chatId));
  if (admin === null) return no("Telegram javob bermadi. Birozdan keyin qayta tekshiring.");
  if (!admin) return no(`Bot bu yerda admin emas. ${how}`);
  const url = username ? `https://t.me/${username}` : invite ? `https://t.me/${invite}` : invite_link;
  if (!url) return no('Bu xususiy kanal: odamlar kiradigan taklif havolasini ham yozing.');
  return { ok: true, chat: { chatId: String(chatId), title: String(title || username || chatId).slice(0, 128), url, kind: type === 'channel' ? 'channel' : 'group' } };
}

/** Qo'shadi yoki borini yangilaydi. false: joy to'lgan */
export function saveChat({ chatId, title, url, kind }: FoundChat, endsOn: string | null): boolean {
  return inTransaction(() => {
    const all = rows();
    if (!all.some((c) => c.chat_id === chatId) && all.length >= GATE_MAX) return false;
    getDatabase().prepare(`
      INSERT INTO gate_channels (chat_id, kind, title, url, ends_on, created_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(chat_id) DO UPDATE SET kind = excluded.kind, title = excluded.title, url = excluded.url, ends_on = excluded.ends_on, problem = NULL
    `).run(chatId, kind, title, url, endsOn, Date.now());
    refreshChat(chatId);
    return true;
  });
}
/** Admin shu kanalni hozir tekshirdi: eski xulosalar unutiladi */
function refreshChat(chatId: string): void {
  healthy(chatId);
  botAdminUntil.set(chatId, Date.now() + BOT_ADMIN_MS);
}
export const savedChat = (chatId: string) => rows().find((c) => c.chat_id === chatId) ?? null;
export function patchChat(chatId: string, { enabled, endsOn }: { enabled?: boolean; endsOn?: string | null }): void {
  const db = getDatabase();
  if (enabled !== undefined) db.prepare('UPDATE gate_channels SET enabled = ? WHERE chat_id = ?').run(Number(enabled), chatId);
  if (endsOn !== undefined) db.prepare('UPDATE gate_channels SET ends_on = ? WHERE chat_id = ?').run(endsOn, chatId);
}
export const removeChat = (chatId: string) => Number(getDatabase().prepare('DELETE FROM gate_channels WHERE chat_id = ?').run(chatId).changes) > 0;

const REPORT_DAYS = 30;
/** Admin panel bo'limi */
export function gateForAdmin() {
  const db = getDatabase();
  const joined = new Map((db.prepare('SELECT chat_id, COUNT(*) AS n FROM gate_asks WHERE joined_at IS NOT NULL GROUP BY chat_id').all() as any[]).map((r) => [r.chat_id, Number(r.n)]));
  const since = `-${REPORT_DAYS} days`;
  const people = (name: string, more = '') => Number((db.prepare(`SELECT COUNT(DISTINCT user_id) AS n FROM events e WHERE name = ? AND created_at >= datetime('now', ?) ${more}`).get(name, since) as any).n);
  return {
    enabled: isGateOn(),
    when: gateWhen(),
    max: GATE_MAX,
    hasBot: Boolean(env.TELEGRAM_BOT_TOKEN),
    channels: rows().map((c) => ({
      id: c.chat_id, title: c.title, url: c.url, kind: c.kind, enabled: Boolean(c.enabled), endsOn: c.ends_on, over: isOver(c), problem: c.problem, joined: joined.get(c.chat_id) ?? 0,
    })),
    report: {
      days: REPORT_DAYS,
      viewed: people('gate_view'),
      passed: people('gate_pass'),
      // Ketib, keyin qaytib a'zo bo'lgan odam o'tganlar qatorida
      left: people('gate_leave', "AND NOT EXISTS (SELECT 1 FROM events p WHERE p.user_id = e.user_id AND p.name = 'gate_pass' AND p.id > e.id)"),
    },
  };
}
