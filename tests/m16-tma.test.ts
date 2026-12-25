/**
 * M16 — v5 F6: Mini App. Havolalar (startapp), mavzu, Telegram tugmalari va hook'larning tozalanishi, ulashish.
 * Ekranlar brauzerda ?tma=mock bilan tekshiriladi: e2e/mini-app.spec.ts.
 */
import './helpers/private-db.ts';
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import express from 'express';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { pathToStartParam, startParamToPath } from '../shared/start-param.ts';
import { applyTelegramTheme, isTma, openUrl, startTma, supports, takeStartPath } from '../src/tma/sdk.ts';
import { ButtonStack, Layer, type BottomParams } from '../src/tma/buttons.ts';
import * as hooks from '../src/tma/hooks.ts';
import { sectionsOf } from '../src/tma/sections.ts';
import { createAttempt, createQuiz, deleteQuiz, getDashboard, getDatabase, getQuiz, initDatabase, setQuizVisibility, upsertUser } from '../src/lib/db.ts';
import { buildOrder } from '../src/lib/question-order.ts';
import { createAttemptsRouter, finalizeAttempt } from '../src/routes/attempts.ts';
import { createShareRouter } from '../src/routes/share.ts';
import { createAccessToken } from '../src/middleware/auth.ts';

const g = globalThis as any;
const tick = () => new Promise((r) => setTimeout(r, 0));

/** Telegram tugmasi: ulangan ishlovchilar va ko'rinishini eslab qoladi */
function fakeButton() {
  const b = {
    handlers: new Set<() => void>(), visible: false, isProgressVisible: false, params: {} as any,
    onClick: (f: () => void) => b.handlers.add(f), offClick: (f: () => void) => b.handlers.delete(f),
    show: () => { b.visible = true; }, hide: () => { b.visible = false; },
    setParams: (p: any) => { Object.assign(b.params, p); if (p.is_visible !== undefined) b.visible = p.is_visible; },
    showProgress: () => { b.isProgressVisible = true; }, hideProgress: () => { b.isProgressVisible = false; },
    press: () => [...b.handlers].forEach((f) => f()),
  };
  return b;
}

/** Telegram oynasi va React uchun yetarli bo'lgan eng kichik DOM */
function fakeTelegram(version = '9.1', extra: Record<string, unknown> = {}) {
  const calls: string[] = [];
  const events = new Map<string, Set<() => void>>();
  const log = (name: string) => (...a: unknown[]) => { calls.push([name, ...a].join(' ')); };
  const tg = {
    initData: 'user=1&hash=h', initDataUnsafe: { hash: 'h' } as any, colorScheme: 'light', themeParams: { bg_color: '#ffffff' }, viewportHeight: 800,
    BackButton: fakeButton(), MainButton: fakeButton(), SecondaryButton: fakeButton(),
    isVersionAtLeast: (v: string) => { const [a, b] = [version, v].map((x) => x.split('.').map(Number)); return a[0] !== b[0] ? a[0] > b[0] : a[1] >= b[1]; },
    onEvent: (e: string, f: () => void) => { events.set(e, (events.get(e) ?? new Set()).add(f)); },
    offEvent: (e: string, f: () => void) => { events.get(e)?.delete(f); },
    ...Object.fromEntries(['ready', 'expand', 'setHeaderColor', 'setBackgroundColor', 'setBottomBarColor', 'enableClosingConfirmation', 'disableClosingConfirmation', 'enableVerticalSwipes', 'disableVerticalSwipes', 'openLink', 'openTelegramLink'].map((n) => [n, log(n)])),
    ...extra,
  };
  const listeners = new Map<string, Set<unknown>>();
  const node = (props: object = {}) => ({
    nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', textContent: '',
    addEventListener() {}, removeEventListener() {}, ...props,
  });
  const document: any = {
    nodeType: 9, visibilityState: 'visible', activeElement: null, documentElement: { style: { setProperty() {} }, dataset: {} },
    addEventListener: (e: string, f: unknown) => { listeners.set(e, (listeners.get(e) ?? new Set()).add(f)); },
    removeEventListener: (e: string, f: unknown) => { listeners.get(e)?.delete(f); },
  };
  const store = new Map<string, string>();
  g.document = document;
  g.sessionStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) };
  g.window = { Telegram: { WebApp: tg }, document, innerWidth: 390, HTMLIFrameElement: class {}, addEventListener() {}, removeEventListener() {}, location: { pathname: '/' }, history: { replaceState: (_: unknown, __: string, url: string) => { g.window.location.pathname = url; } } };
  g.getComputedStyle = () => ({ getPropertyValue: (name: string) => name });
  const live = (event: string) => (events.get(event)?.size ?? 0) + (listeners.get(event)?.size ?? 0);
  return { tg, calls, live, emit: (e: string) => [...(events.get(e) ?? [])].forEach((f) => f()), container: node({ ownerDocument: document }) as any };
}
const forget = () => { for (const k of ['window', 'document', 'sessionStorage', 'getComputedStyle']) delete g[k]; };

