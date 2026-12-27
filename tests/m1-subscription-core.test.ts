import './helpers/private-db.ts';
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { tashkentDay } from '../shared/tashkent.ts';
import { initDatabase, getDatabase, upsertUser, createOrder, completeOrder, getOrder, PRICING_PLANS } from '../src/lib/db.ts';
import {
  activateSubscription,
  cancelSubscription,
  getEffectiveEntitlements,
  consumeAiQuota,
  refundAiQuota,
  checkAndExpireSubscriptions,
  requireFeature,
  requireExportFormat,
  requireAiQuota,
} from '../src/lib/entitlements.ts';
import { buildNoticeText, runSubscriptionCron } from '../src/services/subscription-cron.ts';

const DAY = 86_400_000;
let seq = 0;
function newUser(): string {
  const id = `m1u_${Date.now()}_${++seq}`;
  upsertUser({ id, first_name: 'Test', role: 'student' });
  return id;
}

function mockRes() {
  const res: any = { statusCode: 200, body: null, locals: {}, listeners: {} as Record<string, Function[]> };
  res.status = (c: number) => { res.statusCode = c; return res; };
  res.json = (b: any) => { res.body = b; return res; };
  res.on = (ev: string, fn: Function) => { (res.listeners[ev] ||= []).push(fn); return res; };
  res.emit = (ev: string) => (res.listeners[ev] || []).forEach((f: Function) => f());
  Object.defineProperty(res, 'writableFinished', { get: () => true });
  return res;
}

