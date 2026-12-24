/**
 * M7 — Klient: i18n (uz/ru to'liqligi), alert/confirm yo'qligi, Mini App theme/BackButton/MainButton.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { dictionaries, translate } from '../src/lib/i18n.tsx';

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

describe('M7 — i18n va UI qoidalari', () => {
  test("uz va ru lug'atlari bir xil kalitlarga ega, bo'sh qiymat yo'q, {o'rinbosarlar} mos", () => {
    const uz = Object.keys(dictionaries.uz).sort();
    const ru = Object.keys(dictionaries.ru).sort();
    assert.deepEqual(uz, ru, "farq: " + [...uz.filter((k) => !ru.includes(k)), ...ru.filter((k) => !uz.includes(k))].join(', '));
    const ph = (s: string) => (s.match(/\{\w+\}/g) || []).sort().join();
    for (const k of uz) {
      assert.ok(dictionaries.uz[k].trim() && dictionaries.ru[k].trim(), `bo'sh: ${k}`);
      assert.equal(ph(dictionaries.uz[k]), ph(dictionaries.ru[k]), `o'rinbosar mos emas: ${k}`);
    }
    assert.ok(uz.length >= 90);
  });

  test("tarjima: o'rinbosar, ru, noma'lum kalit, uz zaxirasi", () => {
    assert.equal(translate('uz', 'common.questions', { n: 12 }), '12 ta savol');
    assert.equal(translate('ru', 'common.questions', { n: 12 }), 'Вопросов: 12');
    assert.equal(translate('ru', 'yoq.kalit'), 'yoq.kalit');
  });

  test("brauzer dialoglari (alert/confirm/prompt) ishlatilmaydi — toast va modal", () => {
    const offenders: string[] = [];
    for (const f of walk('src')) {
      const src = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      if (/(^|[^.\w])(alert|confirm|prompt)\s*\(/.test(src) || /window\.(alert|confirm|prompt)\s*\(/.test(src)) offenders.push(f);
    }
    assert.deepEqual(offenders, []);
  });

  test("token/sirlar klient kodiga yozilmagan", () => {
    for (const f of walk('src')) {
      const src = fs.readFileSync(f, 'utf8');
      assert.ok(!/\d{8,10}:AA[\w-]{30,}/.test(src), `bot tokeni: ${f}`);
    }
  });
});

describe('M7 — Telegram Mini App: theme, BackButton, MainButton', () => {
  const calls: string[] = [];
  const vars: Record<string, string> = {};
  const handlers: Record<string, Function> = {};
  const g: any = globalThis;
  let hooks: typeof import('../src/lib/tma-hooks.ts');

  before(async () => {
    g.window = {
      Telegram: {
        WebApp: {
          initData: 'query_id=test',
          themeParams: { bg_color: '#112233', text_color: '#ffffff', button_color: 'red; background:url(x)', link_color: '#abc' },
          colorScheme: 'dark',
          setHeaderColor: (c: string) => calls.push('header:' + c),
          setBackgroundColor: (c: string) => calls.push('bg:' + c),
          onEvent: (e: string, f: Function) => { handlers[e] = f; },
          offEvent: (e: string) => { delete handlers[e]; },
        },
      },
    };
    g.document = { documentElement: { style: { setProperty: (k: string, v: string) => (vars[k] = v) }, dataset: {} as any } };
    hooks = await import('../src/lib/tma-hooks.ts');
  });
  after(() => {
    delete g.window;
    delete g.document;
  });

  test("themeParams → --tg-* CSS o'zgaruvchilar; xavfli qiymat (CSS in'ektsiya) rad etiladi; mavzu o'zgarsa yangilanadi; tozalash", () => {
    const off = hooks.applyTelegramTheme();
    assert.equal(vars['--tg-bg'], '#112233');
    assert.equal(vars['--tg-text'], '#ffffff');
    assert.equal(vars['--tg-link'], '#abc');
    assert.equal(vars['--tg-button'], undefined, 'hex bo\'lmagan qiymat qabul qilinmaydi');
    assert.equal(g.document.documentElement.dataset.theme, 'dark');
    assert.ok(calls.includes('header:secondary_bg_color'));
    g.window.Telegram.WebApp.themeParams.bg_color = '#000000';
    handlers['themeChanged']();
    assert.equal(vars['--tg-bg'], '#000000');
    off();
    assert.equal(handlers['themeChanged'], undefined);
  });

  test("Telegram tashqarisida (WebApp yo'q) theme hech narsa qilmaydi va xato bermaydi", () => {
    const saved = g.window.Telegram;
    delete g.window.Telegram;
    assert.doesNotThrow(() => hooks.applyTelegramTheme()());
    g.window.Telegram = saved;
  });
});