describe('F6 — startapp havolalari', () => {
  const pages: [string, string | null][] = [
    ['q_kimyo-7x', '/q/kimyo-7x'], ['quiz_abc123', '/quiz/abc123'], ['review_abc-123', '/create?review=abc-123'], ['pay_pro', '/pricing?plan=pro'], ['kimyo-7x', '/q/kimyo-7x'],
    // Guruh xonasi F8 da ochiladi, hozircha bosh sahifa
    ['room_abc123', null],
    ['', null], ['q_', null], ['ab', null], ['pay_', null], ['quiz_', null], ['review_a', null], ['../admin', null], ['quiz_a/../b', null], ['javascript:alert(1)', null], ['a'.repeat(101), null],
  ];
  test('qabul: har turdagi havola o\'z sahifasini, noto\'g\'risi bosh sahifani ochadi', () => {
    for (const [param, page] of pages) assert.equal(startParamToPath(param), page, param);
    assert.equal(startParamToPath(undefined), null);
  });
  test('sahifa → startapp → sahifa: slug boshqa turga o\'xshab qolsa ham adashmaydi', () => {
    for (const p of ['/q/kimyo-7x', '/q/quiz_1', '/q/pay_day', '/q/room_12', '/quiz/abc123', '/create?review=abc-123', '/pricing?plan=master']) {
      assert.equal(startParamToPath(pathToStartParam(p)), p, p);
    }
    for (const p of ['/pricing', '/admin', '/pricing?plan=', '/pricing?plan=pro&x=1']) assert.equal(pathToStartParam(p), null, p);
  });
  test('havola har ochilishda bir marta ishlaydi, boshqa sahifadan qaytarib yubormaydi', () => {
    const { tg } = fakeTelegram();
    tg.initDataUnsafe = { hash: 'h1', start_param: 'quiz_abc123' };
    startTma();
    assert.equal(g.window.location.pathname, '/quiz/abc123');
    assert.equal(takeStartPath(), null, 'sahifa yangilandi');
    tg.initDataUnsafe = { hash: 'h2', start_param: 'quiz_abc123' };
    g.window.location.pathname = '/library';
    startTma();
    assert.equal(g.window.location.pathname, '/library', 'web_app havolasi o\'z sahifasida qoladi');
    assert.equal(takeStartPath(), '/quiz/abc123', 'ilova qayta ochildi');
    forget();
  });
});

describe('F6 — mavzu va Telegram panellari', () => {
  after(forget);
  test('sarlavha, fon va pastki panel bir xil rangda; mavzu almashsa hammasi yangilanadi; tozalash', () => {
    const { tg, calls, emit, live } = fakeTelegram();
    let repainted = 0;
    const off = applyTelegramTheme(() => repainted++);
    const { dataset } = g.document.documentElement;
    assert.deepEqual([dataset.tma, dataset.theme], ['', 'light']);
    assert.deepEqual(calls, ['setHeaderColor', 'setBackgroundColor', 'setBottomBarColor'].map((n) => `${n} secondary_bg_color`));
    tg.colorScheme = 'dark';
    emit('themeChanged');
    assert.deepEqual([dataset.theme, repainted, calls.length], ['dark', 1, 6]);
    off();
    assert.equal(live('themeChanged'), 0);
  });
  test('eski Telegram (7.0): pastki panel rangi chaqirilmaydi', () => {
    const { calls } = fakeTelegram('7.0');
    applyTelegramTheme();
    assert.deepEqual(calls, ['setHeaderColor secondary_bg_color', 'setBackgroundColor secondary_bg_color']);
    assert.deepEqual([supports('6.9'), supports('7.0'), supports('7.10')], [true, true, false]);
  });
  test('initData bo\'lmasa, bu Mini App emas', () => {
    fakeTelegram('9.1', { initData: '' });
    assert.equal(isTma(), false);
    assert.equal(supports('6.1'), false);
  });
  test('to\'lov sahifasi tashqi brauzerda, t.me havolasi Telegram ichida ochiladi', () => {
    const { calls } = fakeTelegram();
    for (const url of ['https://my.click.uz/services/pay', 'https://t.me/share/url?url=x', 'https://t.me.evil.uz/x']) openUrl(url);
    assert.deepEqual(calls, ['openLink https://my.click.uz/services/pay', 'openTelegramLink https://t.me/share/url?url=x', 'openLink https://t.me.evil.uz/x']);
  });
});

