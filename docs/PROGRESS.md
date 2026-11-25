# QUIZGEN v3 — Bosqichlar holati (PROGRESS.md)

TZ: M0 → M7, har bosqich alohida commit + test. Batafsil qarorlar: `docs/DECISIONS.md` (DEC-006 … DEC-017).

| Bosqich | Mazmun | Commit | Holat |
|---|---|---|---|
| **M0** Xavfsizlik | zod env, bot tasdiqlaydigan bir martalik kirish, egalik (IDOR), CSRF, urinishlar qayta yozildi | `13447ad` | ✅ |
| **M1** Baza va obuna | SQLite-only + migratsiyalar, tariflar bazada, `activateSubscription`, atomik AI kvota, cron eslatma | `0ed51de` | ✅ |
| **M2** Admin | tariflar CRUD, shaxsiy AI limit, AI o'chirgich, promo, bulk CSV, dashboard | `026586a` | ✅ |
| **M3** To'lov | provayder interfeysi, Click/Payme (spetsifikatsiya), Telegram invoice, `payments` | `0ffd080` | ✅ |
| **M4** Bot | grammY + webhook, DB holatli usta (5 usul), chatda yechish | `2cb3e51` | ✅ |
| **M5** Parser va AI | shared parser, docx (rang/jadval/avtoraqam), AI zod/aralashtirish/bo'laklash, fon vazifa | `c642e6e` | ✅ |
| **M6** Kutubxona | visibility yagona manba, birlashgan nashr, strict fork/report/papka, server aralashtirish | `0626e01` | ✅ |
| **M7** Web/Mini App | eksport, flashcards SRS, Editor avtosaqlash, /create, i18n uz/ru, toast, TMA | `55dfef6` | ✅ |

## Ma'lum cheklovlar / keyingi qadamlar
* **Bot tokeni git tarixida** (`f589379`, `eff9f3c`) — BotFather'da `/revoke` qiling; tarixni qayta yozish qaror egasiga qoldirilgan.
* **Haqiqiy tashqi tizimlar bilan qo'lda sinov kerak:** Telegram webhook/polling, Click/Payme sandbox, Telegram Payments tokeni, Gemini (testlarda tarmoqqa chiqilmaydi, chaqiruvlar tutib olinadi).
* i18n: Landing, navigatsiya, /create, Flashcards, Editor uz/ru; Admin, Pricing, Profile, huquqiy sahifalar hozircha faqat o'zbekcha.
* AI vazifalari jarayon xotirasida (bir nusxa); bir nechta server bo'lsa tashqi navbat (Redis) kerak.
* Klient access token hali `localStorage` da (httpOnly cookie ham o'rnatiladi va ishlaydi); to'liq cookie-only rejimga o'tish — keyingi iteratsiya.
* Telegram'ga "admin obuna berdi" xabari bot tokeni bo'lmagan test muhitida tekshirilmaydi (kod yo'li mavjud).
