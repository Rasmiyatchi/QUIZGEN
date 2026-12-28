/**
 * M27 — v6 F6: OTM va fan bo'yicha kutubxona, takror testlar, do'st taklif qilish.
 *
 * Server alohida jarayonda (haqiqiy HTTP), bot shu jarayonda soxta Telegram bilan: ikkalasi bitta bazani ko'radi.
 */
import './helpers/private-db.ts';
import { test, describe, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { adminLogin, api, demoLogin, startTestServer, type TestServer } from './helpers/server.ts';
import { banUser, createAttempt, createQuiz, forkQuiz, getDatabase, getQuiz, initDatabase, searchPublicQuizzes, setQuizVisibility, updateQuiz, upsertUser } from '../src/lib/db.ts';
import { createBot } from '../src/bot/index.ts';
import { activateSubscription, cancelSubscription, getEffectiveEntitlements, takeBackDays } from '../src/lib/entitlements.ts';
import { env } from '../src/lib/env.ts';
import { fileMark } from '../src/lib/file-mark.ts';
import { MIGRATIONS } from '../src/lib/migrations.ts';
import { getSection, listPlaces, listSections, subjectSlug } from '../src/lib/places.ts';
import { SUBJECTS, UNIVERSITIES } from '../src/lib/places-seed.ts';
import { REFERRAL } from '../src/lib/plan-defaults.ts';
import { joinByLink, qualifyFriend, refCode, referralOf, setCancelled } from '../src/lib/referrals.ts';
import { pageMeta, sitemapXml } from '../src/lib/seo.ts';
import { createAccessToken } from '../src/middleware/auth.ts';
import { finalizeAttempt } from '../src/routes/attempts.ts';
import { QuizCreationService } from '../src/services/quiz-creation.service.ts';
import { slugOf } from '../shared/slug.ts';
import { pathToStartParam, startParamToPath } from '../shared/start-param.ts';

const TOKEN = '123456789:AAEhBOweik6ad5a9ToKenForTestsOnly_abcdef';
const DAY = 86_400_000;
const botInfo: any = { id: 123456789, is_bot: true, first_name: 'QuizGen', username: 'qbot', can_join_groups: true, can_read_all_group_messages: false, supports_inline_queries: true, has_main_web_app: true };
const realFetch = globalThis.fetch;
const savedEnv = { TELEGRAM_BOT_USERNAME: env.TELEGRAM_BOT_USERNAME, APP_URL: env.APP_URL };

let srv: TestServer;
let anon: ReturnType<typeof api>, ADMIN: ReturnType<typeof api>;
let sent: { chat: string; text: string; keyboard: any[][] }[] = [];
// Boshqa test fayllari ishlatmaydigan oraliq: CI'da hammasi bitta bazada yuradi
let USER = 870000;
let n = 0;

const sql = (q: string, ...a: any[]) => getDatabase().prepare(q).all(...a) as any[];
const run = (q: string, ...a: any[]) => getDatabase().prepare(q).run(...a);
const newUser = (first_name = 'Talaba') => { const id = String(++USER); upsertUser({ id, first_name, role: 'student' }); return id; };
const as = (uid: string, role: any = 'student') => api(srv.url, createAccessToken({ uid, role, plan: 'free' }));
/** Har chaqirilganda boshqa savollar; `file` berilsa, o'sha faylniki */
const questions = (file: string | number = `f${++n}`, count = 4) => Array.from({ length: count }, (_, i) => ({ question: `${file}: savol ${i + 1}?`, options: ['bir', 'ikki', 'uch', "to'rt"], correctAnswer: i % 4 }));
const publish = (userId: string, o: any = {}) => {
  const r = QuizCreationService.publish({ userId, title: 'Test', questions: questions(o.file, o.count), sourceType: 'hemis', visibility: 'public', ...o });
  assert.ok(r.success, r.message);
  return r.quiz!;
};
const solve = (uid: string, quizId: string, answered = 99, token = '') => {
  const total = getQuiz(quizId)!.questions!.length;
  const attempt = createAttempt({ user_id: uid, quiz_id: quizId, mode: 'exam', scope: 'quiz', total } as any);
  return finalizeAttempt(token, attempt, Array.from({ length: total }, (_, i) => (i < answered ? 0 : null)), 60, 'completed', false)!;
};
const until = async (ok: () => unknown, what: string) => { for (const end = Date.now() + 3000; !ok();) { assert.ok(Date.now() < end, `kutib bo'lmadi: ${what}`); await new Promise((r) => setTimeout(r, 10)); } };
const quiet = () => new Promise((r) => setTimeout(r, 60));

before(async () => {
  srv = await startTestServer({ TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_BOT_USERNAME: 'qbot', JWT_SECRET: env.JWT_SECRET }); // .env yo'q joyda har jarayon o'zicha kalit yaratadi
  initDatabase();
  anon = api(srv.url);
  ADMIN = api(srv.url, (await adminLogin(srv.url)).token);
  Object.assign(env as any, { TELEGRAM_BOT_USERNAME: 'qbot', APP_URL: 'https://app.test' });
  globalThis.fetch = (async (url: any, init: any) => {
    if (!String(url).includes('api.telegram.org')) return realFetch(url, init);
    const body = JSON.parse(init?.body || '{}');
    if (/sendMessage|editMessageText/.test(String(url))) sent.push({ chat: String(body.chat_id), text: body.text, keyboard: body.reply_markup?.inline_keyboard || [] });
    return Response.json({ ok: true, result: { message_id: ++n, date: 0, chat: { id: Number(body.chat_id) } } });
  }) as any;
});
beforeEach(() => { sent = []; });
after(async () => {
  globalThis.fetch = realFetch;
  Object.assign(env as any, savedEnv);
  // Umumiy bazada ishlaganda keyingi test fayllari bo'sh kutubxonani kutadi
  run("UPDATE quizzes SET visibility = 'private', is_public = 0 WHERE CAST(user_id AS INTEGER) BETWEEN 970000 AND 979999");
  await srv?.stop();
});

describe('Manzildagi nom', () => {
  test('kirillcha, boshqa tutuq belgisi va ortiqcha belgilar bitta manzilga tushadi', () => {
    assert.equal(slugOf('Фалсафа'), 'falsafa');
    for (const s of ["O'zbek tili", 'O‘zbek tili', 'Oʻzbek  tili!', 'Ўзбек тили']) assert.equal(slugOf(s), 'ozbek-tili', s);
    assert.equal(slugOf('123 / ???'), '123');
    assert.equal(slugOf('🙂 …'), '');
    assert.ok(slugOf('a'.repeat(300)).length <= 80);
  });
  test("ro'yxatda takror yo'q va hamma nom manzilga yaroqli", () => {
    const unique = (list: string[]) => assert.equal(new Set(list).size, list.length);
    unique(UNIVERSITIES.map(([slug]) => slug));
    unique(UNIVERSITIES.map(([, name]) => name));
    unique(UNIVERSITIES.flatMap(([, , short]) => short ?? []));
    unique(SUBJECTS.map(slugOf));
    for (const [slug] of UNIVERSITIES) assert.equal(slugOf(slug), slug);
  });
});

describe('Fayl izi', () => {
  const q = (question: string, options: string[], correctAnswer: number, unclear?: boolean) => ({ question, options, correctAnswer, unclear });
  const base = [q("O'zbekiston poytaxti?", ['Toshkent', 'Buxoro'], 0), q('2+2?', ['3', '4'], 1)];
  test('savol va variant tartibi, bosh harf, tutuq belgisi ta\'sir qilmaydi', () => {
    assert.equal(fileMark(base), fileMark([q('2+2?', ['4', '3'], 0), q('oʻzbekiston  POYTAXTI?', ['Buxoro', 'Toshkent'], 1)]));
  });
  test("javobi, savoli yoki soni boshqa bo'lsa, iz ham boshqa", () => {
    for (const other of [[base[0], q('2+2?', ['3', '4'], 0)], [base[0]], [base[0], q('2+3?', ['3', '4'], 1)], [base[0], { ...base[1], unclear: true }]]) assert.notEqual(fileMark(other), fileMark(base));
  });
  test("asosan rasmdan iborat testda iz bo'lmaydi", () => {
    assert.equal(fileMark([q('[rasm]', ['[rasm]', '[rasm]'], 0), q('[rasm]', ['[formula]', '[rasm]'], 0), base[0]]), null);
    assert.equal(fileMark([]), null);
  });
});

describe('Takror testlar', () => {
  const shown = (q: string) => searchPublicQuizzes({ q, limit: 50 }).map((x) => x.id);

  test("bitta fayldan ochilganlari bitta bo'lib chiqadi, eng ko'p yechilgani oldinda", async () => {
    const [a, b, c] = [newUser(), newUser(), newUser()];
    const first = publish(a, { title: 'Takror fayl A', file: 'takror' });
    const second = publish(b, { title: 'Takror fayl B', file: 'takror' });
    const other = publish(c, { title: 'Takror fayl boshqa' });
    assert.deepEqual(shown('takror fayl').sort(), [first.id, other.id].sort(), 'hali yechilmagan: birinchi yuklangani');
    solve(newUser(), second.id);
    assert.deepEqual(shown('takror fayl').sort(), [second.id, other.id].sort());
    // Son va sahifalar ham shunga mos
    const r = await anon('GET', '/api/library/public?q=takror%20fayl');
    assert.equal(r.json.total, 2);
    assert.equal(r.json.quizzes.length, 2);
    for (const quiz of r.json.quizzes) for (const hidden of ['file_mark', 'university', 'subject_slug', 'user_id']) assert.ok(!(hidden in quiz), hidden);
    // Qidirilgan so'z faqat bittasining nomida bo'lsa, o'sha chiqadi
    assert.deepEqual(shown('takror fayl a'), [first.id]);
    // Yopilgani kutubxonadagini to'sib qo'ymaydi
    setQuizVisibility(second.id, 'unlisted');
    assert.deepEqual(shown('takror fayl').sort(), [first.id, other.id].sort());
    assert.ok(sitemapXml('https://x.uz').includes(first.slug!));
  });

  test("qo'lda yozilgan testlar bir xil bo'lsa ham alohida turadi", () => {
    for (let i = 0; i < 2; i++) publish(newUser(), { title: `Qolda yozilgan ${i}`, file: 'qolda', sourceType: 'manual' });
    assert.equal(shown('qolda yozilgan').length, 2);
  });

  test("nusxa asli bilan bitta bo'lib turadi, qo'lda yozilganidan olingani ham", () => {
    for (const sourceType of ['hemis', 'manual']) {
      const original = publish(newUser(), { title: `Nusxa ${sourceType}`, sourceType });
      const copy = forkQuiz(newUser(), original.id)!;
      setQuizVisibility(copy.id, 'public');
      assert.deepEqual(shown(`nusxa ${sourceType}`), [original.id]);
      solve(newUser(), copy.id);
      assert.deepEqual(shown(`nusxa ${sourceType}`), [copy.id]);
      solve(newUser(), original.id);
      solve(newUser(), original.id);
      assert.deepEqual(shown(`nusxa ${sourceType}`), [original.id]);
    }
  });

  test("bir savoli tuzatilgan test o'sha faylniki bo'lib qoladi, yarmidan ko'pi almashgani yo'q", () => {
    const quiz = publish(newUser(), { title: 'Tahrir', count: 6 });
    const mark = () => sql('SELECT file_mark FROM quizzes WHERE id = ?', quiz.id)[0].file_mark;
    const was = mark();
    assert.ok(was);
    const list = getQuiz(quiz.id)!.questions!;
    list[0] = { ...list[0], question: 'Tuzatildi?' };
    updateQuiz(quiz.id, {}, list);
    assert.equal(mark(), was);
    updateQuiz(quiz.id, {}, getQuiz(quiz.id)!.questions!.map((x, i) => (i < 4 ? { ...x, question: `Boshqa ${i}` } : x)));
    assert.equal(mark(), null);
  });

  test("katta fayl bo'linganda qismlari bir-birining takrori emas", () => {
    const uid = newUser();
    const max = getEffectiveEntitlements(uid).entitlements.max_questions;
    const r = QuizCreationService.publish({ userId: uid, title: 'Katta fayl qismi', questions: questions('katta', max + 50), sourceType: 'hemis', visibility: 'public' });
    assert.equal(r.parts!.length, 2);
    assert.equal(shown('katta fayl qismi').length, 2);
  });
});

describe('OTM va fan', () => {
  const place = { otm: 'samdu', fan: 'Geologiya asoslari' };
  const slug = 'geologiya-asoslari';

  test("belgilanmasa, API avvalgidek; belgilansa, egasi va sahifa ko'radi", async () => {
    const uid = newUser();
    const me = as(uid);
    const plain = (await me('POST', '/api/quizzes', { title: 'Belgisiz', questions: questions() })).json.quiz;
    assert.ok(!('place' in (await me('GET', `/api/quizzes/${plain.id}`)).json.quiz));
    const made = await me('POST', '/api/quizzes', { title: 'Belgili', questions: questions(), visibility: 'public', otm: 'samdu', fan: 'геология  асослари' });
    assert.equal(made.status, 200);
    const seen = (await anon('GET', `/api/quizzes/slug/${made.json.quiz.slug}`)).json.quiz;
    assert.deepEqual(seen.place, { otm: { slug: 'samdu', name: 'Samarqand davlat universiteti', short: 'SamDU' }, fan: 'Геология асослари' });
    for (const hidden of ['university', 'subject_slug', 'file_mark']) assert.ok(!(hidden in seen), hidden);
    // Boshqacha yozilgan nom ham o'sha fan
    assert.equal(subjectSlug('Geologiya asoslari'), slug);
    run('UPDATE subjects SET name = ? WHERE slug = ?', 'Geologiya asoslari', slug);
    setQuizVisibility(made.json.quiz.id, 'private');
  });

  test("ro'yxatda yo'q OTM va harfsiz fan olinmaydi, bo'sh qiymat belgini olib tashlaydi, begona o'zgartira olmaydi", async () => {
    const uid = newUser();
    const quiz = publish(uid, { visibility: 'unlisted' });
    const url = `/api/quizzes/${quiz.id}/settings`;
    assert.equal((await as(uid)('PATCH', url, { otm: 'yoq-otm' })).status, 400);
    assert.equal((await as(uid)('PATCH', url, { fan: '!!!' })).status, 400);
    assert.equal((await as(uid)('PATCH', url, { fan: 'x'.repeat(61) })).status, 400);
    assert.equal((await as(newUser())('PATCH', url, place)).status, 403);
    assert.equal((await as(uid)('PATCH', url, place)).status, 200);
    const at = () => sql('SELECT university, subject_slug FROM quizzes WHERE id = ?', quiz.id).map((r) => [r.university, r.subject_slug])[0];
    assert.deepEqual(at(), ['samdu', slug]);
    await as(uid)('PATCH', url, { title: 'Nomi almashdi' });
    assert.deepEqual(at(), ['samdu', slug], 'berilmagan maydon joyida qoladi');
    await as(uid)('PATCH', url, { otm: null, fan: '' });
    assert.deepEqual(at(), [null, null]);
  });

  test("bo'lim uchta turli test bilan ochiladi, takrori sanalmaydi, kamaysa yopiladi", async () => {
    const path = `/library/samdu/${slug}`;
    const get = (q = '') => anon('GET', `/api/library/public?otm=samdu&fan=${slug}${q}`);
    const a = publish(newUser(), { ...place, title: 'Bolim bir', file: 'bolim' });
    publish(newUser(), { ...place, title: 'Bolim ikki' });
    publish(newUser(), { ...place, title: 'Bolim bir takrori', file: 'bolim' });
    // Boshqa bo'limdagi takror bu yerdagini yashirmaydi
    solve(newUser(), publish(newUser(), { otm: 'buxdu', fan: place.fan, title: 'Boshqa OTM', file: 'bolim' }).id);
    assert.equal(getSection('samdu', slug), null);
    assert.deepEqual([(await get()).status, (await get()).json.code], [404, 'SECTION_NOT_FOUND']);
    assert.equal(pageMeta(path).canonical, null, "bo'sh sahifa qidiruvga chiqmaydi");
    assert.ok(!sitemapXml().includes(path));

    const third = publish(newUser(), { ...place, title: 'Bolim uch' });
    const r = await get();
    assert.deepEqual([r.status, r.json.total, r.json.section.otm.short, r.json.section.fan.name, r.json.section.tests], [200, 3, 'SamDU', 'Geologiya asoslari', 3]);
    assert.ok(r.json.quizzes.some((x: any) => x.id === a.id && x.otm_name === 'SamDU' && x.fan_name === 'Geologiya asoslari'));
    assert.deepEqual((await get('&q=ikki')).json.quizzes.map((x: any) => x.title), ['Bolim ikki']);
    const meta = pageMeta(`${path}/`);
    assert.equal(meta.title, 'Geologiya asoslari testlari: SamDU | QUIZGEN');
    assert.equal(meta.canonical, path);
    assert.match(meta.description, /Samarqand davlat universiteti.*3 ta test/);
    assert.ok(sitemapXml('https://x.uz').includes(`<loc>https://x.uz${path}</loc>`));
    assert.ok((await anon('GET', '/api/library/sections')).json.sections.some((s: any) => s.otm.slug === 'samdu' && s.fan.slug === slug && s.tests === 3));
    assert.equal((await anon('GET', `/api/quizzes/slug/${a.slug}`)).json.quiz.place.path, path);

    setQuizVisibility(third.id, 'unlisted');
    assert.equal((await get()).status, 404);
    setQuizVisibility(third.id, 'public');
  });

  test('qidiruv OTM va fan nomini ham topadi, qisqa va eski nomi bilan ham', async () => {
    publish(newUser(), { otm: 'tdtu-tibbiyot', fan: 'Gistologiya', title: 'Yakuniy nazorat 7' });
    for (const q of ['gistologiya', 'TTA', 'toshkent davlat tibbiyot']) {
      const { quizzes } = (await anon('GET', `/api/library/public?q=${encodeURIComponent(q)}`)).json;
      assert.ok(quizzes.some((x: any) => x.title === 'Yakuniy nazorat 7'), q);
    }
  });

  test("ro'yxatlar: oxirgi OTM eslab qolinadi, odam yozgan fan bir necha odamda uchragach taklif qilinadi", async () => {
    const uid = newUser();
    assert.equal((await as(uid)('GET', '/api/library/places')).json.last, null);
    publish(uid, { otm: 'adu', fan: 'Kam uchraydigan fan' });
    const mine = (await as(uid)('GET', '/api/library/places')).json;
    assert.equal(mine.last, 'adu');
    assert.ok(mine.universities.length >= UNIVERSITIES.length && mine.subjects.includes('Falsafa'));
    assert.ok(!mine.subjects.includes('Kam uchraydigan fan'));
    assert.equal((await anon('GET', '/api/library/places')).json.last, null);
    for (let i = 0; i < 2; i++) publish(newUser(), { fan: 'kam uchraydigan fan' });
    assert.ok(listPlaces().subjects.includes('Kam uchraydigan fan'));
  });

  test("admin OTM qo'shadi, nomini tuzatadi, bo'limni yashiradi; oddiy odam yo'q", async () => {
    for (const [method, path, body] of [['GET', '/places'], ['POST', '/universities', { name: 'Yangi OTM' }], ['PATCH', '/subjects/falsafa', { name: 'X' }], ['GET', '/referrals'], ['POST', '/referrals/1/cancel', { cancelled: true }]] as const) {
      assert.equal((await as(newUser())(method, `/api/admin${path}`, body)).status, 403, path);
    }
    const add = await ADMIN('POST', '/api/admin/universities', { name: 'Sinov universiteti', short: 'SinU', aliases: null });
    assert.deepEqual([add.status, add.json.slug], [200, 'sinu']);
    assert.equal((await ADMIN('POST', '/api/admin/universities', { name: 'Boshqa', short: 'SinU' })).status, 409);
    assert.equal((await ADMIN('PATCH', '/api/admin/universities/yoq', { name: 'Yoq' })).status, 404);
    for (let i = 0; i < 3; i++) publish(newUser(), { otm: 'sinu', fan: 'Haqoratli nom' });
    assert.ok(getSection('sinu', 'haqoratli-nom'));
    assert.equal((await ADMIN('PATCH', '/api/admin/subjects/haqoratli-nom', { name: 'Tuzatilgan nom' })).status, 200);
    assert.equal(getSection('sinu', 'haqoratli-nom')!.fan.name, 'Tuzatilgan nom');
    assert.ok((await ADMIN('GET', '/api/admin/places')).json.subjects.some((s: any) => s.slug === 'haqoratli-nom' && s.tests === 3));
    await ADMIN('PATCH', '/api/admin/subjects/haqoratli-nom', { isActive: false });
    assert.equal(getSection('sinu', 'haqoratli-nom'), null);
    await ADMIN('PATCH', '/api/admin/universities/sinu', { isActive: false });
    assert.ok(!listPlaces().universities.some((u) => u.slug === 'sinu'));
    assert.equal((await as(newUser())('POST', '/api/quizzes', { title: 'x', questions: questions(), otm: 'sinu' })).status, 400);
    assert.ok(sql("SELECT action FROM audit_log WHERE action IN ('university_added', 'place_updated')").length >= 4);
  });
});

describe("Do'st taklif qilish", () => {
  const { friends, days, max } = REFERRAL;
  let easy: string;
  before(() => { easy = publish(newUser(), { title: 'Taklif testi', count: 12, visibility: 'unlisted' }).id; });
  const join = (referrer: string, name?: string) => { const id = newUser(name); assert.ok(joinByLink(id, `ref_${refCode(referrer)}`)); return id; };
  /** Taklif bilan kelib, birinchi testini yechgan do'st */
  const friend = (referrer: string) => { const id = join(referrer); solve(id, easy); return id; };
  const subs = (uid: string) => sql('SELECT plan_id, status, source, ROUND((expires_at - starts_at) / 86400000.0, 2) AS days FROM subscriptions WHERE user_id = ? ORDER BY starts_at, rowid', uid).map((s) => ({ ...s }));
  const left = (uid: string) => { const e = getEffectiveEntitlements(uid); return e.is_active ? Math.round((e.expires_at - Date.now()) / DAY) : 0; };

  test("kod tasodifiy va o'zgarmaydi, havola ilovada ham, botda ham taniladi", async () => {
    const uid = newUser();
    const r = await as(uid)('GET', '/api/me/referral');
    const code = refCode(uid);
    assert.match(code, /^[a-z0-9]{8}$/);
    assert.ok(!code.includes(uid));
    assert.equal(r.json.link, `https://t.me/qbot?startapp=ref_${code}`);
    assert.deepEqual([r.json.friends, r.json.days, r.json.max, r.json.counted, r.json.waiting, r.json.rewards], [friends, days, max, 0, 0, 0]);
    assert.equal((await anon('GET', '/api/me/referral')).status, 401);
    assert.equal(startParamToPath(`ref_${code}`), `/ref/${code}`);
    assert.equal(pathToStartParam(`/ref/${code}`), `ref_${code}`);
  });

  test("Mini App: faqat yangi hisob bog'lanadi, kod Telegram imzosi ichidan olinadi", async () => {
    const referrer = newUser();
    const login = (id: number, start_param?: string, forged?: string) => {
      const fields: Record<string, string> = { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id, first_name: 'Yangi' }), ...(start_param && { start_param }) };
      const check = Object.entries(fields).map(([k, v]) => `${k}=${v}`).sort().join('\n');
      const hash = crypto.createHmac('sha256', crypto.createHmac('sha256', 'WebAppData').update(TOKEN).digest()).update(check).digest('hex');
      return anon('POST', '/api/auth/tma', { initData: new URLSearchParams({ ...fields, ...(forged && { start_param: forged }), hash }).toString() });
    };
    const from = (id: number) => sql('SELECT referrer_id FROM referrals WHERE friend_id = ?', String(id))[0]?.referrer_id;
    const link = `ref_${refCode(referrer)}`;
    const fresh = ++USER;
    assert.equal((await login(fresh, link)).status, 200);
    assert.equal(from(fresh), referrer);
    const old = ++USER;
    await login(old);
    await login(old, link);
    assert.equal(from(old), undefined, 'ilgari kirgan odam yangi emas');
    const cheat = ++USER;
    assert.equal((await login(cheat, 'quiz_abc', link)).status, 401);
    assert.equal(from(cheat), undefined);
    const lost = ++USER;
    assert.equal((await login(lost, 'ref_yoqkod99')).status, 200, "noma'lum kod kirishga xalal bermaydi");
    assert.equal(from(lost), undefined);
  });

  test("bot: /start ref_<kod> yangi odamni bog'laydi, eskisini va o'zini yo'q", async () => {
    const bot = createBot({ token: TOKEN, appUrl: 'https://app.test', botInfo });
    bot.api.config.use(async (_prev, method, payload: any) => {
      if (/^(sendMessage|editMessageText)$/.test(method)) sent.push({ chat: String(payload.chat_id), text: payload.text, keyboard: payload.reply_markup?.inline_keyboard || [] });
      return { ok: true, result: { message_id: ++n } } as any;
    });
    const start = (id: number, code: string) => bot.handleUpdate({ update_id: ++n, message: { message_id: ++n, date: 0, chat: { id, type: 'private', first_name: 'Ali' }, from: { id, is_bot: false, first_name: 'Ali' }, text: `/start ref_${code}`, entities: [{ type: 'bot_command', offset: 0, length: 6 }] } } as any);
    const referrer = newUser();
    const fresh = ++USER;
    await start(fresh, refCode(referrer));
    await until(() => sent.some((m) => m.chat === String(fresh) && /Salom, Ali/.test(m.text)), 'salomlashish');
    assert.equal(sql('SELECT referrer_id FROM referrals WHERE friend_id = ?', String(fresh))[0]?.referrer_id, referrer);
    await start(Number(referrer), refCode(referrer));
    await start(Number(newUser()), refCode(referrer));
    assert.equal(referralOf(referrer).waiting, 1);
    // "Do'st taklif qilish" ekrani
    await bot.handleUpdate({ update_id: ++n, callback_query: { id: String(++n), chat_instance: '1', from: { id: Number(referrer), is_bot: false, first_name: 'A' }, message: { message_id: 5, date: 0, chat: { id: Number(referrer), type: 'private', first_name: 'A' }, text: 'x' }, data: 'b:invite' } } as any);
    await until(() => sent.some((m) => m.text.includes(refCode(referrer))), 'taklif ekrani');
    const screen = sent.find((m) => m.text.includes(refCode(referrer)))!;
    assert.match(screen.text, new RegExp(`${friends} ta do'stingiz`));
    assert.match(screen.text, /hali yechmagan: 1/);
    assert.match(screen.keyboard[0][0].url, /^https:\/\/t\.me\/share\/url\?url=/);
  });

  test("o'zini, demo hisobni va bloklangan odamning havolasini hisoblamaydi", () => {
    const uid = newUser();
    assert.equal(joinByLink(uid, `ref_${refCode(uid)}`), false);
    assert.equal(joinByLink('demo_1', `ref_${refCode(uid)}`), false);
    for (const bad of [null, '', 'ref_', 'ref_YOQ', `ref_${refCode(uid)}'--`, 'q_abc']) assert.equal(joinByLink(newUser(), bad), false);
    const twice = newUser();
    assert.equal(joinByLink(twice, `ref_${refCode(uid)}`), true);
    assert.equal(joinByLink(twice, `ref_${refCode(newUser())}`), false, 'birinchi taklif qilgan odam qoladi');
    banUser(uid, 'sinov', 'test');
    assert.equal(joinByLink(newUser(), `ref_${refCode(uid)}`), false);
  });

  test("uchta do'st test yechgach Start beriladi, deyarli bo'sh urinish va ikkinchi test hisoblanmaydi", async () => {
    const referrer = newUser();
    const people = [join(referrer), join(referrer), join(referrer)];
    solve(people[0], easy, 3, TOKEN);
    assert.deepEqual([referralOf(referrer).counted, referralOf(referrer).waiting], [0, 3]);
    solve(people[0], easy, 12, TOKEN);
    solve(people[0], easy, 12, TOKEN);
    assert.equal(referralOf(referrer).counted, 1);
    await until(() => sent.length === 1, 'birinchi xabar');
    assert.match(sent[0].text, /Yana 2 ta do'st/);
    assert.deepEqual(subs(referrer), []);
    solve(people[1], easy, 12, TOKEN);
    solve(people[2], easy, 12, TOKEN);
    assert.deepEqual(subs(referrer), [{ plan_id: 'start', status: 'active', source: 'referral', days }]);
    assert.equal(getEffectiveEntitlements(referrer).plan, 'start');
    await until(() => sent.length === 3, 'mukofot xabari');
    assert.ok(sent.every((m) => m.chat === referrer));
    assert.match(sent[2].text, new RegExp(`${days} kunlik`));
    // Xato chiqsa ham natija saqlanadi, takror chaqiruv ikkinchi mukofot bermaydi
    assert.equal(qualifyFriend(people[2], { id: 'x', answered: 12, total: 12 }), null);
    assert.equal(referralOf(referrer).rewards, 1);
  });

  test("bir odamga ko'pi bilan belgilangan marta, undan keyin xabar ham bormaydi", async () => {
    const referrer = newUser();
    for (let i = 0; i < friends * max; i++) friend(referrer);
    assert.equal(referralOf(referrer).rewards, max);
    assert.equal(left(referrer), days * max);
    for (let i = 0; i < friends; i++) solve(join(referrer), easy, 12, TOKEN);
    await quiet();
    assert.deepEqual([sent.length, referralOf(referrer).rewards, left(referrer)], [0, max, days * max]);
    assert.equal(referralOf(referrer).counted, friends * (max + 1));
  });

  test("pullik tarif ustiga: past tarif navbatga turadi, to'langan kunlar joyida", () => {
    const referrer = newUser();
    activateSubscription(referrer, 'pro', { customDays: 30 });
    for (let i = 0; i < friends; i++) friend(referrer);
    assert.deepEqual(subs(referrer).map((s) => [s.plan_id, s.status, s.days]), [['pro', 'active', 30], ['start', 'scheduled', days]]);
  });

  test("admin bekor qilsa, faqat ortiqcha mukofotning ishlatilmagan kunlari olinadi; qaytarsa, faqat o'sha kunlar qaytadi", async () => {
    const referrer = newUser();
    activateSubscription(referrer, 'start', { customDays: 10 });
    const people = Array.from({ length: friends + 1 }, () => friend(referrer));
    assert.equal(left(referrer), 10 + days);
    const cancel = (body: object) => ADMIN('POST', `/api/admin/referrals/${referrer}/cancel`, body);
    // Bittasi ortiqcha edi: mukofot joyida
    assert.deepEqual((await cancel({ cancelled: true, friendId: people[0] })).json.takenBack, []);
    assert.equal(left(referrer), 10 + days);
    const second = (await cancel({ cancelled: true, friendId: people[1] })).json;
    assert.deepEqual(second.takenBack, [{ days, of: days }]);
    assert.equal(left(referrer), 10, "to'langan kunlarga tegilmadi");
    assert.equal((await cancel({ cancelled: true, friendId: people[1] })).status, 404);
    assert.equal((await cancel({ cancelled: false, friendId: people[1] })).json.given, 1);
    assert.equal(left(referrer), 10 + days);
    assert.equal(referralOf(referrer).rewards, 1);
    const all = (await cancel({ cancelled: true })).json;
    assert.deepEqual([all.changed, all.takenBack.length], [friends, 1]);
    assert.deepEqual([referralOf(referrer).counted, referralOf(referrer).rewards, left(referrer)], [0, 0, 10]);
    // Chiqarilgan do'st keyin yana test yechsa ham qaytmaydi
    solve(people[1], easy);
    assert.equal(referralOf(referrer).counted, 0);
    assert.ok(sql("SELECT 1 FROM audit_log WHERE action = 'referral_cancelled' AND target_id = ?", referrer).length >= 3);
  });

  test("ishlatib bo'lingan mukofot bekor qilinib qaytarilsa, kunlar ikki marta berilmaydi", () => {
    const referrer = newUser();
    for (let i = 0; i < friends; i++) friend(referrer);
    run('UPDATE subscriptions SET starts_at = starts_at - ?, expires_at = expires_at - ? WHERE user_id = ?', 8 * DAY, 8 * DAY, referrer);
    assert.deepEqual(setCancelled(referrer, true, 'test').settled.takenBack, [{ days: 0, of: days }]);
    assert.equal(setCancelled(referrer, false, 'test').settled.given, 0);
    assert.deepEqual([referralOf(referrer).rewards, left(referrer)], [1, 0]);
  });

  test("mukofotdan keyin sotib olingan kunlar bekor qilinganda to'liq qoladi, qaytarib yana bekor qilinsa ham", () => {
    const referrer = newUser();
    for (let i = 0; i < friends; i++) friend(referrer);
    const pass = (d: number) => run('UPDATE subscriptions SET starts_at = starts_at - ?, expires_at = expires_at - ? WHERE user_id = ?', d * DAY, d * DAY, referrer);
    pass(3);
    activateSubscription(referrer, 'start', { customDays: 30 });
    assert.equal(left(referrer), days - 3 + 30);
    // Uch kuni ishlatib bo'lingan: qolgani olinadi, to'langan 30 kun joyida
    assert.deepEqual(setCancelled(referrer, true, 'test').settled.takenBack, [{ days: days - 3, of: days }]);
    assert.equal(left(referrer), 30);
    assert.equal(setCancelled(referrer, false, 'test').settled.given, 1);
    assert.equal(left(referrer), 30 + days - 3);
    assert.deepEqual(setCancelled(referrer, true, 'test').settled.takenBack, [{ days: days - 3, of: days - 3 }]);
    assert.equal(left(referrer), 30);
    // Mukofot kunlari o'tib ketgandan keyin faqat to'langani qoladi: undan hech narsa olinmaydi
    const second = newUser();
    for (let i = 0; i < friends; i++) friend(second);
    activateSubscription(second, 'start', { customDays: 30 });
    run('UPDATE subscriptions SET starts_at = starts_at - ?, expires_at = expires_at - ? WHERE user_id = ?', (days + 1) * DAY, (days + 1) * DAY, second);
    assert.deepEqual(setCancelled(second, true, 'test').settled.takenBack, [{ days: 0, of: days }]);
    assert.equal(left(second), 29);
  });

  test('kunlarni qaytarib olish: navbatdagi obuna suriladi, tugagan yoki yopilganidan hech narsa olinmaydi', () => {
    const uid = newUser();
    const start = activateSubscription(uid, 'pro', { customDays: 10 }).subscription!;
    activateSubscription(uid, 'start', { customDays: 7 });
    assert.equal(takeBackDays(start.id, 4, 'sinov'), 4);
    const rows = sql('SELECT starts_at, expires_at FROM subscriptions WHERE user_id = ? ORDER BY starts_at', uid);
    assert.equal(rows[0].expires_at, rows[1].starts_at, "orada bo'sh kun qolmaydi");
    assert.equal(takeBackDays(start.id, 30, 'sinov'), 6);
    assert.equal(sql('SELECT status FROM subscriptions WHERE id = ?', start.id)[0].status, 'cancelled');
    assert.equal(getEffectiveEntitlements(uid).plan, 'start');
    cancelSubscription(uid);
    assert.equal(takeBackDays(start.id, 3, 'sinov'), 0);
  });

  test("admin ro'yxati: kim nechta do'st olib kelgani, do'stning birinchi testi bilan", async () => {
    const referrer = String(++USER);
    upsertUser({ id: referrer, first_name: 'Taklifchi <b>', username: 'taklifchi_27', role: 'student' });
    const done = friend(referrer);
    const waiting = join(referrer, 'Kutayotgan');
    const list = (await ADMIN('GET', '/api/admin/referrals?q=@taklifchi_27')).json;
    assert.equal(list.total, 1);
    assert.deepEqual([list.referrers[0].id, list.referrers[0].joined, list.referrers[0].counted, list.referrers[0].rewards], [referrer, 2, 1, 0]);
    assert.ok(list.totals.joined >= 2 && list.rules.friends === friends);
    const { friends: people } = (await ADMIN('GET', `/api/admin/referrals/${referrer}`)).json;
    assert.deepEqual(people.map((p: any) => [p.id, Boolean(p.qualified_at), p.total]), [[done, true, 12], [waiting, false, null]].sort((a, b) => (a[0]! < b[0]! ? 1 : -1)));
    assert.equal((await ADMIN('GET', '/api/admin/referrals/0')).status, 404);
  });

  test('demo hisob test yechsa, hech narsa buzilmaydi', async () => {
    const demo = await demoLogin(srv.url);
    assert.equal((await api(srv.url, demo.token)('GET', '/api/me/referral')).status, 200);
  });
});