describe('F6 — Telegram tugmalari navbati', () => {
  const make = (find = () => button) => new ButtonStack<any, BottomParams>(find, (b, p) => b.setParams({ text: p.text, is_visible: true }));
  let button: ReturnType<typeof fakeButton>;
  beforeEach(() => { button = fakeButton(); });
  const entry = (text: string, layer: Layer, log: string[] = [], visible?: boolean) => ({ layer, params: { text, visible, onClick: () => log.push(text) } });

  test('oyna sahifaning ustida turadi, yopilsa sahifaniki qaytadi, hammasi yopilsa tugma uziladi', async () => {
    const stack = make(), log: string[] = [];
    const page = entry('sahifa', Layer.Page, log), dialog = entry('', Layer.Dialog, log, false);
    stack.add(dialog); stack.add(page);
    await tick();
    assert.deepEqual([button.visible, button.handlers.size], [false, 0]);
    stack.remove(dialog);
    await tick();
    button.press();
    assert.deepEqual([button.visible, button.handlers.size, button.params.text, log], [true, 1, 'sahifa', ['sahifa']]);
    stack.remove(page);
    await tick();
    assert.deepEqual([button.visible, button.handlers.size], [false, 0]);
  });
  test('sahifa almashganda tugma miltillamaydi va ishlovchilar to\'planib qolmaydi', async () => {
    const stack = make(), log: string[] = [];
    let hidden = 0;
    const hide = button.hide;
    button.hide = () => { hidden++; hide(); };
    let last = entry('0', Layer.Page, log);
    stack.add(last);
    for (let i = 1; i <= 20; i++) { const next = entry(String(i), Layer.Page, log); stack.remove(last); stack.add(next); last = next; await tick(); }
    button.press();
    assert.deepEqual([hidden, button.handlers.size, log], [0, 1, ['20']]);
  });
  test('tugma yo\'q bo\'lsa (eski Telegram), sahifa buni biladi', async () => {
    const stack = make(() => undefined as any);
    stack.add(entry('x', Layer.Page));
    await tick();
    assert.equal(stack.available, false);
  });
});

