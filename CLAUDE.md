# QUIZGEN

HEMIS test fayllarini imtihonga aylantiruvchi platforma: sayt, Telegram bot, Mini App. Foydalanuvchilar: O'zbekiston OTM talabalari.

- Topshiriq: `docs/TZ_V6.md` (joriy). Bosqichma-bosqich, tartib bilan.
- Dizayn: `docs/design/README.md`. Ekran yozishdan oldin uning PNG faylini oching.
- Tarix: `docs/DECISIONS.md`, `docs/PROGRESS.md`. `TZ_FULL.md`, `TZ_V4.md` va `TZ_V5.md` eski, zid kelsa V6 to'g'ri.

## Stek

React 19, Vite 6, Tailwind v4, react-router 7 · Node 22, Express 4, TypeScript · `node:sqlite` (WAL), ORM yo'q, so'rovlar `src/lib/db.ts`da · Gemini · bot long polling.

## Buyruqlar

```
npm run dev
npm run lint
npx tsx --test --test-concurrency=1 tests/*.test.ts
npm run build && npm start
```

`m10` testlarining production qismi `dist/` bo'lsagina ishlaydi: avval build, keyin test.

## Buzilmaydigan qoidalar

- Ball faqat serverda. Imtihon tugamaguncha `correctAnswer` hech qanday javobda chiqmaydi.
- Foydalanuvchi `req.user.uid`dan olinadi, so'rov tanasidan emas. Har bir `:id` yo'lida egalik tekshiriladi.
- Maxfiy kalit uchun zaxira qiymat yozilmaydi (`process.env.X || 'test_key'` taqiqlangan). Kalit yo'q bo'lsa, funksiya o'chiq.
- Limit va narx faqat `entitlements.ts` va tarif jadvalidan. Interfeys matniga son yozilmaydi.
- Botga chiqadigan foydalanuvchi matni `escapeHtml`dan o'tadi.
- To'lovni yakunlash idempotent.

## Muhit

Production 1 vCPU, 1 GB RAM. Og'ir ish worker thread'da. Yangi runtime paket faqat egasi ruxsati bilan.

## Interfeys

- Hex rang emas, token klasslari (`bg-paper`, `text-ink-2`). Blur, gradient va emoji yo'q.
- `h-screen` emas, `min-h-app`. Chetlar uchun `pt-safe`, `pb-safe`.
- Sahifalar `React.lazy` bilan. Landing JS ≤ 110 KB gzip.
- `window.Telegram.WebApp` faqat `src/tma/` ichida. Har `onClick` uchun `offClick`.
- Matn o'zbekcha, lotin. Qisqa gap, "siz", va'dasiz: "cheksiz", "100%", "mutlaqo" ishlatilmaydi.

## Ish tartibi

Bosqich = branch. Oxirida lint, test, build, so'ng to'xtab hisobot. Testni o'tkazish uchun testni o'zgartirmang. Ma'lumot o'chirish, narx yoki limitni o'zgartirish, pullik xizmat qo'shishdan oldin so'rang.