describe('Migratsiya 021', () => {
  test("ilgari yuklangan testlarga iz yoziladi, qo'lda yozilganiga yo'q, ma'lumot o'zgarmaydi; ikkinchi marta ham xavfsiz", () => {
    const db = new DatabaseSync(':memory:');
    for (const m of MIGRATIONS.filter((x) => x.version <= 20)) m.up(db);
    db.exec("INSERT INTO users (id, first_name) VALUES ('1', 'A')");
    const addQuiz = (id: string, source: string, status = 'published') => db.prepare("INSERT INTO quizzes (id, user_id, title, subject, source_type, total_questions, status) VALUES (?, '1', 'T', 'Umumiy', ?, 2, ?)").run(id, source, status);
    const addQuestion = (quiz: string, i: number, text: string, reason: string | null = null) => db.prepare('INSERT INTO questions (id, quiz_id, question_text, options, correct_answer, order_num, review_reason) VALUES (?, ?, ?, ?, 0, ?, ?)').run(`${quiz}-${i}`, quiz, text, '["a","b"]', i, reason);
    for (const [id, source] of [['h1', 'hemis'], ['h2', 'hemis'], ['g', 'gemini'], ['m', 'manual'], ['empty', 'hemis'], ['h3', 'hemis']]) addQuiz(id, source);
    addQuiz('gone', 'hemis', 'deleted');
    for (const id of ['h1', 'g', 'm', 'gone']) { addQuestion(id, 0, 'Bir'); addQuestion(id, 1, 'Ikki'); }
    addQuestion('h2', 0, 'Ikki'); addQuestion('h2', 1, 'Bir');
    // Egasi javobini o'zi belgilagan savol: fayldagi holati bo'yicha
    addQuestion('h3', 0, 'Bir'); addQuestion('h3', 1, 'Ikki', 'none');
    const up = MIGRATIONS.find((m) => m.version === 21)!.up;
    up(db);
    const marks = () => Object.fromEntries((db.prepare('SELECT id, file_mark FROM quizzes').all() as any[]).map((r) => [r.id, r.file_mark]));
    const first = marks();
    assert.ok(first.h1);
    assert.equal(first.h1, first.h2);
    assert.equal(first.h1, first.g);
    assert.notEqual(first.h3, first.h1);
    assert.deepEqual([first.m, first.empty, first.gone], [null, null, null]);
    assert.equal(first.h1, fileMark([{ question: 'Bir', options: ['a', 'b'], correctAnswer: 0 }, { question: 'Ikki', options: ['a', 'b'], correctAnswer: 0 }]));
    db.exec("UPDATE universities SET name = 'Tuzatilgan' WHERE slug = 'tatu'");
    up(db);
    assert.deepEqual(marks(), first);
    assert.equal((db.prepare("SELECT name FROM universities WHERE slug = 'tatu'").get() as any).name, 'Tuzatilgan');
    assert.equal((db.prepare('SELECT COUNT(*) AS c FROM universities').get() as any).c, UNIVERSITIES.length);
    db.close();
  });

  test("eski versiya yozgan qator (yangi ustunlarsiz) kutubxonada ko'rinadi", () => {
    const uid = newUser();
    run("INSERT INTO quizzes (id, user_id, title, subject, source_type, total_questions, is_public, visibility, status, slug) VALUES ('m27-old', ?, 'Eski versiya testi', 'Umumiy', 'hemis', 5, 1, 'public', 'published', 'm27-old')", uid);
    assert.deepEqual(searchPublicQuizzes({ q: 'eski versiya testi' }).map((q) => q.id), ['m27-old']);
    assert.ok(Array.isArray(listSections()));
  });
});