describe('F6 — hook\'lar unmount\'da tozalanadi', () => {
  before(() => { g.IS_REACT_ACT_ENVIRONMENT = true; });
  after(() => { delete g.IS_REACT_ACT_ENVIRONMENT; forget(); });
  let root: Root;
  const render = (container: any, use: () => void) => act(async () => { root ??= createRoot(container); root.render(createElement(() => { use(); return null; })); });
  const unmount = () => act(async () => { root.unmount(); root = undefined!; });

  test('qabul: useBackButton, useMainButton, useSecondaryButton: offClick va hide', async () => {
    const { tg, container } = fakeTelegram();
    const buttons = [tg.BackButton, tg.MainButton, tg.SecondaryButton];
    const pressed: string[] = [];
    await render(container, () => {
      hooks.useBackButton(() => pressed.push('orqaga'));
      hooks.useMainButton({ text: 'Keyingi savol', onClick: () => pressed.push('keyingi') });
      hooks.useSecondaryButton({ text: 'Belgilash', onClick: () => pressed.push('belgi') });
    });
    assert.deepEqual(buttons.map((b) => [b.visible, b.handlers.size]), [[true, 1], [true, 1], [true, 1]]);
    buttons.forEach((b) => b.press());
    assert.deepEqual(pressed, ['orqaga', 'keyingi', 'belgi']);
    assert.deepEqual([tg.MainButton.params.color, tg.SecondaryButton.params.position], ['--qg-pen', 'left']);
    await unmount();
    assert.deepEqual(buttons.map((b) => [b.visible, b.handlers.size]), [[false, 0], [false, 0], [false, 0]]);
  });
  test('tugma doim eng yangi onClick\'ni chaqiradi; o\'chiq va kutayotgan holat Telegram\'ga yetadi', async () => {
    const { tg, container } = fakeTelegram();
    const seen: number[] = [];
    // Bitta komponent ikki marta chiziladi
    let n = 1, state: Partial<BottomParams> = {};
    const Screen = () => { const now = n; hooks.useMainButton({ text: 'A', onClick: () => seen.push(now), ...state }); return null; };
    const draw = () => act(async () => { root ??= createRoot(container); root.render(createElement(Screen, { key: 'a', n } as any)); });
    await draw();
    n = 2; state = { disabled: true };
    await draw();
    tg.MainButton.press();
    assert.deepEqual([seen, tg.MainButton.handlers.size, tg.MainButton.params.is_active, tg.MainButton.params.color], [[2], 1, false, '--qg-line']);
    state = { loading: true };
    await draw();
    assert.deepEqual([tg.MainButton.isProgressVisible, tg.MainButton.params.is_active], [true, false]);
    state = {};
    await draw();
    assert.deepEqual([tg.MainButton.isProgressVisible, tg.MainButton.params.is_active], [false, true]);
    await unmount();
  });
  test('qabul: useClosingConfirmation, useNoVerticalSwipes, useViewport, useReturn', async () => {
    const { calls, live, container } = fakeTelegram();
    await render(container, () => { hooks.useClosingConfirmation(); hooks.useNoVerticalSwipes(); hooks.useViewport(); hooks.useReturn(() => {}); });
    assert.deepEqual(calls, ['enableClosingConfirmation', 'disableVerticalSwipes']);
    assert.deepEqual(['viewportChanged', 'activated', 'visibilitychange'].map(live), [1, 1, 1]);
    await unmount();
    assert.deepEqual(calls.slice(2), ['disableClosingConfirmation', 'enableVerticalSwipes']);
    assert.deepEqual(['viewportChanged', 'activated', 'visibilitychange'].map(live), [0, 0, 0]);
  });
  test('eski Telegram (7.0): yo\'q imkoniyatlar chaqirilmaydi, sahifa ikkinchi tugmani o\'zi chizadi', async () => {
    const { tg, calls, container } = fakeTelegram('7.0');
    let native: boolean[] = [];
    await render(container, () => {
      hooks.useNoVerticalSwipes();
      native = [hooks.useMainButton({ text: 'A', onClick() {} }), hooks.useSecondaryButton({ text: 'B', onClick() {} })];
    });
    assert.deepEqual([native, calls, tg.SecondaryButton.handlers.size], [[true, false], [], 0]);
    await unmount();
  });
});

describe('F6 — natija bo\'limlari', () => {
  const rows = (n: number, right: (p: number) => boolean) => Array.from({ length: n }, (_, i) => ({ position: i + 1, right: right(i + 1) }));
  test('412 savol: 1–100, 101–200, 201–300, 301–412; aralashtirilgan tartib ta\'sir qilmaydi', () => {
    const s = sectionsOf(rows(412, (p) => p <= 200).reverse());
    assert.deepEqual(s.map((x) => [x.from, x.to, x.percent, x.weak]), [[1, 100, 100, false], [101, 200, 100, false], [201, 300, 0, true], [301, 412, 0, true]]);
  });
  test('20 tadan kam savolda bo\'lim yo\'q; har qanday sonda ko\'pi bilan 5 ta va hamma savol kiradi', () => {
    assert.deepEqual(sectionsOf(rows(19, () => true)), []);
    for (let n = 20; n <= 3100; n += 7) {
      const s = sectionsOf(rows(n, () => true));
      assert.ok(s.length >= 2 && s.length <= 5, `${n}: ${s.length}`);
      assert.equal(s.reduce((sum, x) => sum + x.to - x.from + 1, 0), n);
    }
  });
});

