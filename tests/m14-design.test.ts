/**
 * M14 — v5 F4: dizayn poydevori. Eski uslub qaytib kelmasligi, sahifalar alohida yuklanishi va bundle tarkibi.
 * dist/ ga bog'liq qismi faqat build qilingan bo'lsa ishlaydi (m10 kabi).
 * Ko'rinish, kontrast va klaviatura brauzerda qo'lda tekshirilgan (DEC-024): /ui.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { filesFor, JS_LIMIT_KB, CSS_LIMIT_KB } from '../scripts/check-bundle.ts';
import { shouldReload } from '../src/lib/lazy-page.ts';
import { mountSpa } from '../src/lib/spa.ts';
import { applyTelegramTheme } from '../src/lib/tma-hooks.ts';

const read = (p: string) => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

const src = walk('src').filter((f) => /\.(tsx?|css)$/.test(f));
const ui = src.filter((f) => f.endsWith('.tsx'));
/** Qoidani buzgan qatorlar: "fayl:qator matn". */
const hits = (files: string[], re: RegExp) => files.flatMap((f) => read(f).split('\n')
  .flatMap((line, i) => (re.test(line) ? [`${f}:${i + 1} ${line.trim().slice(0, 100)}`] : [])));

describe('F4 — eski uslub qaytmaydi', () => {
  test('qabul: glass-card, mesh-gradient, animated-gradient, backdrop-blur src ichida yo\'q', () => {
    assert.deepEqual(hits(src, /glass-card|mesh-gradient|animated-gradient|backdrop-blur/), []);
  });
  test('blur, gradient va ekran balandligiga qotirilgan klasslar yo\'q', () => {
    assert.deepEqual(hits(ui, /\bblur-[\w[]|\bbg-(gradient|linear|radial)-|bg-clip-text|\bh-screen\b/), []);
  });
  test('komponentlarda rang faqat token orqali: hex ham, Tailwind palitrasi ham yo\'q', () => {
    assert.deepEqual(hits(ui, /\[#[0-9a-f]{3,8}\]|['"]#[0-9a-f]{3,8}['"]/i), []);
    assert.deepEqual(hits(ui, /-(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/), []);
  });
  test('sayt interfeysida emoji yo\'q', () => {
    assert.deepEqual(hits(ui, /(?![©®™])\p{Extended_Pictographic}/u), []);
  });
  test('shriftlar o\'z serverimizdan: Google Fonts yo\'q', () => {
    assert.deepEqual(hits([...src, 'index.html'], /fonts\.(googleapis|gstatic)\.com/), []);
    for (const f of ['onest', 'jetbrains-mono']) assert.ok(read('src/index.css').includes(`@import "@fontsource-variable/${f}"`), f);
  });
  test('ishlatilgan har bir rang tokeni index.css da e\'lon qilingan', () => {
    const css = read('src/index.css');
    const declared = new Set([...css.matchAll(/--qg-([\w-]+):/g)].map((m) => m[1]));
    const used = [...css.matchAll(/var\(--qg-([\w-]+)/g)].map((m) => m[1]);
    assert.deepEqual([...new Set(used)].filter((t) => !declared.has(t)), []);
    // Eski Telegram hamma rangni yubormaydi: qorong'i mavzuning o'z zaxirasi bo'lishi shart
    assert.match(css, /\[data-tma\]\[data-theme="dark"\] \{/);
  });
});

describe('F4 — Telegram mavzusi', () => {
  // Telegram skripti saytda ham yuklanadi: oddiy brauzerda initData bo'sh, sayt o'z ranglarida qolishi kerak
  test('data-tma va data-theme faqat Telegram ichida qo\'yiladi, mavzu almashsa yangilanadi', () => {
    const g = globalThis as any;
    const run = (initData: string) => {
      let onTheme = () => {};
      const calls: string[] = [];
      const WebApp = { initData, colorScheme: 'dark', themeParams: {}, setHeaderColor: (c: string) => calls.push(c), setBackgroundColor: (c: string) => calls.push(c), onEvent: (_: string, f: () => void) => { onTheme = f; }, offEvent() {} };
      const dataset: Record<string, string> = {};
      g.window = { Telegram: { WebApp } };
      g.document = { documentElement: { dataset, style: { setProperty() {} } } };
      try {
        applyTelegramTheme();
        const first = { ...dataset };
        WebApp.colorScheme = 'light';
        onTheme();
        return { first, second: { ...dataset }, calls };
      } finally { delete g.window; delete g.document; }
    };
    assert.deepEqual(run(''), { first: {}, second: {}, calls: [] });
    const tma = run('query_id=1');
    assert.deepEqual([tma.first, tma.second], [{ tma: '', theme: 'dark' }, { tma: '', theme: 'light' }]);
    assert.ok(tma.calls.length && tma.calls.every((c) => c === 'secondary_bg_color'));
  });
});

describe('F4 — sahifalar alohida yuklanadi', () => {
  const app = read('src/App.tsx');
  test('App.tsx hech bir sahifani to\'g\'ridan-to\'g\'ri import qilmaydi', () => {
    assert.doesNotMatch(app, /^import .* from '\.\/(pages|dev)\//m);
    for (const f of walk('src/pages').filter((x) => x.endsWith('.tsx'))) {
      const name = f.replace(/\\/g, '/').replace(/^src\//, './').replace(/\.tsx$/, '');
      assert.ok(app.includes(`lazyPage(() => import('${name}'))`), name);
    }
  });
  test('eskirgan fayl: bir daqiqada bir marta yangilanadi, oflaynda yangilanmaydi', () => {
    const now = 1_800_000_000_000;
    assert.equal(shouldReload(now, 0, true), true);
    assert.equal(shouldReload(now, now - 5_000, true), false);
    assert.equal(shouldReload(now, now - 61_000, true), true);
    assert.equal(shouldReload(now, 0, false), false);
  });
  test('filesFor: umumiy bo\'laklar bir marta, keyin yuklanadiganlar hisobga kirmaydi', () => {
    const m: any = {
      'index.html': { file: 'a/index.js', css: ['a/index.css'], isEntry: true, imports: ['_shared.js'], dynamicImports: ['src/pages/A.tsx', 'src/pages/B.tsx'] },
      '_shared.js': { file: 'a/shared.js' },
      'src/pages/A.tsx': { file: 'a/A.js', imports: ['index.html', '_shared.js', '_icon.js'] },
      '_icon.js': { file: 'a/icon.js' },
      'src/pages/B.tsx': { file: 'a/B.js', css: ['a/B.css'] },
    };
    assert.deepEqual(filesFor(m, 'src/pages/A.tsx'), { js: ['a/index.js', 'a/shared.js', 'a/A.js', 'a/icon.js'], css: ['a/index.css'] });
    assert.throws(() => filesFor(m, 'src/pages/C.tsx'), /C\.tsx/);
  });
  test('chegaralar TZ dagidek, CI ularni tekshiradi, motion paketi yo\'q', () => {
    assert.deepEqual([JS_LIMIT_KB, CSS_LIMIT_KB], [110, 20]);
    const pkg = JSON.parse(read('package.json'));
    assert.match(pkg.scripts.size, /check-bundle\.ts/);
    assert.ok(read('.github/workflows/ci.yml').includes('npm run size'));
    assert.ok(!('motion' in { ...pkg.dependencies, ...pkg.devDependencies }));
  });
});

const built = fs.existsSync('dist/.vite/manifest.json');
describe('F4 — production bundle (dist/)', { skip: built ? false : 'dist/ yo\'q: avval npm run build' }, () => {
  test('/ui ko\'rgazmasi productionga kirmaydi', () => {
    assert.ok(!Object.keys(JSON.parse(read('dist/.vite/manifest.json'))).some((k) => k.startsWith('src/dev/')));
    const js = fs.readdirSync('dist/assets').filter((f) => f.endsWith('.js'));
    assert.ok(js.length > 10);
    assert.deepEqual(js.filter((f) => /UiPage/.test(f) || /UiPage|path:"\/ui"/.test(read(`dist/assets/${f}`))), []);
  });
  test('landing uchun admin, muharrir va test sahifasi yuklanmaydi', () => {
    const { js } = filesFor(JSON.parse(read('dist/.vite/manifest.json')), 'src/pages/Landing.tsx');
    assert.deepEqual(js.filter((f) => /\/(Admin|Editor|Quiz|Home|Library)-/.test(f)), []);
  });
  test('manifest va boshqa nuqtali fayllar tashqariga berilmaydi', async () => {
    const app = express();
    mountSpa(app, path.resolve('dist'));
    const server = http.createServer(app).listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    try {
      const { port } = server.address() as any;
      for (const p of ['/.vite/manifest.json', '/%2evite/manifest.json']) {
        const body = await (await fetch(`http://127.0.0.1:${port}${p}`)).text();
        assert.ok(!body.includes('isEntry'), p);
      }
    } finally {
      server.close();
      server.closeAllConnections();
    }
  });
});
