# QUIZGEN — Claude Code uchun loyiha qoidalari

## Loyiha
O'zbekiston OTM talabalari uchun HEMIS test platformasi: veb + Telegram Mini App + Telegram bot.
Joriy vazifalar ro'yxati: `docs/TZ_V4.md`. Tarix va qarorlar: `docs/DECISIONS.md`, `docs/PROGRESS.md`.

## Stek
- Frontend: React 19, Vite 6, Tailwind v4, react-router 7 (`src/pages`, `src/components`, `src/tma`)
- Backend: Node 22, Express 4, TypeScript (`server.ts`, `src/services`, `src/lib`)
- DB: `node:sqlite` (WAL), fayl `data/quizgen.db`. ORM yo'q, so'rovlar `src/lib/db.ts`da
- AI: Gemini (`src/services/ai.service.ts` orqali). Bot: long polling (`src/services/telegram-bot.ts`)

## Buyruqlar
- Dev: `npm run dev` (http://localhost:3000, TMA mock uchun `?tma=mock`)
- Tiplar: `npm run lint`
- Testlar: `npx tsx --test --test-concurrency=1 tests/*.test.ts`
- Build + smoke: `npm run build && npm start`

## Cheklovlar
- Production: 1 vCPU / 1 GB RAM. Og'ir kutubxona, Redis, Postgres, qo'shimcha jarayonlar yo'q.
- CPU'ni band qiladigan ish (fayl parse) faqat worker thread'da.
- Birinchi yuklanadigan JS ≤ 90 KB gzip. Yangi sahifalar `React.lazy` bilan.
- UI matnlari o'zbek (lotin) tilida.

## Xavfsizlik (buzilmasin)
- `userId` faqat `req.user.uid`dan olinadi, hech qachon so'rov tanasidan emas.
- Imtihon rejimida `correctAnswer` klientga yuborilmaydi; ball faqat serverda hisoblanadi.
- TMA `initData` serverda HMAC bilan tekshiriladi. To'lovlarni yakunlash idempotent.
- Bot xabarlaridagi foydalanuvchi matni `escapeHtml` orqali o'tadi.

## Telegram Mini App qoidalari
- `window.Telegram.WebApp`ga to'g'ridan-to'g'ri murojaat qilmang, faqat `src/tma/` hook'lari orqali.
- Har bir `onClick`/`onEvent` uchun unmount'da `offClick`/`offEvent` bo'lishi shart.
- Yangi API'lardan oldin `isVersionAtLeast` tekshiruvi; eski klientda jim degradatsiya.
- Ranglar `--tg-*` CSS o'zgaruvchilari orqali; hex ranglarni qattiq yozmang.
- Balandlik uchun `h-screen` emas, `--tg-viewport-stable-height`; pastki/ustki bo'shliq uchun safe-area o'zgaruvchilari.

## Ish uslubi
- Har bir bosqich alohida branch, kichik commit'lar. Bosqich oxirida lint + test + build.
- Qarorlar `docs/DECISIONS.md`ga, holat `docs/PROGRESS.md`ga.
- Ma'lumot o'chiruvchi migratsiya, narx/limit o'zgarishi yoki pullik xizmat qo'shishdan oldin egasidan so'rang.