describe('F6 — server', () => {
  const uid = '700100200', other = '700100201';
  const token = (id: string) => createAccessToken({ uid: id, role: 'student', plan: 'free' });
  let server: http.Server, url = '';
  const sent: any[] = [];
  let telegram: () => Response = () => Response.json({ ok: true, result: { id: 'tayyor-1', expiration_date: 1 } });
  const realFetch = globalThis.fetch;
  const qs = (n: number) => Array.from({ length: n }, (_, i) => ({ question: `Savol ${i + 1}?`, options: ['a', 'b', 'c', 'd'], correctAnswer: i % 4 }));
  const quizOf = (user_id: string, title: string, visibility = 'public', n = 4) => createQuiz({ user_id, title, visibility } as any, qs(n));
  const call = async (as: string, method: string, p: string, body?: object) => {
    const r = await realFetch(url + p, { method, headers: { Authorization: `Bearer ${token(as)}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: r.status, json: await r.json() as any };
  };
  function finished(user: string, quiz: any, right: boolean[]) {
    const q = getQuiz(quiz.id)!;
    const a = createAttempt({ user_id: user, quiz_id: quiz.id, mode: 'exam', total: q.questions!.length, question_order: buildOrder(q.questions!) });
    finalizeAttempt('', a, right.map((ok, i) => (q.questions![i].correctAnswer + (ok ? 0 : 1)) % 4), 10, 'completed', false);
    return a.id;
  }

  before(async () => {
    initDatabase();
    for (const id of [uid, other]) upsertUser({ id, first_name: 'Talaba', role: 'student' });
    const app = express().use(express.json());
    app.use('/api/attempts', createAttemptsRouter({ botToken: '' }));
    app.use('/api/share', createShareRouter({ botToken: '1:soxta', appUrl: 'https://quizgen.test' }));
    app.use('/api/share-off', createShareRouter({ botToken: '', appUrl: 'https://quizgen.test' }));
    server = app.listen(0);
    await new Promise((r) => server.once('listening', r));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    globalThis.fetch = (async (u: any, init: any) => { sent.push({ url: String(u), body: JSON.parse(init.body) }); return telegram(); }) as any;
  });
  after(() => { globalThis.fetch = realFetch; server.close(); });

  test('kabinet: vaqti kelgan kartochkalar soni va eng ko\'pi qaysi testda; yopilgan va o\'chirilgan test kirmaydi', () => {
    const [a, b, foreign, gone] = [quizOf(uid, 'A'), quizOf(uid, 'B'), quizOf(other, 'Yopiladi'), quizOf(uid, "O'chadi")];
    const add = getDatabase().prepare('INSERT INTO flashcard_progress (user_id, quiz_id, question_id, box, due_at, updated_at) VALUES (?, ?, ?, 1, ?, 0)');
    const put = (quiz: any, n: number, due = Date.now() - 1000) => getQuiz(quiz.id)!.questions!.slice(0, n).forEach((q) => add.run(uid, quiz.id, q.id!, due));
    assert.deepEqual(getDashboard(uid).cards, { due: 0, quizId: null });
    put(a, 1); put(b, 3); put(foreign, 4); put(gone, 4);
    setQuizVisibility(foreign.id, 'private');
    deleteQuiz(gone.id, uid);
    getDatabase().prepare('UPDATE flashcard_progress SET due_at = ? WHERE question_id = ?').run(Date.now() + 60_000, getQuiz(b.id)!.questions![0].id!);
    assert.deepEqual(getDashboard(uid).cards, { due: 3, quizId: b.id });
    assert.deepEqual(getDashboard(other).cards, { due: 0, quizId: null });
  });

  test("o'rganish rejimi: avval adashgan savollar o'rni keladi, to'g'ri javob kelmaydi; imtihonda belgi yo'q", async () => {
    const quiz = quizOf(uid, 'Belgi');
    finished(uid, quiz, [true, false, true, false]);
    const study = await call(uid, 'POST', '/api/attempts', { quizId: quiz.id, mode: 'study', order: 'original' });
    assert.equal(study.status, 200, JSON.stringify(study.json));
    assert.deepEqual(study.json.mistaken, [1, 3]);
    assert.ok(!JSON.stringify(study.json).includes('correctAnswer'));
    const id = study.json.attempt.id;
    assert.equal((await call(uid, 'POST', `/api/attempts/${id}/answer`, { questionIndex: 1, chosenOption: 1 })).status, 200);
    for (const p of [`/api/attempts/active/${quiz.id}`, `/api/attempts/${id}`]) assert.deepEqual((await call(uid, 'GET', p)).json.mistaken, [3], p);
    const exam = await call(uid, 'POST', '/api/attempts', { quizId: quiz.id, mode: 'exam' });
    assert.equal(exam.json.mistaken, undefined);
  });

  test('natija: savolning fayldagi o\'rni va chipta raqami; birovning testida raqam yo\'q', async () => {
    const mine = quizOf(uid, 'Natija'), theirs = quizOf(other, 'Birovniki');
    const own = (await call(uid, 'GET', `/api/attempts/${finished(uid, mine, [true, true, false, false])}`)).json;
    assert.deepEqual(own.quiz.questions.map((q: any) => q.position), [1, 2, 3, 4]);
    assert.equal(own.quiz.ticket, mine.ticket_no);
    assert.equal((await call(uid, 'GET', `/api/attempts/${finished(uid, theirs, [true, true, true, true])}`)).json.quiz.ticket, null);
  });

  test('ulashish: xabar shu odam nomidan, sarlavha escapeHtml dan o\'tgan, tugma Mini App\'dagi testni ochadi', async () => {
    const quiz = quizOf(uid, '<b>Kimyo</b> & "x"');
    sent.length = 0;
    const r = await call(uid, 'POST', '/api/share', { kind: 'quiz', id: quiz.id });
    assert.deepEqual([r.status, r.json.id], [200, 'tayyor-1']);
    const { url: to, body } = sent[0];
    assert.match(to, /savePreparedInlineMessage$/);
    assert.equal(body.user_id, Number(uid));
    assert.ok(body.result.input_message_content.message_text.startsWith('<b>&lt;b&gt;Kimyo&lt;/b&gt; &amp; '));
    assert.match(body.result.reply_markup.inline_keyboard[0][0].url, new RegExp(quiz.slug!));
    assert.doesNotMatch(JSON.stringify(body), /\p{Extended_Pictographic}/u);

    const attempt = finished(uid, quiz, [true, true, true, false]);
    assert.equal((await call(uid, 'POST', '/api/share', { kind: 'attempt', id: attempt })).status, 200);
    assert.match(sent[1].body.result.input_message_content.message_text, /4 tadan 3 ta to'g'ri, 75 foiz\.$/);
  });

  test('ulashish: begona natija, yopiq test, tugamagan urinish, bot yo\'q, Telegram rad etdi', async () => {
    sent.length = 0;
    const closed = quizOf(uid, 'Yopiq', 'private'), open = quizOf(uid, 'Ochiq');
    const status = async (as: string, body: object, p = '/api/share') => (await call(as, 'POST', p, body)).status;
    const attempt = finished(uid, closed, [true, true, true, true]);
    assert.equal(await status(other, { kind: 'attempt', id: attempt }), 403);
    assert.equal(await status(other, { kind: 'quiz', id: closed.id }), 403);
    assert.equal(await status(uid, { kind: 'quiz', id: closed.id }), 403);
    assert.equal(await status(uid, { kind: 'quiz', id: 'yoq' }), 404);
    assert.equal(await status(uid, { kind: 'boshqa', id: 'x' }), 400);
    const running = (await call(uid, 'POST', '/api/attempts', { quizId: open.id, mode: 'exam' })).json.attempt.id;
    assert.equal(await status(uid, { kind: 'attempt', id: running }), 409);
    assert.equal(await status(uid, { kind: 'quiz', id: open.id }, '/api/share-off'), 503);
    assert.equal(sent.length, 0);
    // O'z natijasini ulashsa bo'ladi, lekin yopiq testga havola berilmaydi
    assert.equal(await status(uid, { kind: 'attempt', id: attempt }), 200);
    assert.ok(!JSON.stringify(sent[0].body).includes(closed.slug!));
    telegram = () => Response.json({ ok: false, description: 'Bad Request' });
    assert.equal(await status(uid, { kind: 'quiz', id: open.id }), 502);
  });
});

describe('F6 — kod qoidalari', () => {
  const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  const src = walk('src').filter((f) => /\.tsx?$/.test(f)).map((f) => [f.replace(/\\/g, '/'), fs.readFileSync(f, 'utf8')] as const);
  test('window.Telegram.WebApp faqat src/tma/sdk.ts da (va dev mock\'ida)', () => {
    assert.deepEqual(src.filter(([, code]) => /Telegram\??\.WebApp\b|WebApp\s*:\s*tg/.test(code.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, ''))).map(([f]) => f).sort(), ['src/dev/tma-mock.ts', 'src/tma/sdk.ts']);
    assert.ok(!fs.existsSync('src/lib/telegram-tma.ts'));
  });
  test('disableVerticalSwipes faqat test va kartochka ekranida', () => {
    assert.deepEqual(src.filter(([f, code]) => /useNoVerticalSwipes\(\)/.test(code) && !f.startsWith('src/tma/hooks')).map(([f]) => f).sort(), ['src/pages/Flashcards.tsx', 'src/tma/QuizView.tsx']);
  });
  const built = fs.existsSync('dist/assets');
  test('qabul: ?tma=mock production bundle\'ga kirmagan', { skip: !built && 'dist yo\'q' }, () => {
    assert.deepEqual(walk('dist/assets').filter((f) => f.endsWith('.js') && /tmaMock|tmaVersion/.test(fs.readFileSync(f, 'utf8'))), []);
  });
});
