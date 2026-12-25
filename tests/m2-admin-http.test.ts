/**
 * M2 — Admin panel (HTTP): dashboard, foydalanuvchi, obuna berish (5 soniyada ochilishi), shaxsiy AI limiti,
 * AI o'chirgich, tariflar CRUD, promo CRUD/redeem, ommaviy obuna (CSV), audit jurnali.
 */
import './helpers/private-db.ts';
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, demoLogin, adminLogin, api, TEST_ADMIN_ID, type TestServer } from './helpers/server.ts';

let srv: TestServer;
let ADMIN: ReturnType<typeof api>;
let user: { uid: string; token: string };
let U: ReturnType<typeof api>;
let anon: ReturnType<typeof api>;

async function auditActions(): Promise<string[]> {
  const r = await ADMIN('GET', '/api/admin/audit?limit=200');
  return r.json.logs.map((l: any) => l.action);
}

describe('M2 — Admin panel (HTTP)', () => {
  before(async () => {
    srv = await startTestServer();
    const admin = await adminLogin(srv.url);
    ADMIN = api(srv.url, admin.token);
    user = await demoLogin(srv.url);
    U = api(srv.url, user.token);
    anon = api(srv.url);
  });
  after(async () => {
    await srv?.stop();
  });

  test('admin ADMIN_TELEGRAM_IDS orqali aniqlanadi; oddiy foydalanuvchi va mehmon kira olmaydi', async () => {
    const me = await ADMIN('GET', '/api/auth/me');
    assert.equal(me.json.user.role, 'admin');
    assert.equal(me.json.user.uid, TEST_ADMIN_ID);
    for (const [m, p] of [
      ['GET', '/api/admin/plans'],
      ['PUT', '/api/admin/plans/pro'],
      ['POST', `/api/admin/users/${user.uid}/ai-limit`],
      ['POST', '/api/admin/settings/ai'],
      ['POST', '/api/admin/subscriptions/bulk'],
      ['PUT', '/api/admin/promo-codes/x'],
    ] as const) {
      assert.equal((await U(m, p, {})).status, 403, `foydalanuvchi ${m} ${p}`);
      assert.equal((await anon(m, p, {})).status, 401, `mehmon ${m} ${p}`);
    }
  });

  test("dashboard: yangi foydalanuvchi, faol obuna, daromad, AI sarfi", async () => {
    const r = await ADMIN('GET', '/api/admin/stats');
    assert.equal(r.status, 200);
    const s = r.json.stats ?? r.json;
    for (const k of ['totalUsers', 'newUsersToday', 'newUsers7d', 'revenue30d', 'totalRevenue', 'aiUsageToday', 'aiUsage7d', 'activeSubscriptions', 'pendingOrders']) {
      assert.ok(k in s, `stats.${k} yo'q`);
    }
    assert.ok(s.totalUsers >= 2);
    assert.ok(s.newUsersToday >= 2);
  });

  test("admin obuna bergach foydalanuvchida DARHOL ochiladi (5 soniya ichida) + audit yoziladi", async () => {
    assert.equal((await U('GET', '/api/me/entitlements')).json.entitlements.entitlements.editor, false);
    const t0 = Date.now();
    const g = await ADMIN('POST', `/api/admin/users/${user.uid}/subscription`, { plan: 'pro', durationDays: 10, reason: 'Konkurs g\'olibi' });
    assert.equal(g.status, 200, JSON.stringify(g.json));
    const e = await U('GET', '/api/me/entitlements');
    assert.equal(e.json.entitlements.plan, 'pro');
    assert.equal(e.json.entitlements.entitlements.editor, true);
    assert.ok(Date.now() - t0 < 5000);
    assert.ok((await auditActions()).includes('grant_subscription'));

    const cancel = await ADMIN('POST', `/api/admin/users/${user.uid}/cancel-subscription`, { reason: 'test' });
    assert.equal(cancel.status, 200);
    assert.equal((await U('GET', '/api/me/entitlements')).json.entitlements.plan, 'free');
  });

  test("shaxsiy AI limitini qo'lda o'zgartirish: 0 bo'lsa AI 402, olib tashlansa tarif limitiga qaytadi", async () => {
    const set0 = await ADMIN('POST', `/api/admin/users/${user.uid}/ai-limit`, { limit: 0, reason: 'suiiste\'mol' });
    assert.equal(set0.status, 200);
    assert.equal(set0.json.entitlements.entitlements.ai_daily_limit, 0);
    const blocked = await U('POST', '/api/quizzes/from-ai', { prompt: 'Mavzu' });
    assert.equal(blocked.status, 402);

    const set5 = await ADMIN('POST', `/api/admin/users/${user.uid}/ai-limit`, { limit: 5 });
    assert.equal(set5.json.entitlements.entitlements.ai_daily_limit, 5);
    const reset = await ADMIN('POST', `/api/admin/users/${user.uid}/ai-limit`, { limit: null, resetToday: true });
    assert.equal(reset.json.entitlements.entitlements.ai_daily_limit, 3);
    assert.equal((await ADMIN('POST', `/api/admin/users/${user.uid}/ai-limit`, { limit: -1 })).status, 400);
    assert.ok((await auditActions()).includes('set_ai_limit'));
  });

  test("AI o'chirgich: o'chirilsa AI 503 AI_DISABLED; HEMIS/qo'lda yaratish ishlayveradi", async () => {
    assert.equal((await ADMIN('POST', '/api/admin/settings/ai', { enabled: false })).status, 200);
    assert.equal((await ADMIN('GET', '/api/admin/settings/ai')).json.enabled, false);
    const r = await U('POST', '/api/quizzes/from-ai', { prompt: 'Mavzu' });
    assert.equal(r.status, 503);
    assert.equal(r.json.code, 'AI_DISABLED');
    // kvota sarflanmagan
    assert.equal((await U('GET', '/api/me/entitlements')).json.entitlements.ai_today, 0);
    const manual = await U('POST', '/api/quizzes/manual', { title: 'Qo\'lda', questions: [{ question: 'a?', options: ['1', '2'], correctAnswer: 0 }] });
    assert.equal(manual.status, 200);
    await ADMIN('POST', '/api/admin/settings/ai', { enabled: true });
    const actions = await auditActions();
    assert.ok(actions.includes('ai_disable') && actions.includes('ai_enable'));
  });

  test("tariflar CRUD: narx o'zgarsa yangi buyurtmalar yangi narxda; noto'g'ri qiymat 400; reset", async () => {
    const list = await ADMIN('GET', '/api/admin/plans');
    assert.deepEqual(list.json.plans.map((p: any) => p.id), ['free', 'start', 'pro', 'master']);

    const upd = await ADMIN('PUT', '/api/admin/plans/start', { priceSom: 9999, durationDays: 10, entitlements: { ai_daily_limit: 12 } });
    assert.equal(upd.status, 200, JSON.stringify(upd.json));
    const pub = await anon('GET', '/api/pricing/plans');
    assert.equal(pub.json.plans.start.price, 9999);
    assert.equal(pub.json.plans.start.durationDays, 10);
    const order = await U('POST', '/api/subscriptions/order', { plan: 'start' });
    assert.equal(order.json.order.amount, 9999);

    assert.equal((await ADMIN('PUT', '/api/admin/plans/start', { priceSom: -5 })).status, 400);
    assert.equal((await ADMIN('PUT', '/api/admin/plans/start', { entitlements: { hacker: true } })).status, 400);
    assert.equal((await ADMIN('PUT', '/api/admin/plans/free', { priceSom: 5000 })).status, 400);
    assert.equal((await ADMIN('PUT', '/api/admin/plans/enterprise', { name: 'XX' })).status, 404);

    const reset = await ADMIN('POST', '/api/admin/plans/start/reset');
    assert.equal(reset.json.plan.priceSom, 7999);
    assert.equal((await anon('GET', '/api/pricing/plans')).json.plans.start.price, 7999);
    assert.ok((await auditActions()).includes('plan_update'));
  });

  test("promo CRUD + redeem (free_days) + chegirma (percent) + qayta ishlatish taqiqlanadi", async () => {
    const bad = await ADMIN('POST', '/api/admin/promo-codes', { code: 'x', type: 'percent', value: 10 });
    assert.equal(bad.status, 400);
    assert.equal((await ADMIN('POST', '/api/admin/promo-codes', { code: 'PROC150', type: 'percent', value: 150 })).status, 400);

    const free = await ADMIN('POST', '/api/admin/promo-codes', { code: 'FREE7', type: 'free_days', value: 7, planId: 'pro', maxUses: 1, expiresDays: 30 });
    assert.equal(free.status, 200, JSON.stringify(free.json));
    const freeId = free.json.promo.id;

    const r1 = await U('POST', '/api/promos/redeem', { code: 'free7' });
    assert.equal(r1.status, 200, JSON.stringify(r1.json));
    assert.equal(r1.json.entitlements.plan, 'pro');
    assert.ok(r1.json.entitlements.days_left <= 7);
    // bir foydalanuvchi — bir marta; limit 1 ham tugagan
    assert.equal((await U('POST', '/api/promos/redeem', { code: 'FREE7' })).status, 400);
    const other = await demoLogin(srv.url);
    assert.equal((await api(srv.url, other.token)('POST', '/api/promos/redeem', { code: 'FREE7' })).status, 400, 'limit tugagan');

    const pct = await ADMIN('POST', '/api/admin/promo-codes', { code: 'HALF', type: 'percent', value: 50, maxUses: 10 });
    assert.equal(pct.status, 200);
    const o = await api(srv.url, other.token)('POST', '/api/subscriptions/order', { plan: 'pro', promoCode: 'half' });
    assert.equal(o.status, 200, JSON.stringify(o.json));
    assert.equal(o.json.order.amount, 29999 - Math.round(29999 * 0.5));

    const off = await ADMIN('PUT', `/api/admin/promo-codes/${pct.json.promo.id}`, { isActive: false });
    assert.equal(off.status, 200);
    const o2 = await api(srv.url, other.token)('POST', '/api/subscriptions/order', { plan: 'pro', promoCode: 'HALF' });
    assert.equal(o2.status, 400);

    assert.equal((await ADMIN('DELETE', `/api/admin/promo-codes/${freeId}`)).status, 200);
    const actions = await auditActions();
    assert.ok(actions.includes('promo_create') && actions.includes('promo_update') && actions.includes('promo_delete'));
  });

  test("ommaviy obuna: ID, @username va CSV; topilmaganlar hisobotda; har biriga audit", async () => {
    const a = await demoLogin(srv.url);
    const b = await demoLogin(srv.url);
    const csv = `id\n${a.uid}\n${b.uid}\nnotexist999\n`;
    const r = await ADMIN('POST', '/api/admin/subscriptions/bulk', { csv, plan: 'start', durationDays: 3, reason: 'Aksiya' });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.successCount, 2);
    assert.equal(r.json.failureCount, 1);
    assert.equal((await api(srv.url, a.token)('GET', '/api/me/entitlements')).json.entitlements.plan, 'start');
    assert.equal((await ADMIN('POST', '/api/admin/subscriptions/bulk', { plan: 'start' })).status, 400);
    assert.equal((await ADMIN('POST', '/api/admin/subscriptions/bulk', { users: [a.uid], plan: 'vip' })).status, 400);
  });

  test("foydalanuvchini bloklash: eski token bilan ham darhol 403, blokdan chiqarilgach yana ishlaydi", async () => {
    const victim = await demoLogin(srv.url);
    const V = api(srv.url, victim.token);
    assert.equal((await V('GET', '/api/me/entitlements')).status, 200);
    assert.equal((await ADMIN('POST', `/api/admin/users/${victim.uid}/ban`, { reason: 'spam' })).status, 200);
    assert.equal((await V('GET', '/api/me/entitlements')).status, 403);
    assert.equal((await ADMIN('POST', `/api/admin/users/${victim.uid}/unban`, {})).status, 200);
    assert.equal((await V('GET', '/api/me/entitlements')).status, 200);
    const actions = await auditActions();
    assert.ok(actions.some((a) => /ban/.test(a)));
  });
});