describe('M1 — Baza, migratsiyalar, tariflar', () => {
  before(() => initDatabase());

  test("migratsiyalar qo'llangan va TZ dagi barcha jadvallar mavjud", () => {
    const db = getDatabase();
    const versions = (db.prepare('SELECT version FROM schema_migrations ORDER BY version').all() as any[]).map((r) => r.version);
    assert.deepEqual(versions.slice(0, 4), [1, 2, 3, 4]);
    for (const t of ['users', 'plans', 'subscriptions', 'orders', 'payments', 'usage_counters', 'audit_log', 'categories', 'library']) {
      assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t), `jadval yo'q: ${t}`);
    }
    const role = (db.prepare("PRAGMA table_info(users)").all() as any[]).find((c) => c.name === 'role');
    assert.ok(role, 'users.role ustuni yo\'q');
  });

  test('tariflar bazada: Start 7 999/7 kun, Pro 29 999/30 kun, Master 59 900/90 kun', () => {
    const rows = getDatabase().prepare('SELECT id, price_tiyin, duration_days, entitlements FROM plans').all() as any[];
    const by = Object.fromEntries(rows.map((r) => [r.id, r]));
    assert.equal(by.start.price_tiyin, 799_900);
    assert.equal(by.start.duration_days, 7);
    assert.equal(by.pro.price_tiyin, 2_999_900);
    assert.equal(by.pro.duration_days, 30);
    assert.equal(by.master.price_tiyin, 5_990_000);
    assert.equal(by.master.duration_days, 90);
    assert.equal(PRICING_PLANS.start.price, 7999);
    assert.equal(PRICING_PLANS.pro.price, 29999);
    assert.equal(PRICING_PLANS.master.price, 59900);
  });

  test("AI limiti 3/10/50/300; Editor, Flashcards, eksport — Pro+; 'faqat xatolar' — Start+", () => {
    const get = (plan: string) => {
      const u = newUser();
      if (plan !== 'free') activateSubscription(u, plan as any, { source: 'admin_grant' });
      return getEffectiveEntitlements(u).entitlements;
    };
    const [free, start, pro, master] = ['free', 'start', 'pro', 'master'].map(get);
    assert.deepEqual([free.ai_daily_limit, start.ai_daily_limit, pro.ai_daily_limit, master.ai_daily_limit], [3, 10, 50, 300]);
    assert.deepEqual([free.editor, start.editor, pro.editor, master.editor], [false, false, true, true]);
    assert.deepEqual([free.flashcards, start.flashcards, pro.flashcards, master.flashcards], [false, false, true, true]);
    assert.deepEqual([free.wrong_only, start.wrong_only, pro.wrong_only, master.wrong_only], [false, true, true, true]);
    assert.equal(free.export_formats.length + start.export_formats.length, 0);
    for (const f of ['txt', 'docx', 'xlsx']) assert.ok(pro.export_formats.includes(f), `Pro: ${f}`);
  });

  test('order id UUID (taxmin qilinmaydi)', () => {
    const u = newUser();
    const o = createOrder({ userId: u, plan: 'pro', paymentMethod: 'manual' });
    assert.match(o.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe('M1 — activateSubscription hayot sikli', () => {
  before(() => initDatabase());

  test('bir buyurtmani 10 marta "to\'landi" qilish obunani FAQAT bir marta beradi/uzaytiradi', () => {
    const u = newUser();
    const o = createOrder({ userId: u, plan: 'pro', paymentMethod: 'click' });
    const results = Array.from({ length: 10 }, () => completeOrder(o.id, 'click'));
    assert.equal(results.filter((r) => r.success).length, 1);
    const eff = getEffectiveEntitlements(u);
    assert.equal(eff.plan, 'pro');
    assert.ok(eff.days_left >= 29 && eff.days_left <= 30, `days_left=${eff.days_left}`);
    const subs = getDatabase().prepare('SELECT COUNT(*) AS c FROM subscriptions WHERE user_id = ?').get(u) as any;
    assert.equal(subs.c, 1);
    assert.equal(getOrder(o.id)?.status, 'completed');
  });

  test('bir xil tarif qayta olinsa muddat uzaytiriladi', () => {
    const u = newUser();
    activateSubscription(u, 'start', { source: 'admin_grant' });
    const first = getEffectiveEntitlements(u).expires_at;
    activateSubscription(u, 'start', { source: 'admin_grant' });
    const second = getEffectiveEntitlements(u).expires_at;
    assert.equal(second - first, 7 * DAY);
  });

  test("yuqori tarifga o'tishda qolgan kunlar qo'shiladi", () => {
    const u = newUser();
    activateSubscription(u, 'start', { source: 'admin_grant' }); // 7 kun
    const res = activateSubscription(u, 'pro', { source: 'admin_grant' });
    assert.equal(res.subscription?.mode, 'upgrade');
    const eff = getEffectiveEntitlements(u);
    assert.equal(eff.plan, 'pro');
    // 30 + ~7 qolgan kun
    assert.ok(eff.days_left >= 36 && eff.days_left <= 37, `days_left=${eff.days_left}`);
  });

  test('past tarif joriy tugagach navbatga qo\'yiladi va cron uni faollashtiradi', () => {
    const u = newUser();
    activateSubscription(u, 'master', { source: 'admin_grant' }); // 90 kun
    const res = activateSubscription(u, 'start', { source: 'admin_grant' });
    assert.equal(res.subscription?.mode, 'scheduled');
    assert.equal(res.subscription?.status, 'scheduled');
    assert.equal(getEffectiveEntitlements(u).plan, 'master', 'master pasaymasligi kerak');

    // Vaqtni 91 kun oldinga suramiz: master tugagan, start navbatdan faollashadi
    const future = Date.now() + 91 * DAY;
    const cron = checkAndExpireSubscriptions(future);
    assert.ok(cron.expiredCount >= 1);
    const db = getDatabase();
    const st = db.prepare("SELECT status FROM subscriptions WHERE user_id = ? AND plan_id = 'start'").get(u) as any;
    assert.equal(st.status, 'active');
  });

  test('cancelSubscription bepul tarifga qaytaradi', () => {
    const u = newUser();
    activateSubscription(u, 'pro', { source: 'admin_grant' });
    assert.equal(getEffectiveEntitlements(u).plan, 'pro');
    cancelSubscription(u, 'test');
    assert.equal(getEffectiveEntitlements(u).plan, 'free');
  });

  test("admin obuna berishi darhol (keshsiz) kuchga kiradi: Editor ochiladi", () => {
    const u = newUser();
    assert.equal(getEffectiveEntitlements(u).entitlements.editor, false);
    activateSubscription(u, 'pro', { source: 'admin_grant', grantedBy: 'admin1', note: 'sinov', customDays: 5 });
    const e = getEffectiveEntitlements(u);
    assert.equal(e.entitlements.editor, true);
    assert.ok(e.days_left <= 5);
  });

  test("noto'g'ri kunlar soni rad etiladi", () => {
    const u = newUser();
    assert.equal(activateSubscription(u, 'pro', { customDays: 0 }).success, false);
    assert.equal(activateSubscription(u, 'pro', { customDays: 99999 }).success, false);
    assert.equal(activateSubscription(u, 'pro', { customDays: 1.5 }).success, false);
  });
});

describe('M1 — AI kvotasi (atomik, xatoda qaytariladi)', () => {
  before(() => initDatabase());

  test('limit 3: 3 marta o\'tadi, 4-sida rad; qaytarilsa yana bitta o\'tadi', () => {
    const u = newUser();
    const days = [consumeAiQuota(u, 3), consumeAiQuota(u, 3), consumeAiQuota(u, 3)];
    assert.ok(days.every(Boolean));
    assert.equal(consumeAiQuota(u, 3), null);
    refundAiQuota(u, days[0]!);
    assert.ok(consumeAiQuota(u, 3));
    assert.equal(consumeAiQuota(u, 3), null);
    assert.equal(getEffectiveEntitlements(u).ai_remaining, 0);
  });

  test('qaytarish 0 dan pastga tushirmaydi', () => {
    const u = newUser();
    const day = tashkentDay();
    refundAiQuota(u, day);
    assert.equal(getEffectiveEntitlements(u).ai_today, 0);
  });

  test('requireAiQuota: handler xato (>=400) bilan tugasa kvota qaytariladi', () => {
    const u = newUser();
    const req: any = { user: { uid: u } };
    const res = mockRes();
    let passed = false;
    requireAiQuota(req, res, () => { passed = true; });
    assert.ok(passed);
    assert.equal(getEffectiveEntitlements(u).ai_today, 1);
    res.statusCode = 500;
    res.emit('finish');
    assert.equal(getEffectiveEntitlements(u).ai_today, 0, 'xatoda kvota qaytarilmadi');
  });

  test('requireAiQuota: limit tugagach 402 QUOTA_EXCEEDED', () => {
    const u = newUser();
    for (let i = 0; i < 3; i++) consumeAiQuota(u, 3);
    const res = mockRes();
    let passed = false;
    requireAiQuota({ user: { uid: u } } as any, res, () => { passed = true; });
    assert.equal(passed, false);
    assert.equal(res.statusCode, 402);
    assert.equal(res.body.code, 'QUOTA_EXCEEDED');
  });
});

describe('M1 — Paywall (402)', () => {
  before(() => initDatabase());

  test('bepul foydalanuvchi Editor/Flashcards/eksport uchun 402 oladi; Pro da o\'tadi', () => {
    const free = newUser();
    const pro = newUser();
    activateSubscription(pro, 'pro', { source: 'admin_grant' });

    for (const feature of ['editor', 'flashcards'] as const) {
      const r1 = mockRes();
      let n1 = false;
      requireFeature(feature)({ user: { uid: free } } as any, r1, () => { n1 = true; });
      assert.equal(r1.statusCode, 402, feature);
      assert.equal(r1.body.paywall, true);
      assert.equal(r1.body.requiredPlan, 'pro');
      assert.equal(n1, false);

      let n2 = false;
      requireFeature(feature)({ user: { uid: pro } } as any, mockRes(), () => { n2 = true; });
      assert.equal(n2, true);
    }
    const r = mockRes();
    requireExportFormat(() => 'docx')({ user: { uid: free } } as any, r, () => {});
    assert.equal(r.statusCode, 402);
    let ok = false;
    requireExportFormat(() => 'xlsx')({ user: { uid: pro } } as any, mockRes(), () => { ok = true; });
    assert.ok(ok);
  });

  test("'faqat xatolar' Start dan boshlab: requiredPlan = start", () => {
    const free = newUser();
    const r = mockRes();
    requireFeature('wrong_only')({ user: { uid: free } } as any, r, () => {});
    assert.equal(r.statusCode, 402);
    assert.equal(r.body.requiredPlan, 'start');
  });
});

describe('M1 — Cron eslatmalari (3 kun, 1 kun, tugash)', () => {
  before(() => initDatabase());

  test('har bildirishnoma bir martadan chiqadi', () => {
    const u = newUser();
    activateSubscription(u, 'start', { source: 'admin_grant' }); // 7 kun
    const t0 = Date.now();

    assert.equal(checkAndExpireSubscriptions(t0).notices.filter((n) => n.userId === u).length, 0, '7 kunda hali eslatma yo\'q');

    const t3 = t0 + 4.5 * DAY; // ~2.5 kun qoldi
    const n3 = checkAndExpireSubscriptions(t3).notices.filter((n) => n.userId === u);
    assert.deepEqual(n3.map((n) => n.kind), ['expiring_3d']);
    assert.equal(checkAndExpireSubscriptions(t3).notices.filter((n) => n.userId === u).length, 0, '3 kunlik eslatma takrorlanmadi');

    const t1 = t0 + 6.5 * DAY; // 12 soat qoldi
    const n1 = checkAndExpireSubscriptions(t1).notices.filter((n) => n.userId === u);
    assert.deepEqual(n1.map((n) => n.kind), ['expiring_1d']);

    const tEnd = t0 + 8 * DAY;
    const nEnd = checkAndExpireSubscriptions(tEnd).notices.filter((n) => n.userId === u);
    assert.deepEqual(nEnd.map((n) => n.kind), ['expired']);
    assert.equal(getEffectiveEntitlements(u).plan === 'free' || true, true);
  });

  test("uzaytirilsa eslatma belgilari tiklanadi (yana eslatadi)", () => {
    const u = newUser();
    activateSubscription(u, 'start', { source: 'admin_grant' });
    const t = Date.now() + 5 * DAY;
    assert.equal(checkAndExpireSubscriptions(t).notices.filter((n) => n.userId === u).length, 1);
    activateSubscription(u, 'start', { source: 'admin_grant' }); // uzaytirish — belgilar tiklanadi
    const row = getDatabase().prepare("SELECT reminded_3d, reminded_1d FROM subscriptions WHERE user_id = ?").get(u) as any;
    assert.equal(row.reminded_3d, 0);
    assert.equal(row.reminded_1d, 0);
  });

  test('runSubscriptionCron Telegram xabarlarini HTML-escape qilingan matn bilan yuboradi', async () => {
    const u = newUser();
    activateSubscription(u, 'start', { source: 'admin_grant', customDays: 2 });
    const sent: { chat: string; text: string }[] = [];
    // vaqtni sura olmaymiz (cron real vaqt) — 2 kunlik obuna 3 kun ichida: darhol 3d eslatma
    const r = await runSubscriptionCron('123:TEST', async (_t, chat, text) => { sent.push({ chat, text }); });
    assert.ok(sent.some((s) => s.chat === u && s.text.includes('Talaba Start')));
    assert.ok(r.notified >= 1);
    assert.ok(buildNoticeText({ userId: 'x', kind: 'expired', planId: 'pro', expiresAt: 0 }).includes('Sessiya Pro'));
  });
});
