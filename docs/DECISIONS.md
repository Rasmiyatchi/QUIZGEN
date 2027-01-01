# QUIZGEN v3 — Arxitektura va Texnik Qarorlar (DECISIONS.md)

Ushbu hujjat TZ talablariga muvofiq qabul qilingan barcha texnik va xavfsizlik qarorlarini qayd etadi.

## [DEC-001] M0: JWT Sessiya va Autentifikatsiya Arxitekturasi
- **Muammo (S2, S8, S9):** Eski tizimda server sessiyasi yo'q edi. `userId` so'rov tanasidan ishonib olinar va IDOR xavfi mavjud edi.
- **Qaror:**
  - Access token: 15 daqiqalik qisqa muddatli JWT (`uid`, `role`, `plan`).
  - Refresh token: 30 kunlik JWT, serverda `httpOnly`, `Secure`, `SameSite=Lax` cookie ichida saqlanadi.
  - TMA ichida har ochilishda `initData` serverga yuborilib HMAC-SHA256 va `auth_date <= 24h` tekshiriladi.
  - TMA da `initData.user.id` localStorage dagi eski `uid` dan farq qilsa, eski kesh tozalanadi.
- **Natija:** Barcha API larda `userId` faqat `req.user.uid` dan olinadi. Soxta `userId` yuborish imkonsiz.

## [DEC-002] M0: Server Tomonida Ball Hisoblash va To'g'ri Javoblar Himoyasi
- **Muammo (S10):** To'g'ri javoblar test boshida klientga to'liq yuborilar va ball klientda hisoblanar edi.
- **Qaror:**
  - Imtihon rejimida (`GET /api/quizzes/:id`) savollar tarkibidagi `correctAnswer` butunlay olib tashlanadi.
  - Faqat o'rganish rejimida yoki test egasi ko'rganda `correctAnswer` taqdim etiladi.
  - Test topshirilganda (`POST /api/attempts`), klient faqat `answersGiven` (tanlangan variantlar indekslari) ni yuboradi.
  - Ball, foiz va to'g'ri/noto'g'ri tahlili faqat server ma'lumotlar bazasidagi haqiqiy savollar bilan solishtirilib hisoblanadi.

## [DEC-003] M0: Buyurtmalar Idempotentligi va To'lovlar Xavfsizligi
- **Muammo (S4, S5):** Demo to'lov productionda ochiq edi va `completeOrder` bir xil buyurtmani cheksiz marta bajarishi mumkin edi.
- **Qaror:**
  - `completeOrder` atomik holat tekshiruviga ega: agar `order.status === 'completed'` bo'lsa, qayta to'lov qat'iyan rad etiladi.
  - Pastroq tarif sotib olinganda yuqori tarif pastga tushirilmaydi; yuqori tarif saqlanib, muddat qo'shiladi.
  - Demo to'lov va demo kirish faqat `NODE_ENV !== 'production' && ENABLE_DEMO_AUTH === 'true'` bo'lganda faollashadi.

## [DEC-004] M0: Kriptografik Xavfsiz Telegram Deep-Link Kirish
- **Muammo (S7):** 8 xonali `Math.random` kodi phishing hujumlariga ochiq edi.
- **Qaror:**
  - `crypto.randomBytes(32).toString('hex')` orqali 64 xonali kriptorafik xavfsiz token yaratiladi.
  - Token muddati 10 daqiqa.
  - Tasdiqlash faqat botdagi tugma orqali bajariladi, kodni qo'lda yozish olib tashlandi.

## [DEC-005] M0: Xavfsizlik Infratuzilmasi
- **Muammo (S1, S12, S13, S14):** Helmet, rate limiting, magic bytes yo'q edi. Botda HTML in'ektsiya, productionda root fayllar ochiq edi.
- **Qaror:**
  - Helmet HTTP xavfsizlik sarlavhalari ulandi.
  - Rate limit: auth uchun soatiga 20 ta, AI uchun daqiqasiga 5 ta, umumiy API uchun 15 daqiqada 200 ta.
  - Fayl yuklashda magic bytes tekshiruvi (.docx: PK\x03\x04, .pdf: %PDF, .txt: UTF-8).
  - Telegram bot xabarlarida `escapeHtml` majburiy qilindi.
  - Production static: faqat `dist/` papkasi ko'rsatiladi, `.env` va `data/` ochiq bo'lmaydi.


## [DEC-006] v3/M0: Brauzer kirishi — bot tasdiqlashi + brauzerga bog'liq secret (DEC-004 o'rniga)
- **Muammo:** Eski oqimda `/start login_<token>` darhol tasdiqlanar, token esa ham bot havolasida, ham brauzer so'rovida bir xil edi: havolani olgan kishi (yoki phishing) sessiyani o'g'irlay olardi.
- **Qaror:** brauzerga `token` (ommaviy, botga ketadi) va `secret` (faqat shu brauzerda, POST tanasida) beriladi; bazada faqat `sha256(secret)`. Bot `[Tasdiqlash]/[Rad etish]` ko'rsatadi, avtomatik tasdiqlamaydi. Muddat 5 daqiqa, token bir martalik (`consumed`). 8 xonali kod va `/login <kod>` olib tashlandi.
- **Qolgan xavf:** insayder havolani qurbonga yuborib "Tasdiqlash" bosdirishi mumkin (social engineering). Xabarda "so'rovni o'zingiz boshlaganmisiz?" deb ogohlantiriladi.

## [DEC-007] v3/M0: Sessiya va CSRF
- Access JWT (15 daqiqa) httpOnly `access_token` cookie sifatida ham beriladi (SameSite=Strict), refresh — `path=/api/auth`. Bearer sarlavhasi ham qo'llab-quvvatlanadi (TMA/klient kodi uchun).
- Har so'rovda rol, ban va tarif bazadan qayta o'qiladi: ban qilingan yoki admindan olingan foydalanuvchi eski tokeni bilan ham darhol cheklanadi.
- Cookie bilan (Authorization'siz) keluvchi o'zgartiruvchi so'rovlar `Origin`/`Referer` ni APP_URL bilan solishtiradi (CSRF). To'lov webhooklari bundan mustasno (o'z imzosi bor).
- TMA `auth_date` endi MAJBURIY (avval yo'q bo'lsa tekshiruv o'tkazib yuborilardi), kelajakdagi sana (>5 daqiqa) rad etiladi, imzo `timingSafeEqual` bilan solishtiriladi.
- Login widget: bot tokeni bo'lmasa avval imzo tekshirilmay qabul qilinardi — endi 503.

## [DEC-008] v3/M0: Sirlar faqat .env da, zod bilan
- `src/lib/env.ts`: productionda JWT sirlari (>=32 belgi, namuna so'zlarsiz, o'zaro farqli), bot tokeni, https APP_URL, kamida bitta admin ID majburiy; `ENABLE_DEMO_AUTH=true` productionda server ishga tushishini to'xtatadi.
- Development/test: JWT sirlari bo'lmasa har ishga tushirishda tasodifiy sir yaratiladi (kodda hech qanday standart sir yo'q).
- Click/Payme sirlari bo'lmasa tegishli webhook 503 qaytaradi (avval `click_test_secret` kabi standart qiymat bilan ishlardi — kimdir shu imzo bilan to'lovni "to'langan" qila olardi). Qo'lda to'lov kartasi uchun uydirma standart raqam ham olib tashlandi.
- **Bot tokeni git tarixida qoldi** (README ning eski versiyalarida). Tarixni qayta yozish qaror egasiga qoldirildi; asosiy chora — BotFather'da `/revoke`.

## [DEC-009] v3/M0: Egalik — yagona `access.ts`
- `canViewQuiz / canEditQuiz / canSeeAnswers` barcha test marshrutlarida ishlatiladi. `visibility` + `status` haqiqat manbai (`is_public` faqat moslik uchun, `updateQuiz` ikkalasini sinxron qiladi).
- Admin begona testni tahrirlay/o'chira olmaydi (moderatsiya `/api/admin/quizzes/:id/hide` orqali); ko'rish mumkin.
- `?mode=study` endi javoblarni ochmaydi; flashcards javoblarni faqat Pro+ va faqat ko'rish huquqi bor test uchun beradi.
- Urinishlar (`src/routes/attempts.ts`) to'liq qayta yozildi: faqat egasi (403), imtihon rejimida `/answer` taqiqlangan (avval har kim to'g'ri javobni bilib olardi), `finish` idempotent (avval qayta chaqirib XP "ishlab olish" mumkin edi), muddat+30s grace dan keyin yangi javoblar qabul qilinmaydi, lekin serverda saqlanganlari bilan baholanadi.

## [DEC-010] v3/M1: JSON fallback o'chirildi, versiyalangan migratsiyalar
- `node:sqlite` ochilmasa server ishga TUSHMAYDI (avval jimgina JSON faylga o'tardi — ma'lumotlar ikki joyda bo'linib ketardi). Eski `quizgen_store.json` import qilinmaydi (v2 prototip ma'lumoti; kerak bo'lsa alohida skript).
- `src/lib/migrations.ts`: `schema_migrations` jadvali, har migratsiya tranzaksiyada. 001 — baseline (mavjud bazalarda ham xavfsiz), 002 — payments/categories/plans seed/indekslar, 003 — `saved_quizzes` -> `library`, 004 — `users.subscription_*` dan `subscriptions` ga backfill.
- Yangi ID lar UUID (buyurtma ham: avval `ORD-` + `Math.random` — taxmin qilinadigan va to'qnashishi mumkin edi). Eski `ORD-…` buyurtmalar o'qiladi.
- Tariflar `plans` jadvalida (narx tiyinda); `plan-defaults.ts` faqat seed va jonli kesh obyektlari. Admin o'zgartirsa `loadPlansFromDb()` chaqiriladi.

## [DEC-011] v3/M1: Obuna qoidalari
- Haqiqat manbai — `subscriptions`; `users.subscription_*` faqat tezkor ko'rsatish uchun nusxa (`syncUserPlan`). Entitlements keshi olib tashlandi (admin bergan obuna darhol, "5 soniya"dan ancha tez ochiladi).
- Bir xil tarif — joyida uzaytiriladi. **Yuqori tarif — qolgan KUNLAR yangi tarif muddatiga qo'shiladi** (TZ so'zma-so'z; avval narx bo'yicha proporsional hisob edi — murakkab va tushunarsiz). Past tarif — `scheduled` navbatga, joriy tugagach boshlanadi.
- Idempotentlik: buyurtma holati `UPDATE … WHERE status IN ('pending','pending_review')` bilan o'tadi va obuna shu tranzaksiyada beriladi; 10 ta "paid" = 1 ta obuna (test bor).
- AI kvotasi bitta SQL (`ON CONFLICT … WHERE count < limit`) bilan atomik; `requireAiQuota` handler 4xx/5xx bilan tugasa yoki ulanish uzilsa kvotani qaytaradi. Service (`createFromAi`) ham xuddi shunday.
- Cron (har 30 daqiqa): tugatish, navbatdagini faollashtirish, tugashiga 3 va 1 kun qolganda va tugagach Telegram xabar. Faqat davomi (navbatda) yo'q obunalar eslatiladi; uzaytirilsa belgilar tiklanadi.
- Eksport formatlari: Pro — txt/docx/xlsx, Master — + json. (PDF eksport TZ da yo'q, olib tashlandi.)

## [DEC-012] v3/M2: Admin panel
- Yangi marshrutlar `src/routes/admin.ts` da (zod + audit): tariflar (`GET/PUT /plans`, `POST /plans/:id/reset`), shaxsiy AI limiti (`users.ai_limit_override`, tarif limitidan ustun; `null` — tarifga qaytish), AI o'chirgich (`app_settings.ai_enabled`, web va bot uchun umumiy; o'chiq bo'lsa 503 `AI_DISABLED` va kvota sarflanmaydi), promo tahrirlash, ommaviy obuna (ID/@username/CSV, Telegram xabari bilan).
- **Tarif "Create" yo'q:** tarif ID lari (`free/start/pro/master`) tizimdagi darajalar bilan bog'liq, shuning uchun admin mavjud tariflarni tahrirlaydi/o'chiradi (`isActive=false`), yangi daraja qo'sha olmaydi. Bepul tarifning narxi/muddati/faolligi o'zgartirilmaydi.
- Promo: `percent/fixed` — buyurtma yaratishda narxdan ayriladi (minimal 1 000 so'm qoladi), ishlatilish to'lov MUVAFFAQIYATLI bo'lganda yoziladi; `free_days` — `/api/promos/redeem` orqali `activateSubscription(source=promo)`. Har foydalanuvchi har promokodni bir marta ishlatadi (`promo_redemptions`).
- Dashboard: faol obunalar endi har foydalanuvchi uchun BITTA (eng yuqori) tarif bo'yicha sanaladi (avval qator soni edi). Yangi foydalanuvchi, daromad (bugun/7/30 kun), AI sarfi, kutilayotgan chek/shikoyat qo'shildi.
- Ban: har so'rovda bazadan tekshiriladi (DEC-007), shu sababli eski token bilan ham darhol 403.

## [DEC-013] v3/M3: To'lovlar
- Provayder interfeysi `payments/providers.ts` (manual, payme, click, telegram); sozlanmagan provayder 503. Buyurtmani faqat server hodisasi "paid" qiladi (Click Complete, Payme PerformTransaction, Telegram successful_payment, admin tasdig'i). Barchasi `payments` jadvaliga yoziladi.
- Click: HAR so'rovda avval imzo (avval `error<0` imzosiz holatni o'zgartira olardi), `merchant_prepare_id` imzoga kiradi (fallback olib tashlandi), Complete faqat oldingi Prepare bilan, service_id tekshiriladi; qayta Complete -4 va obunani uzaytirmaydi.
- Payme: xato kodlari spetsifikatsiyaga (-31050 buyurtma yo'q, -31051 to'langan, -31099 band), xabarlar ru/uz/en; summa tiyinda; qaytarish (-2) buyurtmani `refunded` qiladi va obunani bekor qiladi.
- Telegram invoice: UZS, summa tiyinda, pre_checkout va successful_payment da qayta tekshiruv (egasi, valyuta, summa); `TELEGRAM_PAYMENT_TOKEN` kerak.
- Frontenddagi uydirma karta raqami va doim ko'rinadigan "demo" to'lov olib tashlandi.

## [DEC-014] v3/M4: Telegram bot (grammY)
- `src/bot/` — grammY. Production + https da **webhook** (`/api/telegram/webhook`, `secret_token` majburiy, rate-limitdan istisno), aks holda long-polling. Marshrut SPA/404 dan oldin sinxron ulanadi.
- **Eski ishlovchilar saqlandi** (`telegram-bot.ts`: admin buyruqlari, to'lov, login tasdiqlash, inline, deep-link): grammY ularga "fallback" sifatida o'tkazadi — xatti-harakat o'zgarmadi, regressiya xavfi kam. Eski qo'lda yozilgan polling sikli va "hujjat → darhol ommaviy test" yo'li olib tashlandi.
- Menyu faqat test mavzusida: ➕ 📚 ▶️ 💎 👤. Usta holati `bot_sessions` jadvalida (2 soat TTL): server qayta ishga tushsa ham yo'qolmaydi; `/cancel` va har qanday menyu tugmasi ustani to'xtatadi.
- Test yaratish web bilan bir xil `QuizCreationService`: `draftFrom{File,Text,Ai,Poll}` (qoralama, test yaratmaydi) + `publish` (nom, kategoriya, vaqt, ko'rinish; tarif max savol sonini qo'llaydi). Bot orqali yaratilgan test **standart bo'yicha yopiq** (`publish` default), foydalanuvchi ko'rinishni o'zi tanlaydi (avval hamma narsa darhol ommaviy bo'lardi).
- To'g'ri javobi aniqlanmagan savollar (`needsReview`) qoralamaga KIRMAYDI va hisobotda sanaladi — jimgina "A" olinmaydi. Quiz-poll: faqat `correct_option_id` ko'rinadigan (shaxsiy chatda forward qilingan) pollar.
- Chatda yechish: `sendPoll(type=quiz, is_anonymous=false)`; holat `bot_polls` da (poll_id → urinish/savol), natija `finalizeAttempt` orqali (web bilan bir xil ball/XP/tarix). Uzun savol (>300) alohida xabar, variantlar 100 belgiga qisqartiriladi. Telegram quiz-poll to'g'ri javobni klientga oldindan yubormaydi.
- `TELEGRAM_PAYMENT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_MODE` env ga qo'shildi.

## [DEC-015] v3/M5: Parser va AI
- Parser `shared/parser/` ga ko'chirildi (server, bot, klient bir xil kod); `src/lib/hemis-parser.ts` — re-export. **To'g'ri javobi aniqlanmagan savol `needsReview=true, correctAnswer=-1`** (avval jimgina 0/"A"); `parseHemisQuiz` (eski API) bunday savollarni tashlaydi. Hisobot: topildi / o'qildi (valid) / needs_review / ogohlantirishlar / `durationMs`.
- Qo'llab-quvvatlash: A–J lotin, А–Е kirill, lookalike (В≈B, С≈C) javob harflari, bir qatorda "A) x B) y", `*`/`#`/`(+)` belgilari, "Javob/Жавоб/Ответ/Kalit: X", izoh. 6 tadan ko'p variant — ogohlantirish bilan 6 ga qisqartiriladi. `.txt` UTF-8, buzilgan bo'lsa Windows-1251.
- `.docx`: `docx-extract.ts` OOXML ni o'zi o'qiydi (mammoth rangni yo'qotardi): qalin / to'yingan rang / highlight / tagiga chizilgan = to'g'ri javob; Word avtoraqamlash (numbering.xml); jadval (№|Savol|A|B|C|D|Javob yoki bitta katak). **Xavfsiz qoida:** savolning BARCHA variantlari bir xil ta'kidlangan bo'lsa (hammasi qalin) — belgi emas, e'tiborga olinmaydi. Qora rang belgi hisoblanmaydi. Zaxira: mammoth HTML.
- 150 savolli fayl (.txt va .docx) testda 5 soniyadan ancha tez o'qiladi.
- AI (`ai-generator.ts`): har savol zod bilan tekshiriladi (variant 2–6, javob diapazonda, takror savol/variant yo'q) — yaroqsizi tashlanadi; variantlar `crypto.randomInt` bilan aralashtiriladi ("Hammasi to'g'ri" turidagi variant bo'lsa aralashtirilmaydi); uzun matn 12 000 belgilik bo'laklarga bo'linadi (abzas chegarasida), savollar soni taqsimlanadi; matn ichidagi ko'rsatmalarga (prompt injection) amal qilmaslik tizim promptida. Bir bo'lak xato bersa qolganlari ishlatiladi.
- Fon vazifasi (`ai-jobs.ts`, `ai_jobs` jadvali): `POST /api/ai/jobs` → 202 + id, `GET /api/ai/jobs/:id` (faqat egasi). Kvota navbatga qo'yilganda atomik sarflanadi; xato / bo'sh natija / server qayta ishga tushishi → bir marta qaytariladi. Bir foydalanuvchiga 2 ta faol vazifa, serverda 2 ta parallel. Bot AI usuli ham shu orqali ishlaydi (webhook bloklanmaydi, tayyor bo'lgach xabar keladi). Vazifalar jarayon xotirasida — serverlar soni ko'paysa tashqi navbat (Redis) kerak bo'ladi.

## [DEC-016] v3/M6: Kutubxona va yechish
- **Ko'rinish haqiqat manbai — `visibility`** (private/unlisted/public). Migratsiya 008: eski `is_public=0` testlar ALTER default sababli `visibility='public'` bo'lib qolgan edi (yopiq test ommaviy qidiruvda chiqishi mumkin edi) — tuzatildi. Ommaviy qidiruv faqat `public` + `published`; `unlisted` faqat slug/havola bilan; LIKE belgilari (`%`, `_`) escape qilinadi.
- Yaratish yo'llari birlashtirildi: `POST /api/quizzes`, `/manual`, `/from-text`, `/from-file`, bot — hammasi `QuizCreationService.publish` orqali (zod, tarif `max_quizzes`/`max_questions` → 402). **Standart ko'rinish — yopiq.** `PATCH /api/quizzes/:id/settings` (nom, kategoriya, vaqt, ko'rinish) — faqat egasi va Editor (Pro) talab qilinmaydi: ulashish bepul. Veb ustasi uchun `POST /api/drafts/{file,text}` (test yaratmaydi, hisobot qaytaradi).
- Eski `forkQuiz/reportQuiz/deleteLibraryFolder` argument tartibini "taxmin qiladigan" hack lar olib tashlandi (strict `(userId, id)`): `deleteLibraryFolder` begona papkadagi elementlarni ko'chirib yuborishi mumkin edi; `saveQuizToLibrary` begona papka ID sini qabul qilib, papka nomini sizdirishi mumkin edi. Saqlash limiti endi tarif (`library_saves`) dan.
- Shikoyat: kirish shart; bir foydalanuvchi bir testga bitta ochiq shikoyat; egasi o'ziga qila olmaydi; test **5 ta TURLI foydalanuvchi** shikoyatidan keyin yashiriladi (avval bitta odam 5 marta bosib har qanday testni yashira olardi).
- Yechish: aralashtirish **serverda** (`shuffle:true` — tugallanmagan urinish o'chiriladi, savol tartibi `crypto.randomInt` bilan; avval klientda aralashtirilib, indekslar serverdagi bilan mos kelmay ball noto'g'ri bo'lardi). Variantlar aralashtirish AI yaratishda amalga oshiriladi, yechishda emas. Taymer: muddat + 30s grace; undan keyin faqat serverda oraliq saqlangan javoblar bilan baholanadi (`expired`).
- Mini App: `t.me/<bot>?startapp=<slug>` → klient `start_param` ni `/q/<slug>` ga yo'naltiradi (bir marta).

## [DEC-017] v3/M7: Veb va Mini App
- **Eksport** (`GET /api/quizzes/:id/export?format=`): txt (HEMIS — qayta import qilinadi), docx (to'g'ri javob qalin — parser qayta o'qiydi), xlsx (OOXML, jszip), json. Format tarif bo'yicha serverda (`requireExportFormat`): Pro — txt/docx/xlsx, Master — + json; aks holda 402 + paywall. **Faqat test egasi** eksport qila oladi (javoblar bilan to'liq test begonaga berilmaydi). Fayl nomi `Content-Disposition` da CRLF/maxsus belgilardan tozalanadi.
- **Flashcards — oraliq takrorlash** (Leitner, 6 quti: 10 daq, 1, 3, 7, 14, 30 kun; Qayta/Qiyin/Yaxshi/Oson). Jarayon serverda (`flashcard_progress`, foydalanuvchi×savol), qurilmalar orasida bir xil; kuniga 10 ta yangi karta; muddati o'tganlari birinchi. Flashcards javoblarni Pro foydalanuvchiga ko'rsatadi (o'rganish rejimi, yechish emas).
- **Editor avtosaqlash**: o'zgarishdan 1.5 s keyin, bir vaqtda bitta so'rov (navbatdagi o'zgarish tugagach yana saqlanadi), holat ko'rsatkichi, saqlanmagan bo'lsa yopishdan ogohlantirish. **Tuzatilgan xato:** Editor har saqlashda `isPublic: 1` yuborib, yopiq testni OMMAVIY qilib qo'yardi.
- **/create veb ustasi** botnikiga o'xshash: Manba (fayl/matn/AI/qo'lda) → Tekshirish (tahrirlash, hisobot) → Sozlamalar (nom, kategoriya, vaqt, ko'rinish) → Nashr. Server: `/api/drafts/*` (yaratmaydi) + `POST /api/quizzes`. AI — fon vazifasi + polling.
- **i18n uz/ru**: `lib/i18n.tsx` (til: saqlangan → Telegram `language_code` → brauzer). Qamrov: navigatsiya, Landing (hero/qadamlar), /create ustasi, Flashcards, Editor, toast; test sinovi uz/ru kalitlari va {o'rinbosar} mosligini tekshiradi. Qolgan sahifalar (Admin, Pricing, Profile, huquqiy sahifalar) hozircha faqat o'zbekcha — keyingi iteratsiya.
- **Toast** (`alert` yo'q; test src ni skanerlab buni kafolatlaydi). **Mini App**: `themeParams` → `--tg-*` CSS o'zgaruvchilar (faqat `#hex` qabul qilinadi — CSS in'ektsiya yo'q), BackButton (bosh sahifadan boshqa joyda, handler tozalanadi), MainButton (/create bosqich amali), haptic, yopishni tasdiqlash (Quiz), `startapp` yo'naltirish.

## [DEC-018] v3: yakuniy tekshiruvda topilgan xatolar (production bundle smoke testi)
- `dist/server.js` ichida `__dirname` allaqachon `dist/` — frontend `dist/dist` dan qidirilib, **productionda sayt umuman berilmasdi** (404). Tuzatildi.
- `aiLimiter` kaliti `req.ip` ni IPv6-xavfsiz `ipKeyGenerator` siz ishlatardi (express-rate-limit ogohlantirishi: IPv6 foydalanuvchi limitni aylanib o'tishi mumkin). Tuzatildi.
- CSP `frame-ancestors 'self'` Telegram Web (iframe) da Mini App ni bloklardi — `web.telegram.org` ga ruxsat berildi; X-Frame-Options CSP bilan almashtirildi.
- Dockerfile: root bo'lmagan `node` foydalanuvchi, `DATA_DIR`, HEALTHCHECK.
- Production smoke: dev `.env` (`ENABLE_DEMO_AUTH=true`) bilan server **ishga tushmadi** (fail-fast to'g'ri ishladi); to'g'ri env bilan: SPA 200, `/.env` va `/data/*.db` faqat index.html (fayl sizmaydi), demo kirish 404, noma'lum `/api` 404 JSON.

## [DEC-019] v4/F0: Production blokerlari
- **F0.1 / F0.2** DEC-018 da tuzatilgan edi; mantiq `src/lib/spa.ts` ga ko'chirildi va test bilan qoplandi. Qo'shimcha topilma: `express.static(dist)` **server bundle'ini (`dist/server.js`) ochiq berardi** — endi `server.js`/`extract.worker.js` so'ralsa index.html qaytadi. Yo'q `/assets/*` → 404 (HTML ni JS deb yuklab oq ekran bo'lmasin); `/assets/*` → `immutable` kesh, index.html → `no-cache`.
- **F0.3** `TRUST_PROXY` (default `1`). Proksisiz ochiq serverda `0` qilinishi shart, aks holda `X-Forwarded-For` bilan limit aylanib o'tiladi.
- **F0.4** Backup `VACUUM INTO` bilan (bitta mustaqil fayl, WAL'dagi commit'lar kiradi); `integrity_check` nusxaning o'zida, buzilgan nusxa o'chiriladi. Standart yo'l endi `DATA_DIR` ga bog'liq.
- **F0.5** JSON fallback DEC-010 da butunlay olib tashlangan (TZ talabidan qattiqroq: dev/testda ham yo'q). Qo'shimcha: `startServer()` xatosi endi `catch` → `exit(1)`; aks holda F0.9 dagi `unhandledRejection` handler ishga tushmagan serverni jim "tirik" qoldirardi.
- **F0.6** `GET /api/health` → `{ok, db, uptime, version, memoryMB, parse}`; DB javob bermasa 503. Rate-limitdan tashqarida. Docker HEALTHCHECK shunga o'tkazildi.
- **F0.7** `MAX_UPLOAD_MB` (default 5, web+bot; **xatti-harakat o'zgardi: avval 15 MB**, `m4-bot` testidagi "15 MB" matni tekshiruvi konfiguratsiyaga bog'landi — test maqsadi (katta fayl rad etiladi) saqlangan). Katta fayl → 413 o'zbekcha xabar. pdf-parse/mammoth/OOXML `worker_threads` da (`src/lib/worker-pool.ts`, bog'liqliksiz): `PARSE_CONCURRENCY` (1–2), navbat `PARSE_QUEUE_MAX` → to'lsa 429, `PARSE_TIMEOUT_MS` (20 s) → worker o'ldiriladi, 422. Worker heap'i 192 MB bilan cheklangan; bo'sh worker 60 s dan keyin yopiladi. Magic-bytes asosiy oqimda. `server.ts` dagi takroriy `extractTextFromFile` olib tashlandi — hamma joy `QuizCreationService` → `file-parse.ts`. Build ikkinchi entry `dist/extract.worker.js` chiqaradi.
- **F0.8** `src/lib/shutdown.ts`: SIGTERM/SIGINT → cron + bot polling to'xtaydi → HTTP yangi ulanish olmaydi, jarayondagi so'rovlar tugaydi → worker'lar → DB (`wal_checkpoint(TRUNCATE)` + close) → exit 0; 10 s da tugamasa exit 1. Yarim qolgan AI vazifalarini keyingi ishga tushishda `recoverAiJobs` qaytaradi (mavjud).
- **F0.9** `unhandledRejection` loglanadi, jarayon yiqilmaydi. `uncaughtException` ataylab ushlanmaydi (holat buzilgan bo'lishi mumkin — jarayon yiqilib, systemd qayta ishga tushiradi).
- **Testlar:** `npx tsx --test tests/*.test.ts` (CLAUDE.md dagi buyruq) barcha fayllarga bitta `data/` bazani beradi va 26 ta test bekor bo'ladi (bu v3 da ham shunday edi). To'g'ri buyruq `npm test` — har fayl uchun alohida `DATA_DIR`.

## [DEC-020] v5/F0: buzuq joylar
- **Urinish tartibi.** `question_order` = `[{id, perm}]` (TZ F0.1). Mantiq bitta joyda: `src/lib/question-order.ts` (`resolveOrder`), undan baholash, `/answer`, natija, bot va davom ettirish foydalanadi. Eski sonlar massivi ham o'qiladi. DEC-016 dagi "variantlar yechishda aralashmaydi" qoidasi bekor. `question_order` klientga chiqmaydi: ko'p faylda to'g'ri javob asl 1-variant bo'ladi, `perm` uni oshkor qilardi.
- **`restart: true`** (`POST /api/attempts`): tugallanmagan urinish o'rniga yangisi boshlanadi. Rejim almashtirish shuni ishlatadi, avval "O'rganish" eski imtihonga qaytib ketardi.
- **XP.** `POST /api/attempts` dagi eski `answersGiven` yo'li olib tashlandi: har chaqiriqda XP berardi. Haqiqiy qayta yechish (boshlash, yakunlash) hali ham XP beradi, bu o'yin qoidasi, egasi hal qiladi.
- **`wrong_only`** serverda tekshiriladi: bepul tarifda 402. Tekshiruv tartibi: avval egalik (403), keyin tarif (402).
- **To'lov.** `pay_demo_` tugmasini yashirish yetarli emas edi: `callback_data`ni qo'lda yuborsa bo'ladi. Endi rejim (dev va `ENABLE_DEMO_AUTH`) hamda buyurtma egasi ishlovchining o'zida tekshiriladi. Chek nomi `randomUUID`, `DATA_DIR/proofs` da, faqat egasi va adminga ochiq (begonaga 404). Tekshiruvdagi buyurtmaga ikkinchi chek 409.
- **Kirish.** `auth_tokens.start_code` (migratsiya 10) havola va tugmalarda ishlatiladi. `GET /api/auth/check-login-code` faqat holatni aytadi, sessiya faqat `POST` + `secret` bilan bir marta beriladi.
- **Login vidjeti** `data-auth-url` bilan ishlaydi: `data-onauth` `eval` talab qiladi, CSP esa uni to'sadi. Natija `/login#tg?…` da keladi, `#` qismi serverga va loglarga tushmaydi. Telegram bu vidjetni eskirgan deb belgilagan, o'rniga OIDC (BotFather'dan Client ID/Secret) taklif qiladi.
- **Telegram Web.** Iframe'da cookie bormaydi, shuning uchun sessiya `initData` bilan yangilanadi, cookie faqat zaxira.
- **Limitlar** TZ jadvali bo'yicha. `check-login-code`: "daqiqada 60" 3 daqiqalik oynada 180 qilib qo'yildi. Tezlik bir xil, lekin F0.9 testi 120 so'rovni ketma-ket yuboradi. Promokod limiti (soatiga 20) IP'dan `uid`ga o'tdi.
- **Production tekshiruvi** (F0.10 testi bot tokenisiz ishga tushishni talab qiladi). Bot tokeni yoki admin ID yo'q bo'lsa, server `[DIQQAT]` yozib ishlaydi, bot va Telegram orqali kirish o'chiq. JWT kalitlari majburiy. `http` manzil faqat `localhost`, `127.x`, `[::1]` uchun.
- **Env nomlari.** Asosiy nomlar: `PAYME_SECRET_KEY`, `MANUAL_PAYMENT_CARD_NUMBER`. `PAYME_KEY` va `MANUAL_PAYMENT_CARD` eski `.env` uchun o'qiladi. Kod va `.env.example` mosligi `m11` testida.
- **`PARSE_QUEUE_MAX`** standarti 4 dan 10 ga o'tdi (F0.20).
- **O'zgargan testlar.** `m10-regressions`: (1) test admini bazada ham admin (rol tokendan emas, bazadan olinadi), (2) Windows'da papkani o'chirish `EBUSY` bo'lsa qayta uriniladi. `m6-library-http`: variantlar ham aralashgani uchun javob o'rni matn bo'yicha topiladi, `retry_wrong` dan oldin 402 tekshiriladi va Pro beriladi. Mavjud tekshiruvlar (assert) o'zgarmagan.
- **`npm test`** endi bir vaqtda ko'pi bilan 5 ta faylni yuritadi: hammasi birdan ishga tushganda test serverlari vaqtida javob bermay qolardi.

## [DEC-021] v5/F1: bot, mehmon rejimi, matnlar
- **Navbat** (`src/bot/update-queue.ts`). Har chat uchun alohida navbat, bir vaqtda 8 tagacha chat, 500 ta kutayotgan xabar. `pre_checkout_query` navbatsiz ishlaydi: Telegram javobni 10 soniya kutadi. Inline so'rov alohida kalitda, chatdagi faylni kutmaydi. Server to'xtaganda boshlangan ishlar 5 soniyagacha kutiladi.
- **Ommaviy xabar** (`src/services/broadcast.ts`). Bot va admin panel bitta xizmatdan foydalanadi. Sekundiga 25 ta, 429 da hammasi `retry_after` gacha to'xtaydi, 403 da `users.bot_blocked_at` yoziladi va botga yana yozganda olinadi. Bir vaqtda bitta xabarnoma. Javobi kelmagan yoki server o'chganda qolgan xabar **qayta yuborilmaydi**: ikki marta borgandan ko'ra bormagani yaxshi. `POST /api/admin/broadcasts` endi 202 qaytaradi, natija tarixda.
- **8 belgili so'z va soxta to'lov raqamlari** kodda avvalroq yo'qolgan edi, qaytib kelmasligi uchun test yozildi.
- **Tugmalar** (`src/bot/buttons.ts`). `t.me/<bot>/<app>` uchun ixtiyoriy `TELEGRAM_MINI_APP_NAME`. Bo'sh bo'lsa `t.me/<bot>?startapp=…` (asosiy Mini App). `startapp`: `<slug>`, `quiz_<id>`, `review_<id>`. `localhost` manzilda tugma chiqmaydi, chunki Telegram bunday xabarni butunlay rad etadi.
- **To'lov usuli yo'q bo'lsa** bot buyurtma ochmaydi. Avval odam to'lay olmaydigan buyurtma qolib ketardi.
- **Noaniq savollar** (migratsiya 11). Bazada `correct_answer = -1`, `needs_review = 1`. Urinish, kartochka, eksport, nusxa olish va chatda yechishga kirmaydi, `total_questions` ga qo'shilmaydi. Ikkita belgi, ikki xil "Javob:" qatori va "Javob: A, C" ham noaniq. Hamma savoli noaniq fayl endi AI'ga emas, belgilashga ketadi.
- **`PATCH …/answer`** faqat noaniq deb topilgan savolga ishlaydi (qolganiga 404). Aks holda u pullik muharrirni chetlab o'tish yo'li bo'lardi. Belgilangan javobni qayta o'zgartirish mumkin.
- **Ko'rinish (E1).** Fayl, matn, AI va qo'lda yaratilgan yangi test `unlisted`. Mavjud testlar o'zgarmadi. Savoli yo'q (hammasi belgilanmagan) test kutubxona ro'yxatida chiqmaydi.
- **Mehmon.** `/login?next=…` faqat ichki manzilni qabul qiladi. Tarif tanlagan mehmon kirgach `/pricing?plan=…` ga qaytadi, parametr darhol olib tashlanadi, sahifa yangilansa buyurtma takrorlanmaydi.
- **SEO** (`src/lib/seo.ts`). Havola orqali ochiladigan test ulashilganda nomi ko'rinadi, lekin `noindex` va sitemap'da yo'q. Yopiq testning nomi chiqmaydi. Manzil faqat `APP_URL` dan (E5).
- **Narx va limit** sahifalarda `/api/pricing/plans` dan, botda tarif jadvalidan olinadi. Interfeysda son yozilmagan, buni `m11-bot-and-guest` tekshiradi.
- **E4 bo'yicha ziddiyat.** TZ `max_quizzes`, `max_questions`, `library_saves` "tekshirilmaydi" deydi, kod esa ularni tekshiradi (`m6-library-http` testi ham bor). Limitni o'zgartirish egasi ruxsatini talab qilgani uchun kod o'zgarmadi, matnlarda va'da qilinmaydi. Egasi hal qiladi.
- **O'zgargan testlar** (talab ataylab o'zgargan): `m6-library-http` standart ko'rinish `private` o'rniga `unlisted` (E1); `m9-release` kutubxona testida `visibility: 'public'` ochiq yoziladi (E1); `m4-bot` AI xatosida xom matn o'rniga sodda gap kutiladi (F1.5).

## [DEC-022] v5/F2: AI xarajati
- **Bitta modul.** Gemini faqat `src/services/ai.service.ts` da chaqiriladi, buni `m12-ai-cost` tekshiradi. `aiClient` avvalgidek `ai-generator.ts` dan ham import qilinadi.
- **Model.** Default `gemini-2.5-flash-lite` (TZ). 2026-12-24 da rasmiy hujjatdan tekshirildi: model barqaror, o'chirish sanasi yo'q, 1 mln token $0.10 kirish, $0.40 chiqish. Lekin Google 2.5 modellarni faqat ularni avval ishlatgan loyihalarga ochadi. Yangi loyihada 404 chiqsa, `GEMINI_MODEL=gemini-3.5-flash-lite` ($0.30 / $2.50). Boshqa modelga avtomatik o'tish yozilmadi: u xarajatni egasidan so'ramay oshirardi.
- **Eski kod** `gemini-2.5-flash` ni so'rardi. Google uni 2026-12-01 dan `gemini-3.5-flash-lite` ga yo'naltiradi. Shuning uchun narx so'ralgan emas, javob bergan model (`modelVersion`) bo'yicha hisoblanadi.
- **Fikrlash.** 2.5 da `thinkingBudget: 0`, 3.x da `thinkingLevel`: noto'g'ri maydon xato qaytaradi. Har model uchun narx va shu maydon modul ichidagi jadvalda. Jadvalda yo'q model eng qimmat narxda sanaladi, admin panelda ogohlantirish chiqadi.
- **Chiqish chegarasi** `1024 + savol soni × 300` token. Chegarada kesilgan javobdan to'liq yozilgan savollar olinadi: ular uchun pul to'langan.
- **Hisob.** `ai_usage` ga har javob yoziladi, buzuq javob ham (Google uni ham hisoblaydi). Xato (4xx, 5xx) yozilmaydi. Qayta urinish bitta, 400/403/404 da yo'q.
- **Budjet.** Chaqiruvdan oldin uning eng katta narxi band qilinadi, parallel so'rovlar ham budjetdan oshmaydi. Kun Toshkent vaqti bilan almashadi. Talabaning kunlik limiti esa avvalgidek UTC bo'yicha (05:00 da) yangilanadi. Adminga xabar kuniga bir marta (`app_settings.ai_budget_alert_day`), server qayta ishga tushsa ham. `AI_DAILY_BUDGET_USD=0`: AI o'chiq, xabarsiz.
- **Budjet tugaganda** AI yo'llari 503 `AI_BUDGET` beradi, talabaning limiti yechilmaydi.
- **Fayl keshi** (`file_cache`, migratsiya 12). Kalit: SHA-256, `PARSER_VERSION` va AI uchun `AI_PROMPT_VERSION`. **O'qish qoidasi o'zgarsa, `shared/parser/hemis-parser.ts` dagi versiyani oshiring.** Keshda foydalanuvchi, fayl nomi va tuzatish yo'q. Javobda "keshdan" degan belgi ham yo'q: aks holda boshqa birov shu faylni yuklaganini bilib bo'lardi.
- **Kesh va limit.** Keshdan kelgan AI savollari ham talabaning kunlik limitidan sanaladi (tarif o'zgarmadi), lekin budjet tugaganda ham beriladi. Bir bo'lagi xato bilan tushib qolgan natija keshlanmaydi.
- **Mehmon** fayli keshga yozilmaydi: kirmasdan diskni to'ldirib bo'lmasin. Tayyor keshdan foydalanadi.
- **Kesh hajmi.** Bitta natija 512 KB, jami 200 MB. To'lsa yangi fayl keshlanmaydi. Eskisini o'chirish v6/F7 da, egasining ruxsati bilan qo'shildi (DEC-040).
- **Kesh xatosi** (baza band, disk to'la) faylni o'qishga xalaqit bermaydi.
- **Fayldan AI testi.** Savollar soni matn hajmiga qarab 5 dan 50 gacha (avval ko'rsatmada 60 gacha edi). Javob endi boshqa AI yo'llaridagi kabi tekshiriladi, takrorlar tashlanadi, variantlar aralashtiriladi.
- **Testlar.** Mavjud testlar o'zgarmadi. `tests/helpers/private-db.ts`: `m12` jadvallarni tozalaydi, shuning uchun `DATA_DIR` berilmasa ham `./data` ga tegmaydi.

## [DEC-023] v5/F3: serverga chiqarish
- **Chiqarish faqat qo'lda** (`workflow_dispatch`), faqat `main` dan va CI'dan keyin. Har push'da o'zi chiqmaydi: imtihon paytida sayt qayta yonib qolmasin.
- **Tartib.** GitHub `dist/` va `package*.json` ni yuboradi. Serverda `quizgen-release` paketlarni o'rnatadi, bazadan nusxa oladi, `current` havolasini almashtiradi va `/api/health` ni 40 soniyagacha kutadi. Javob bo'lmasa yoki jarayon uch marta yiqilsa, eski versiya o'zi qaytadi. Paketlar past ustunlikda o'rnatiladi (`CPUWeight=10`): protsessor bitta, sayt sekinlashmasin. Ishlab turgani, oldingisi va eng yangi uchtasi saqlanadi.
- **Baza orqaga qaytarilmaydi:** migratsiya faqat ustun va jadval qo'shadi, eski kod yangi bazada ishlayveradi.
- **Huquqlar.** Sayt `quizgen` nomidan ishlaydi va faqat `/var/lib/quizgen` ga yoza oladi. GitHub `deploy` nomidan kiradi, unga bitta `sudo` buyrug'i ochiq: `quizgen-release`. `.env` va bazani o'qiy olmaydi. Kod fayllari root'niki. Paketlarning o'rnatish skriptlari ishlatilmaydi (`--ignore-scripts`).
- **GitHub'dagi log ochiq bo'lishi mumkin**, shuning uchun reliz skripti server logini ham, `.env` ni ham chiqarmaydi, faqat qaysi buyruq bilan ko'rishni aytadi.
- **Sozlamalar** `/etc/quizgen/.env` da, versiya papkasidan tashqarida (`DOTENV_CONFIG_PATH`). `setup.sh` bor faylni o'zgartirmaydi, yetishmagan nomlarni aytadi.
- **Zaxira** (`scripts/nightly-backup.ts`). Alohida qisqa jarayon, 03:30 Toshkent. Siqilgan nusxa qayta ochib tekshiriladi. Telegram bot 50 MB gacha fayl qabul qiladi, kattasi 45 MB dan bo'linadi. Kanalga bormasa ham nusxa serverda qoladi, adminga xabar boradi. 14 kundan eski **zaxira nusxalari** o'chiriladi (TZ).
- **Zaxirada nima yo'q:** chek rasmlari (`proofs/`). Zaxira faylida hamma foydalanuvchi va to'lov ma'lumoti bor, kanal yopiq bo'lishi shart. `BACKUP_CHAT_ID` bo'sh bo'lsa, nusxa faqat serverda turadi: buni `setup.sh` va zaxira logi aytadi.
- **nginx.** Ubuntu 24.04 da 1.24, u faqat `listen 443 ssl http2;` shaklini biladi. `X-Forwarded-For` ga mijoz yuborgan qiymat qo'shilmaydi, faqat haqiqiy IP: aks holda so'rovlar limitini aylanib o'tib bo'lardi. `/assets/` Node'siz diskdan beriladi, yangi versiyadan keyin eski sahifa so'ragan fayl `previous` dan olinadi.
- **Loglar.** Sayt logi journald'da (200 MB gacha), nginx logini Ubuntu'ning o'z `logrotate` qoidasi aylantiradi.
- **SSH paroli** avtomatik o'chirilmaydi: kalit sozlanmagan bo'lsa, egasi serverga kira olmay qolardi. Qo'lda o'chirish RUNBOOK 8-bo'limda.
- **Paketlar.** `@tailwindcss/vite` va `@vitejs/plugin-react` `devDependencies` ga o'tdi, `vite` faqat dev rejimida yuklanadi. Serverga 191 ta paket o'rnatiladi, qurish vositalari bormaydi. Yangi paket qo'shilmadi, versiyalar o'zgarmadi.
- **Topilgan teshik.** `/server%2ejs`, `//server.js` kabi manzillar server kodini ochib berardi (ichida kalit yo'q). `src/lib/spa.ts` endi manzilni ochib tekshiradi, `m13-deploy` da testi bor.
- **Kompyuterda yig'ilgan build** `.env` dagi `NODE_ENV=development` ni olib, React'ning ishlab chiqish variantini chiqarardi (231 KB, demo tugmasi bilan). `vite.config.ts` da `envDir: false`: build `.env` ni o'qimaydi. Hajm tekshiruvi ham buni ushlaydi.
- **CI topgan xato.** Audit log faqat `created_at` (sekund aniqligida) bo'yicha tartiblanardi: bir sekundda ko'p amal yozilsa, eng yangisi ro'yxat oxiriga tushardi. Endi `rowid` ham hisobga olinadi. Sekin kompyuterda ko'rinmagan, GitHub'da ikki marta takrorlandi.
- **Bundle chegarasi** hozir 165 KB gzip (haqiqatda 156 KB). TZ'dagi 110 KB F4 vazifasi, chegara o'shanda tushiriladi (`scripts/bundle-size.mjs`).
- **Yangilanish paytida** (2-3 soniya) sahifa ochgan odam o'zi yangilanadigan sahifani, API so'rovi 503 JSON ni ko'radi.
- **Qanday sinaldi.** Ubuntu 24.04 konteyneri (systemd, 1 CPU, 1 GB), sertifikat Pebble'dan (Let's Encrypt'ning sinov serveri), Telegram o'rnida mahalliy soxta server. Tekshirildi: `setup.sh` ni qayta-qayta yurgizish, reliz, yiqiladigan va osilib qoladigan versiyadan qaytish, `rollback`, 60 MB bazaning zaxirasi va tiklanishi, qayta yonish, SIGTERM.
- **Nima sinalmadi:** 2 GB swap yaratish (konteynerda bo'lmaydi), haqiqiy domen va Let's Encrypt, sertifikatning uzaytirilishi, `deploy.yml` (faqat `ci.yml` GitHub'da yurdi), haqiqiy Telegram kanaliga yuborish.

## [DEC-024] v5/F4: dizayn poydevori
- **Tartib.** TZ F4 ni F3 serverda tekshirilgandan keyin boshlashni aytadi. Egasi server sinovini keyinga qoldirib, F4 ni boshlashni aytdi (2026-12-24). F3 ning server sinovi ochiq turibdi.
- **Chegara.** F4 da hamma sahifa yangi rang, shrift va skrollga o'tdi, joylashuvi deyarli o'zgarmadi. Ekranlarni PNG bo'yicha qayta chizish F5 da, `src/tma/` F6 da, bot matnidagi emoji F7 da.
- **Tokenlar** `src/index.css` da, manba `docs/design/tokens.css`. Komponentlarda hex ham, Tailwind palitrasi ham yo'q, buni `m14-design` tekshiradi. Papka ranglari (`src/lib/folder-colors.ts`) bundan mustasno: ular bazada saqlanadigan foydalanuvchi tanlovi.
- **Qo'shilgan token** `red-solid` (`#c8372d`): qorong'i mavzuda oq matn `red-line` ustida o'qilmasdi (kontrast 3.2).
- **Qorong'i mavzu** saytda yoqilmaydi, faqat Mini App va `/ui` da. Mini App ranglari Telegram'dan olinadi. Eski Telegram ba'zi ranglarni yubormaydi, qorong'ida ularning zaxirasi ham qorong'i mavzudan olinadi.
- **Pastki menyu** yozuvi 12px (prototipdagidek). Qolgan joyda eng kichik matn 14px.
- **Shriftlar** `@fontsource-variable` dan, alohida woff2 fayl bo'lib beriladi: CSS ichiga yozilsa, brauzer kerak bo'lmagan alifbolarni ham yuklab olardi. Kirill qismi faqat kirill matn chiqqanda yuklanadi.
- **`motion` paketi olib tashlandi:** hech qayerda ishlatilmasdi.
- **Bundle.** Hisob Vite manifestidan olinadi (`scripts/check-bundle.ts`, eski `bundle-size.mjs` o'rniga): kirish fayli, landing va ular import qiladigan bo'laklar. Chegara 110 KB JS, 20 KB CSS. Oshsa CI to'xtaydi.
- **Eskirgan sahifa fayli.** Yangi versiya chiqqanda ochiq turgan sahifa eski faylni so'rashi mumkin. `lazyPage` saytni bir marta o'zi yangilaydi (daqiqada bittadan ko'p emas), bo'lmasa "Sahifa yuklanmadi" ekrani chiqadi.
- **`/ui`** faqat `npm run dev` da ochiladi (`/ui?theme=dark` qorong'i mavzu). Production bundle'da yo'qligini `m14-design` tekshiradi.
- **`src/jsx.d.ts`.** `@types/react` o'rnatilmagan, shuning uchun `key` va `children` turlari shu faylda e'lon qilingan. Yangi paket qo'shilmadi.
- **Topilgan xatolar.** Ommaviy test reytingi serverdan kelmaydigan maydonlarni o'qirdi: o'rin o'rnida "#undefined" chiqib, ism ko'rinmasdi. `/.vite/manifest.json` tashqariga berilardi (ichida faqat fayl nomlari), `spa.ts` da yopildi. Baland oynalar past ekranda kesilib qolardi, endi ichida suriladi.
- **O'zgargan test** (talab ataylab o'zgargan): `m7-client` mavzu testi `data-tg-scheme` va qotirilgan `#0c121e` sarlavha rangini kutardi. V5 `data-theme` va Telegram mavzusining o'z rangini talab qiladi. Bu belgilar faqat Telegram ichida (`initData` bor bo'lsa) qo'yiladi, shuning uchun test namunasiga `initData` qo'shildi. Qolgan tekshiruvlari o'zgarmadi.
- **F5 ga qoldi.** Eski ekranlardagi 44px dan kichik tugmalar (kutubxona kartasi, muharrir, admin, pastki havolalar): joylashuv bilan birga o'zgaradi. Yangi komponentlar va menyularda hammasi 44px dan katta.
- **Qanday sinaldi.** Chrome'da 19 sahifa 360, 390, 768 va 1440 px da, oynalar va holatlar ikkala mavzuda: yon toshish, kontrast, emoji, konsol xatolari. Klaviatura, fokus, skrollni eslab qolish va eskirgan fayl alohida tekshirildi. Haqiqiy telefon va haqiqiy Telegram ichida ko'rilmadi.

## [DEC-025] v5/F5: sayt ekranlari
- **Chipta raqami** (`quizzes.ticket_no`, migratsiya 13). Egasi bo'yicha 1, 2, 3…, `INSERT` ning o'zida beriladi. Test o'chirilsa, raqami qayta ishlatilmaydi, faqat eng oxirgisi bundan mustasno. Birovning testida raqam ko'rsatilmaydi.
- **Xatolarim** (`user_mistakes`, `src/lib/mistakes.ts`). TZ so'zma-so'z olindi: xato javob ochadi, faqat "Xatolarim" mashqida to'g'ri topish yopadi. Javobsiz qolgan savol xato emas. Oddiy imtihonda keyin to'g'ri topish xatoni yopmaydi. Hamma testdagi xatolarni birga yechish `/mistakes` da.
- **Til.** Interfeys faqat o'zbekcha, rus tiliga almashtirish tugmasi olib tashlandi: yarmi tarjima qilinmagan edi, TZ matnni o'zbekcha talab qiladi. `src/lib/i18n.tsx` qoldi: uni `m7-client` tekshiradi, menyu ham undan foydalanadi.
- **Kabinet telefonda** prototipdagi alohida yorliqlar o'rniga saytning umumiy pastki menyusini ishlatadi: ikkita menyu ustma-ust chiqmasin.
- **Tariflar.** Jadvaldagi hamma son `/api/pricing/plans` dan. Prototipda yo'q qatorlar ham bor: testdagi savollar soni, eksport turlari. Ular server qo'yadigan haqiqiy chegara, foydalanuvchi to'lovdan oldin ko'rishi kerak.
- **Buyurtma** faqat to'lov tugmasi bosilganda yaratiladi. Avval oyna ochilishining o'zi to'lanmagan buyurtma qoldirardi. Click/Payme'dan qaytganda holat ko'rsatiladi, buyurtmalar profildagi "To'lovlarim" da.
- **Yangi test.** Fayl tanlansa, darhol saqlanadi va tekshirish sahifasi ochiladi. "Avval ko'rib chiqaman" belgilansa, saqlashdan oldin tahrirlash mumkin.
- **Kartochkalar.** Prototipdagi ko'rinish, baholar to'rtta: server jadvali to'rttasini biladi. Baho fonda yuboriladi, internet uzilsa qurilmada kutadi.
- **Muharrir saqlashi** bitta tranzaksiyada. Avval hamma savol o'chirilib, tartib raqamidan yasalgan ID bilan qayta yozilardi: savol qo'shib, boshqasini o'chirgach ID takrorlanib, savollar yo'qolishi mumkin edi. Endi mavjud savol ID si bo'yicha yangilanadi, yangisi tasodifiy ID oladi.
- **Telegram SDK** faqat Telegram ichida yuklanadi (`index.html`), `main.tsx` uni 8 soniyagacha kutadi. Avval `telegram.org` har bir sahifani to'sib turardi: u sekin yoki yopiq joyda sayt ham ochilmasdi.
- **Uzun ro'yxat.** Muharrirda savollar 8 tadan bo'lib chiziladi: yuzlab savol birdan chizilsa, telefon qotib qolardi.
- **Huquqiy matnlar.** "24/7" va o'ylab topilgan buyurtma raqami olib tashlandi. Oferta 3.3 va Maxfiylik 2-bo'lim to'lov ma'lumoti saqlanmaydi deydi, karta orqali to'lovda esa chek rasmi saqlanadi. Bu gapni egasi hal qiladi.
- **Playwright** (`@playwright/test`, faqat dev, TZ ruxsat bergan). `npm run e2e`: production build, vaqtinchalik baza, kompyuterdagi Chrome, tashqi manzillar yopiq. 390, 768 va 1440 px da fayl yuklash, tekshirish, yechish, natija va xatolar. Kirish oqimi unda yo'q, uni `m0` va `m11` tekshiradi. CI'da testlardan oldin yuradi.
- **Topilgan va tuzatilgan xatolar.** Yechilgan testni o'chirib bo'lmasdi (500). Ommaviy javoblarda muallifning Telegram ID si chiqardi. Reytingda bir odam bir necha marta va qayta yechish natijasi bilan chiqardi. "Yechilgan" soniga tugamagan urinish ham kirardi. Tutuq belgisining boshqa ko'rinishi qidiruvni buzardi. Papkaga test qo'shish tugmasi yo'q edi. Tarix tugamagan urinishni "0%" deb ko'rsatardi. Uzilgan ketma-ket kunlar profilda qolib ketardi.
- **Sinov xatosi.** 2026-12-24 da uchta test fayli `DATA_DIR` siz yurgizilib, sinov yozuvlari mahalliy `data/quizgen.db` ga tushdi. Haqiqiy yozuvlar o'zgarmadi, sinov yozuvlari egasining ruxsati bilan o'chirildi (2026-12-25). Bazaga tegadigan 19 ta test faylining birinchi importi endi `tests/helpers/private-db.ts`. `m9-release` dagi zaxira testi `./data` yo'lini qo'lda yozgan edi: `npm test` da ham haqiqiy bazadan nusxa olib, 7 kundan eski nusxalarni o'chirardi. Endi yo'l `DATA_DIR` dan olinadi, tekshiruvlari o'zgarmadi.
- **Qanday sinaldi.** Har ekran Chrome'da 390, 768 va 1440 px da prototip bilan solishtirildi: yon skroll, kontrast, konsol xatolari, bo'sh va xato holatlar. Lighthouse natijasi PROGRESS'da. Haqiqiy telefon, haqiqiy to'lov va kalitli Gemini bilan sinalmadi.

## [DEC-026] v5/F6: Mini App
- **Bitta kirish joyi.** `window.Telegram.WebApp` faqat `src/tma/sdk.ts` da, eski Telegram'da yo'q imkoniyat `supports('8.0')` bilan tekshiriladi. Turlar shu faylda qo'lda yozildi: TZ ruxsat bergan `@twa-dev/types` o'rniga bizga kerakli 25 ta maydon yetarli bo'ldi. Eski `telegram-tma.ts` va `tma-hooks.ts` o'chirildi.
- **Tugmalar navbati** (`src/tma/buttons.ts`). MainButton butun ilovada bitta, uni esa sahifa ham, oyna ham ishlatadi. Har tugmaning navbati bor: qobiq, sahifa, oyna. Telegram'ga bitta ishlovchi ulanadi, tugma kerak bo'lmay qolganda `offClick` va `hide` chaqiriladi. Oyna ochiq turganda sahifaning tugmalari yashirinadi, "Orqaga" oynani yopadi.
- **Sessiya faqat `initData` dan.** Mini App'da cookie ham, saqlangan token ham ishlatilmaydi: bitta telefonda ikki Telegram hisobi bo'lsa, ular boshqa odamniki bo'lib chiqadi. Internet yo'qligi "muddat tugadi" deb ko'rsatilmaydi: ular alohida ekran.
- **Pastki menyu** TZ aytgan test, kartochka va tekshirishdan tashqari natija, tarif va yangi test sahifasida ham yashirinadi: u yerda MainButton turadi, dizaynda (06) ham bitta panel. Bu sahifalardan "Orqaga" bilan chiqiladi.
- **Fayl tanlash MainButton'da emas.** Brauzer fayl oynasini faqat sahifadagi haqiqiy bosishda ochadi, Telegram tugmasi esa xabar yuboradi. Fayl tugmasi sahifaning o'zida qoldi.
- **Tekshirish.** Javobi noaniq savol qolgan bo'lsa, tugmada "Hozircha N tasi bilan boshlash" turadi, hammasi tayyor bo'lgach "Testni boshlash".
- **Kartochka** Mini App'da ikki baho bilan (TZ jadvali): "Bilaman" va "Yana ko'rsat". Saytda to'rtta baho qoldi.
- **Bo'limlar** (natija, 06): savollar fayldagi o'rni bo'yicha 100 tadan, ko'pi bilan 5 ta bo'lim. 20 tadan kam savolda chiqmaydi. Chegara 83 foiz, saytdagi "Imtihonga tayyorsiz" bilan bir xil.
- **Havolalar.** `room_<id>` hozircha bosh sahifani ochadi: guruh xonasi F8 da. `pay_<tarif>` tarif sahifasini to'lov oynasi bilan ochadi. `quiz_` kabi chala qiymat endi slug deb olinmaydi. `startapp` har ochilishda bir marta ishlaydi.
- **Ulashish** (`POST /api/share`). Bot xabarni tugmasi bilan tayyorlaydi (`savePreparedInlineMessage`), qaysi chatga yuborishni odam tanlaydi. Yopiq testning natijasini ulashsa bo'ladi, lekin xabarda testga havola bo'lmaydi. Bot rad etsa yoki Telegram 8.0 dan eski bo'lsa, `t.me/share/url` ochiladi.
- **F8 ga qoldi:** bosh sahifadagi taqvim, natijadagi guruh o'rni va ertangi eslatma. Dizaynda bor, ma'lumoti hali yo'q, shuning uchun chizilmadi.
- **`?tma=mock`** (`src/dev/tma-mock.ts`) faqat `npm run dev` da. `import.meta.env.DEV` sharti build'da o'chadi, `m16-tma` buni `dist` da tekshiradi.
- **Testdagi o'zgarish.** `m7-client` va `m14-design` da faqat import yo'li almashdi: `src/lib/tma-hooks.ts` o'rniga `src/tma/sdk.ts`. TZ eski faylni o'chirishni talab qiladi. Tekshiruvlarning o'zi o'zgarmadi, `m7` kutadigan `--tg-*` o'zgaruvchilar ham shuning uchun qoldi.
- **Topilgan va tuzatilgan xatolar.** Telegram tugmasi bosilganda React holatni kechroq yangilaydi: test qayta ochilsa, bitta savol orqadan davom etardi. Boshqa qurilmada davom ettirilgan test 1-savoldan ochilardi, endi birinchi javobsiz savoldan.
- **Qanday sinaldi.** Unit testlar (`m16-tma`), Playwright (`e2e/mini-app.spec.ts`, 8 ta oqim) va Telegram'ning haqiqiy SDK fayli bilan production build: mijozga ketadigan va undan keladigan xabarlar darajasida (tugmalar, mavzu, chetlar, "Orqaga"), Telegram 9.1 va 6.0. Haqiqiy telefondagi Telegram'da hali sinalmadi, bu egasining ro'yxatida.

## [DEC-027] v5/F7: botning yangi ko'rinishi
- **Bitta ish — bitta xabar.** Tugma bosilsa o'sha xabar `editMessageText` bilan yangilanadi. Tahrirlab bo'lmasa (xabar o'chirilgan yoki eski), yangisi yuboriladi: javob yo'qolmasin. Ustada odam matn yozganda botning oldingi savoli o'chadi, keyingisi pastda chiqadi. Alohida xabar bo'lib keladiganlari: so'rovnoma, Telegram hisobi (invoice), fonda tugagan AI test (tahrirda telefon jiringlamaydi).
- **Fayl darhol testga aylanadi.** Nom, kategoriya, vaqt va ko'rinish so'ralmaydi: nomi fayldan, ko'rinishi "havola orqali" (E1), vaqti savol soniga 0,8 daqiqadan, kamida 5 (412 savol = 330 daqiqa, dizayndagi misol). Usta `/create` da qoldi: matn, AI, savolma-savol, so'rovnoma.
- **Hech bir javob belgilanmagan fayl** "Test tayyor" emas, "Javoblarni belgilang" deydi: yechadigan savol hali yo'q.
- **Botda 10 ta savol.** Avval butun test ketma-ket yuborilardi, endi 10 ta tasodifiy savol, oxirida bitta xulosa va "Yana 10 ta savol". Test 10 tadan kichik bo'lsa, tugmada haqiqiy son turadi. Savoli 300, varianti 100 belgidan uzun, bir xil variantli savollar olinmaydi, matn qisqartirilmaydi. To'g'ri javob `correct_option_ids` da: joriy Bot API'da shu, kelgan so'rovnomada eski `correct_option_id` ham o'qiladi.
- **Urinish turi `bot`** (`attempts.scope`). Mashq testning bir bo'lagi: saytdagi chala imtihonni yopmaydi, reytingga va kabinetdagi "oxirgi natija"ga kirmaydi, xatolari "Xatolarim"ga tushadi. Yangi mashq boshlansa, tugallanmagani o'chiriladi.
- **Guruhga yuborish** (`switch_inline_query_chosen_chat`). Tugma test kodini yozib beradi, inline javobda faqat shu test chiqadi, undagi tugma `startapp=quiz_<id>` bilan Mini App'ni ochadi. Yopiq test chiqmaydi. BotFather'da inline rejim o'chiq bo'lsa, oddiy ulashish oynasi ochiladi.
- **Guruhda bot** suhbatga aralashmaydi: yuborilgan faylni olmaydi, hisob va testlarni ko'rsatmaydi, buyruqqa bitta qisqa javob beradi. Avval guruhga tashlangan faylni ham o'qib, savollarini hammaning oldida berardi.
- **Namuna test** bitta, tizim hisobi nomida (`users.id = 'quizgen'`), birinchi bosilganda yaratiladi. Kutubxonada va odamning ro'yxatida chiqmaydi.
- **"Ochish" menyu tugmasi** faqat webhook rejimida qo'yiladi. U botning hamma foydalanuvchisiga birdan o'zgaradi, polling esa sinov uchun: vaqtinchalik manzil yopilsa, tugma hammada ishlamay qolardi.
- **Eski pastki klaviatura** yuborilmaydi, bir marta olib tashlanadi. Telefonida qolganlar uchun uning tugmalari ishlayveradi, shu yozuvlardagi emoji faqat shuning uchun kodda.
- **O'zgargan testlar** (talab ataylab o'zgargan). `m4-bot` va `m11-bot-and-guest`: "bot yozgan matn" endi tahrirni ham sanaydi; `/start` da pastki klaviatura o'rniga xabar tugmalari; fayldan keyin usta qadamlari yo'q; ❌ belgisi o'rniga xato matnining o'zi tekshiriladi; so'rovnomada `correct_option_ids` va aralashgan variantlar; uzun savol alohida xabar bo'lib kelmaydi, o'rniga boshqasi olinadi. Javobsiz savol "A" bo'lib ketmasligi, yopiq test, bloklangan odam va eskirgan tugma tekshiruvlari turibdi.
- **CI.** F6 va F7 ning `main` dagi yugurishi "Brauzerdagi oqim" bosqichida yiqildi, undan keyingi testlar yurmadi. Avval sabab sovuq serverning sekinligi deb o'ylandi va kutish 15 soniyaga uzaytirildi. Playwright'ning GitHub hisoboti yoqilgach haqiqiy sababi ko'rindi: Telegram tugmasidan keyin savol bir lahza kech almashadi, test esa kutmasdan oldingi savolga javob berardi. Xato testda edi, ilovada emas. Kechikish 400 ms ga oshirilib takrorlandi, endi test kerakli savolni kutadi.
- **Topilgan va tuzatilgan xatolar.** Botdagi mashq vaqti 5 soatga adashardi (soat mintaqasi). Inline natija Telegram'da umumiy keshlanardi, endi har odamniki alohida.
- **Qanday sinaldi.** Unit testlar (`m17-bot-look`): soxta Telegram chatni odam ko'rgandek saqlaydi, shuning uchun "ekranda bitta xabar qoldi" to'g'ridan-to'g'ri tekshiriladi. Haqiqiy Bot API bilan egasining chatida: `/start`, menyu, faylning uch holati, test kartasi, ikkita so'rovnoma va xulosa qabul qilindi, xabarlar o'chirildi. Fayl va bosishlar bunda sun'iy edi. Sinalmagani: guruh va inline (BotFather'da inline rejim ham, asosiy Mini App ham hali yoqilmagan), haqiqiy telefonda qo'lda bosib ko'rish.

## [DEC-028] v5/F8: guruh, taqvim, eslatma
- **Xona qanday ochiladi.** "Guruh xonasi ochish" tugmasi `t.me/<bot>?startgroup=quiz_<id>` havolasini ochadi: Telegram guruhni tanlatadi, botni qo'shadi va u yerga `/start@bot quiz_<id>` yuboradi. Bitta guruhda bitta testga bitta xona. Qayta ochilsa, reyting saqlanadi, xabar pastga yangidan tushadi, eskisi o'chadi. Yopiq testdan xona ochilmaydi. Tarifga bog'liq emas.
- **Reytingga birinchi imtihon kiradi**, xonaga kirishdan oldin yechilgan bo'lsa ham. Aks holda odam testni avval yechib ko'rib, keyin xonada "birinchi marta" yechardi. Mashq, xatolar va botdagi 10 ta savol hisobga kirmaydi. Teng foizda oldin yechgani yuqori turadi.
- **Xonaga kirish huquqi.** Bot guruh a'zolarini faqat admin bo'lsa ko'ra oladi, shuning uchun a'zolik tekshirilmaydi. Xona raqami tasodifiy (96 bit), havolani bilgan odam kiradi. Reytingda faqat o'zi "Xonaga kirish" ni bosgan odamning ismi chiqadi. Guruh raqami va Telegram ID javobga chiqmaydi.
- **Eng ko'p xato qilingan savol** kamida ikki kishi adashgandagina ko'rsatiladi. Faqat raqami chiqadi, matni emas. Javobsiz qolgani xato emas ("Xatolarim" dagi qoida).
- **Xabar yangilanishi** har xonada 30 soniyada bir martadan ko'p emas. Oxirgi yangilangan vaqt bazada, shuning uchun server qayta yonsa ham kutib turgan natija yo'qolmaydi. Odamlar xabarni o'chirsa yoki botni chiqarsa, qayta yuborilmaydi, xona havolasi ishlayveradi. Guruh superguruhga aylansa, xona yangi raqamga ko'chadi.
- **Menyu.** Yon va pastki menyuda "Tarix" o'rniga "Guruhlar" turadi: dizaynda (04, 10) shunday. Tarix profildagi "Hamma urinishlar" orqali ochiladi, `/history` manzili o'zgarmadi.
- **Kun hisobi** butun saytda Toshkent bo'yicha (`shared/tashkent.ts`), "bugun" ni server beradi. Ketma-ket kunlar ham shunga o'tdi: avval UTC edi, tungi 00:00 dan 05:00 gacha yechilgan test kechagi kunga yozilardi. AI kunlik limiti UTC'da qoldi: bu limitni o'zgartirish bo'lardi, egasi hal qiladi.
- **Eslatma** standart holatda o'chiq. Yoqilganda bot darhol tasdiq yozadi: bot yopiq bo'lsa, buni odam shu yerda biladi. Tanlangan soat o'tib ketgan bo'lsa, birinchisi ertaga keladi. Kuniga bitta. Server o'chib turgan bo'lsa, bir soatgacha kechikkani yuboriladi, undan eskisi yo'q. Havola tarifga qarab: xatolarni alohida yechish ochiq bo'lsa, aynan shu 10 ta savol (`/mistakes?n=10`), bepul tarifda esa xatosi eng ko'p testning o'zi. Bepul odamni to'lov sahifasiga olib boradigan eslatma yuborilmaydi.
- **Stars.** Narxi `plans.stars_price` da, bo'sh bo'lsa yoki `STARS_ENABLED=false` bo'lsa usul hech qayerda ko'rinmaydi. Stars soni buyurtmada alohida ustunda (`orders.stars_amount`), `orders.amount` doim so'mda: aks holda 150 Stars'lik buyurtmani boshqa usulda 150 so'mga yopib bo'lardi. Stars so'mdagi daromadga qo'shilmaydi. Qaytarish: `/refund <buyurtma>` (`refundStarPayment`), tarif ham yopiladi. "Sessiya pass" degan yangi tarif ochilmadi: narxi va muddati E3 da.
- **Telegram qoidasi.** Bot va Mini App ichida raqamli xizmat faqat Stars bilan sotilishi kerak (https://core.telegram.org/bots/payments-stars). Bizda u yerda Click, Payme va karta ham bor. Ular olib tashlanmadi: TZ (F6) ularni talab qiladi va Stars hali o'chiq. Qarorni egasi qiladi.
- **`/paysupport`** matni bilan yuborilsa, murojaat adminlarga boradi (10 daqiqada bitta). Admin ID kiritilmagan bo'lsa, faqat yo'riqnoma chiqadi. Oddiy savollar hali ham hech kimga uzatilmaydi.
- **Shikoyat.** Uch xil odam shikoyat qilsa, test kutubxonadan yashirinadi. Test holati o'zgarmaydi, ro'yxat ochiq shikoyatlarni sanaydi: admin rad etsa, test o'zi qaytadi. Havolasi va guruh xonasi ishlayveradi. Avval 5 ta shikoyat havolani ham yopardi, endi buni faqat admin qiladi: uch kishi kelishib birovning testini hammadan yopib qo'ya olmasin. Admin qarori shu testning hamma ochiq shikoyatiga tegadi.
- **O'lchov** (`events`). Savol matni, fayl nomi va boshqa shaxsiy ma'lumot yozilmaydi. `paywall_view` tariflar sahifasi ochilganda va server tarif so'raganda (402) yoziladi. Qaytish birinchi kundan roppa-rosa 1 va 7 kun keyin kelganlar bo'yicha, kuni tugamaganlar sanalmaydi. Maxfiylik sahifasiga taqvim, eslatma, xona va ichki o'lchov haqida qator qo'shildi.
- **O'zgargan testlar** (talab ataylab o'zgargan). `m6-library` va `m6-library-http`: chegara 5 o'rniga 3, yashirish kutubxonadan, havolani admin yopadi. `m3-payments`: to'lov usullari ro'yxatida `stars`. `m16-tma`: `room_<id>` bosh sahifa o'rniga xonani ochadi. `m15-screens`: ketma-ket kun Toshkent bo'yicha. `e2e/mini-app`: menyuda "Tarix" o'rniga "Guruhlar", noto'g'ri havolalar ro'yxatida `room_abc123` o'rniga bo'sh `room_`.
- **Topilgan va tuzatilgan xatolar.** `TELEGRAM_BOT_USERNAME` boshqa botniki bo'lsa, bot guruhdagi `/start@bot` ni o'ziniki emas deb javobsiz qoldirardi: endi nom tokendan olinadi, farq bo'lsa logda ogohlantirish chiqadi. Asosiy Mini App sozlanmagan botda guruhdagi tugma hech narsa ochmasdi: endi bot chati orqali olib kiradi. `e2e/oqim` testi manzil almashishini kutib, sahifaning o'zini kutmasdi, ba'zan oldingi sahifadagi savolga javob berardi: endi kerakli savolni kutadi, tekshiruvlari o'zgarmadi.
- **Qanday sinaldi.** Unit testlar (`m18-groups`, 49 ta): soxta Telegram guruhdagi xabarni odam ko'rgandek saqlaydi, 30 soniyalik chegara soxta soat bilan tekshiriladi. Playwright: xona, eslatma, Stars va taqvim oqimi. Ekranlar 390, 768 va 1440 px da ikkala mavzuda ko'rildi. Haqiqiy guruhda, haqiqiy Stars to'lovi bilan va haqiqiy telefonda sinalmadi.

## [DEC-029] To'lov usullari: karta va Telegram Stars
- **Egasining qarori** (2026-12-25): to'lov karta raqamiga o'tkazish (chek bilan) va Telegram Stars orqali. Click va Payme kaliti kiritilmaydi, shuning uchun ular hech qayerda ko'rinmaydi. Kodi va testlari qoldi: keyin kerak bo'lsa, kalitni yozish yetarli.
- **Matnlar.** Oferta 3.2 va 3.3, Maxfiylik 1 va 2-bo'lim, Qaytarish 3-bo'lim shu ikki usulga moslandi. Chek rasmi saqlanishi endi ochiq yozilgan: avval matn "saqlanmaydi" der edi.
- **Ochiq xavf.** Telegram bot va Mini App ichida raqamli xizmatni faqat Stars bilan sotishni talab qiladi. Boshqa usul taklif qilinsa, bot va Mini App'ni telefondagi foydalanuvchilarga ko'rsatmasligi mumkin (https://core.telegram.org/bots/payments-stars). Egasi xavfni bilgan holda qaror qildi: Stars faqat Telegram ichida, karta esa saytda ham, bot va Mini App'da ham. Kartani Telegram ichidan olib tashlash kerak bo'lsa, `PaymentDialog.tsx` va `telegram-bot.ts` dagi karta tugmasi yashiriladi.
- **Kutilayotgani.** Karta rekvizitlari va har tarifning Stars narxi (E3).
- **Kalitlar.** Bot tokeni va AI kaliti serverga chiqarish paytida almashtiriladi (egasining qarori). Ungacha token ochiq git tarixida turadi.
- **Sinaldi.** Alohida bazada, soxta Telegram bilan, Chrome'da: egasi saytga bot orqali kirdi, admin panelning 9 bo'limi ochildi, talaba faylidan natijagacha bordi, kartaga to'lab chek yubordi, admin tasdiqladi, tarif ochildi. Botda Stars va karta, saytda faqat karta chiqdi.

## [DEC-030] Admin panel: karta, Stars narxi, chek tasdig'i va boshqa imkoniyatlar
- **Egasining talabi** (2026-12-25): karta raqamini va Stars narxini admin paneldan boshqarish, kartaga to'langanda chekni admin tasdiqlashi, panelning o'zini kuchaytirish.
- **Karta va Stars bazada.** `app_settings` dagi `payment_card` va `stars_enabled`. `.env` dagi `MANUAL_PAYMENT_*` va `STARS_ENABLED` zaxira bo'lib qoldi: panelda saqlangach ishlatilmaydi. Raqam 16 ta bo'lishi shart, nazorat raqami (Luhn) mos kelmasa faqat ogohlantiriladi: hamma mahalliy karta ham bu qoidaga bo'ysunishiga kafolat yo'q.
- **Karta almashtirilishidan himoya.** Panelga begona kirib, kartani o'zinikiga almashtirishi eng xavfli holat. Shuning uchun saqlashdan oldin raqam qayta ko'rsatiladi, har o'zgarishda hamma adminga bot xabar beradi, jurnalga esa raqamning faqat oxirgi 4 tasi tushadi.
- **Chek ikki yo'ldan.** Saytda yuklanadi yoki botga rasm qilib yuboriladi (shaxsiy chatda, oxirgi tanlangan buyurtmaga). Ikkalasi bitta `receiveProof` dan o'tadi. Tarifni faqat admin ochadi.
- **Takror chek.** Rasmning sha256 izi `orders.proof_hash` da (migratsiya 015, faqat ustun qo'shadi). Aynan shu fayl boshqa buyurtmada bo'lsa, admin ogohlantiriladi, buyurtma o'zi rad etilmaydi. Qayta suratga olingan yoki qirqilgan rasmni bu topmaydi: asosiy tekshiruv baribir bank ilovasi.
- **Qaytarish.** Karta to'lovida tugma pul o'tkazmaydi: admin pulni o'zi o'tkazadi, tugma buyurtmani "qaytarilgan" qiladi va tarifni yopadi. Stars'da Telegram o'zi qaytaradi. Rad etish endi faqat ochiq buyurtmada ishlaydi, ikkinchi bosish xaridorga ikkinchi xabar yubormaydi.
- **Panel qismlarga bo'lindi.** `Admin.tsx` 1390 qatordan 170 qatorga tushdi, har bo'lim `src/components/admin/` da. Bo'lim, ochiq buyurtma va foydalanuvchi manzilda (`?tab=`, `?order=`, `?user=`): botdagi havola kerakli chekni ochadi. Ro'yxatlar serverda qidiriladi va sahifalanadi. Yangi: kunlik tushum, foydalanuvchi kartasi, odamga xabar, obunalar filtri, buyurtmalar CSV'si, jurnalda eski va yangi qiymat.
- **Ko'chgan maydonlar.** Stars narxi "Tariflar" dan "To'lov" ga, shaxsiy AI limiti foydalanuvchi kartasiga o'tdi. API yo'llari o'zgarmadi.
- **Sinaldi.** Soxta Telegram va alohida bazada, Chrome'da: egasi kartani panelda kiritdi va botdan xabar oldi, bir talaba chekni saytda, ikkinchisi botga rasm qilib yubordi, ikkalasi ham faqat admin tasdig'idan keyin tarif oldi. Rad etish, ko'rikka va pulni qaytarish, obuna berish va yopish, AI limiti, bloklash, promokod, ro'yxatga obuna, CSV va jurnal ham bosib ko'rildi. Panel 390, 768 va 1440 px da yon tomonga surilmaydi.

## [DEC-031] Katta HEMIS fayli
- **Sabab.** Egasi yuborgan haqiqiy HEMIS eksporti (1197 savol) o'qilardi, lekin saqlashda "So'rov ma'lumotlari noto'g'ri" bilan rad etilardi: `POST /api/quizzes` da 1000 talik qattiq chegara bor edi. Tarif chegarasi (`publish()`) ishga tushmasdi. Bot bu yo'ldan o'tmagani uchun unda xato yo'q edi.
- **Chegara bitta joyda.** Yaratishda son chegarasi olib tashlandi: ortig'ini tarif kesadi va bu odamga aytiladi, so'rov hajmini `express.json` (10 MB) ushlab turadi. Tahrir va urinish yo'llari admin bera oladigan eng katta songa tenglashdi (`MAX_QUESTIONS_CEILING`): avval admin 5000 bera olardi, urinish esa 2000 dan ortig'ini qabul qilmasdi. Tarif limitlari o'zgarmadi.
- **Buzilgan ajratuvchilar.** `+++++` tushib qolgan ikki savol faqat shubhasiz holatda ajratiladi: bo'laklar teng, har birida bitta belgi, keyingisi `?` yoki `:` bilan tugaydi. Boshqa holatda savol egasiga ko'rsatiladi, taxmin qilinmaydi. Savol bilan raqamlangan fikrlar orasidagi ortiqcha `=====` ham tuzatiladi.
- **Savol matni.** Fayldagi tartib raqami ("35. ") olib tashlanadi, to'rt xonali son faqat mingdan ortiq savolli faylda raqam deb olinadi (yil bo'lishi mumkin). Raqamlangan fikrlar har biri o'z qatorida qoladi. `PARSER_VERSION` 2 ga oshdi, eski kesh ishlatilmaydi.
- **Kodirovka.** Notepad yoki Word'da "Unicode" (UTF-16) qilib saqlangan `.txt` endi o'qiladi. Eski `.doc` hali ham o'qilmaydi, sayt ham bot kabi `.docx` qilib saqlashni aytadi.
- **Saqlash tezligi.** `createQuiz` har savolni alohida commit qilardi: 1197 savol 3,4 soniya va shu vaqt butun server to'xtardi. Endi bitta tranzaksiya, 27 ms. Yarim yo'lda xato chiqsa, chala test qolmaydi.
- **Sinaldi.** Haqiqiy fayl `.txt`, Word'ning o'zi yasagan `.docx` va UTF-16 `.txt` ko'rinishida: uchalasida 1197 savol, hammasida javob aniq, birorta harf yo'qolmagan. Chrome'da yuklash, tahrir va imtihon, bot yo'li soxta Telegram bilan. Faylning o'zi repoga qo'shilmadi, testlardagi namunalar sun'iy.

## [DEC-032] Bitta testga sig'magan fayl bo'linadi
- **Egasining qarori** (2026-12-25): katta fayl kesib tashlanmaydi, tartib bilan bir nechta testga bo'linadi. Avval tarifdan ortig'i saqlanmasdi: 1197 savolli fayldan Pro'da 697 tasi yo'qolardi.
- **Qoida** bitta joyda, `QuizCreationService.publish()` da: sayt, bot va API bir xil bo'ladi. Qism hajmi tarifdagi "bitta testda savol" soni. Oxirgisi juda kichik chiqsa, oxirgi ikkitasi teng bo'linadi. Tarif limitlari o'zgarmadi, har qism "testlar soni" ga alohida kiradi.
- **Chegara.** Testlar soni limiti yetmasa, sig'gani saqlanadi va nechta savol qolgani aytiladi. Bitta fayldan ko'pi bilan `MAX_QUESTIONS_CEILING` ta savol olinadi: bitta so'rov bazani uzoq band qilmasin. Hamma qism bitta tranzaksiyada yoziladi.
- **Tijorat ta'siri.** Bepul tarifda ham 1197 savolli faylni to'liq yechsa bo'ladi (4 ta test). Pro'ning ustunligi bitta uzun imtihon va ko'proq test. Egasi buni xohlamasa, bo'lishni tarifga bog'lash mumkin.
- **Nomi** "1–500: Fayl nomi". Oraliq boshida: uzun fayl nomi botda 40 belgida kesiladi, oxirida tursa qismlar bir xil ko'rinardi. Qismlar oxirgisidan boshlab yoziladi, shunda ro'yxatda birinchisi tepada.
- **Ko'rinishi.** Saytda tekshirish sahifasida qismlar tugmasi (sahifa yangilansa ham qoladi, boshqa qurilmada ochilsa ko'rinmaydi, u yerda ro'yxatdan topiladi). Botda har qism alohida tugma.
- **O'zgargan test.** `m20-katta-hemis`: "tarifga siqqani saqlanadi, qolgani aytiladi" o'rniga "bo'linadi, savol yo'qolmaydi", talab ataylab o'zgardi.

## [DEC-033] Fayldagi daraja, formula va rasm jimgina yo'qolmaydi (v6/F0)
- **Daraja va indeks.** Unicode belgisi bo'lsa shu (`10⁵`, `H₂O`), bo'lmasa `^(…)`, `_(…)`. Butun abzats daraja qilib qo'yilgan bo'lsa, bu bezak, unga tegilmaydi. Parser belgilari (`#`, `*`, `====`, `A)`) hech qachon almashmaydi.
- **Formula.** Kasr, daraja, indeks, ildiz, yig'indi, integral, limit, funksiya va qavs bir qatorli matnga o'tadi. Matritsa, tenglamalar tizimi, MathType va noma'lum bo'lak `[formula]` bo'ladi. Yarim o'qilgan formula yozilmaydi: noto'g'ri savoldan ko'ra egasidan so'ragan yaxshi.
- **Rasm.** `[rasm]` belgisi va `review_reason = 'image'`. Fayldagi to'g'ri javob saqlanadi: egasi "Rasmsiz ham tushunarli" ni bir marta bosadi. Javobi noaniq savolda esa avvalgidek taxmin saqlanmaydi.
- **Testdan olib tashlash.** `needs_review = 2`, savol bazada qoladi va qaytarsa bo'ladi. Migratsiya kerak bo'lmadi, eski versiyaga qaytilsa ham bunday savol testga tushmaydi. Test yechilgan bo'lsa, unga kirib bo'lgan savol olib tashlanmaydi (`409 IN_USE`): natijalar shunga bog'langan.
- **Yo'l-yo'lakay topilgani.** Savol abzatsiga bog'langan matnli ramka savol matnini butunlay o'chirib, ramkadagi matnni ikki marta yozardi, ogohlantirishsiz. Tuzatildi. Symbol shriftidagi harflar va uzilmas chiziqcha ham endi yo'qolmaydi.
- **PDF.** Matnida daraja va formula belgisi yo'q, shuning uchun faqat rasm borligi haqida umumiy ogohlantirish chiqadi.
- **PDF oqimi.** `pdf-parse` matn o'qishga kerak bo'lmagan `@napi-rs/canvas` (C++ modul) ni yuklaydi. U yuklangan worker to'xtatilsa, butun jarayon yiqildi (Windows, Node 22.18: har urinishda 7 sikl ichida; modulsiz 60/60 toza). Server bo'sh worker'ni 60 soniyadan keyin to'xtatadi, ya'ni PDF yuklangach qulashi mumkin edi. Linux'da sinalmadi. Endi modul yuklanmaydi, uchta PDF matni harfma-harf o'sha.
- **`PARSER_VERSION` 3.** Keshdagi eski natija ishlatilmaydi, avval saqlangan testlar o'zgarmaydi. Belgisiz fayl natijasi avvalgidek (1197 savolli haqiqiy faylda harfma-harf solishtirildi).
- **AI kuni Toshkent bo'yicha.** Limit endi soat 05:00 da emas, yarim tunda yangilanadi. Chiqarilgan kuni bir marta limit erta yangilanishi mumkin.
- **O'zgargan testlar** (talab ataylab o'zgargan). `m1-subscription-core`, `m12-ai-cost`, `m4-bot`, `m5-parser-ai`: kunni UTC bilan hisoblardi, endi `tashkentDay()`. Tekshiruvlarning o'zi o'zgarmadi.
- **Bajarilmaydigan va'da.** Master ro'yxatidagi "Ustuvor server tezligi" olib tashlandi. Bazada qolgan nusxasi ham ko'rsatilmaydi (`realFeatures`), yozuvning o'zi o'chirilmaydi.
- **"<1" foiz** faqat ko'rinishda. Hisob, reyting va saqlangan foiz o'zgarmadi.
- **AI modeli** (Google hujjatlari, 2026-12-27). `gemini-2.5-flash-lite` o'chirilmagan, lekin 2.5 modellar faqat ularni avval ishlatgan akkauntga ochiq: yangi kalit 404 olishi mumkin. Tavsiya: `gemini-3.5-flash-lite`, u qimmatroq. Model va narx o'zgartirilmadi, qaror egasida. 404 bo'lsa, bot adminga qaysi qatorni almashtirishni yozadi.
- **`www`.** Skript nom shu serverga qaraganini vaqtinchalik fayl orqali o'zi tekshiradi. Qaramasa yoki certbot xato bersa, bor sertifikat bilan sayt ishlayveradi.
- **Egasi javob bermagan savollar** (TZ v6, 5-bo'lim), standart qiymat olindi. Q1: imtihon sozlamasi bepul, `weak` Start va undan yuqorida. Q2: AI izoh o'chiq, yoqilsa 0/5/20/40, AI test limiti paneldan. Q3: havola va xona bepul, xona tahlili 5 kishigacha bepul, ko'pi Pro. Q4: taklif mukofoti ko'pi bilan 4 marta. Q5: eski kesh ruxsatsiz o'chirilmaydi. Q6: repozitoriy ochiqligiga tegilmaydi.
- **Sinaldi.** Haqiqiy Word 16 yasagan fayl (19 formula, suzib turgan rasm, shakl, ramka) Chrome'da yuklashdan hamma savol tekshirib bo'linguncha, bot yo'li soxta Telegram bilan, `www` qadami soxta certbot bilan 7 holatda. Tekshirish, tahrir va admin ekranlari 390, 768 va 1440 px da ikkala mavzuda ko'rildi. Haqiqiy AI kaliti va haqiqiy sertifikat bilan sinalmadi.

## [DEC-034] Imtihon sozlamasi va fayl bo'yicha limit (v6/F1)
- **Sozlama ixtiyoriy.** `POST /api/attempts` ga `count`, `minutes`, `from`, `to`, `pick`, `roomId` qo'shildi. Birortasi berilmasa, savollar, tartib, vaqt va javob ko'rinishi avvalgidek. Savolni faqat server tanlaydi va `question_order` ga yozadi: baholash, davom ettirish va natija o'zgarmadi.
- **Tanlash.** `unseen` eng kam tushgan savolni oldin oladi, shuning uchun hamma savol bir martadan tushmaguncha takror bo'lmaydi. `weak` yopilmagan xatolarni oldin oladi va tarifdagi `wrong_only` bilan ochiladi. Son yoki tartib tanlansa, savol va variantlar aralashadi. Faqat oraliq berilsa, o'z tartibida tushadi.
- **Boshlash oynasi** 20 tadan ko'p savoli bor testda chiqadi. Kichik testda tanlaydigan narsa yo'q, u darhol boshlanadi. Rejimi yozilgan havola (`?mode=`) ham oynasiz ochiladi. Vaqt kiritilmasa, testnikidan mutanosib hisoblanadi (240 daqiqa, 300 savol: 30 tasiga 24). Testda vaqt bo'lmasa, chegara qo'yilmaydi.
- **Butun fayl.** Bo'lingan qismlarga bitta `bundle_id` yoziladi, `scope = 'bundle'` savollarni hammasidan yig'adi (`mistakes` ishlatadigan yo'lning o'zi). Eski qismlar nomidagi oraliqqa qarab bog'lanmaydi: odam kabinetda o'zi tanlaydi. Bittaga ko'pi bilan 100 ta test birlashadi.
- **Reyting.** Test reytingiga faqat to'liq imtihon kiradi. Savoli kam yoki vaqti testnikidan ko'p bo'lsa, `attempts.partial = 1`.
- **Guruh xonasi.** `rooms.count` va `rooms.minutes`. Sozlamali xonaga faqat shu xonada boshlangan birinchi imtihon kiradi, oddiy xonaga avvalgidek birinchi to'liq imtihon. Odam natija qo'shgan xonaning sozlamasi o'zgarmaydi, qayta ochgan odamga bu aytiladi. Savollar har xil bo'lgani uchun u yerda "eng ko'p xato qilingan savol" ko'rsatilmaydi.
- **Limit fayl bo'yicha** (egasining qarori, 2026-12-27). Bitta fayldan chiqqan qismlar bitta hisoblanadi. DEC-032 dagi "har qism alohida kiradi" bekor bo'ldi. Bittasi bo'sh bo'lsa ham butun fayl sig'adi. Saqlangan, begona va namuna testlar kirmaydi.
- **Joy bo'lmaganda ish yo'qolmaydi.** Sayt va bot `temporary` bilan saqlaydi: test 24 soat turadi (`quizzes.expires_at`), bu tekshirish, natija, kabinet va botda aniq vaqti bilan aytiladi. Joy bo'shasa yoki tarif olinsa, u o'zi saqlanib qoladi. O'chganda natijalar tarixda qoladi, yechilayotgan test esa 3 soatgacha kutadi. Vaqtincha fayllar soni ham tarifdagi son bilan cheklangan: disk to'lib ketmasin. `temporary` berilmagan so'rov avvalgidek 402 oladi.
- **Limitning o'zi o'zgartirilmadi.** Bepul tarifda hali 20. Uni 3 ga egasi admin panelda tushiradi, shu versiya saytga chiqqandan keyin. Ortiqcha testi borlardan hech narsa o'chmaydi, faqat yangi saqlash to'xtaydi.
- **Migratsiya 016** faqat ustun va indeks qo'shadi. Oldingi versiyaga qaytilsa, u vaqtincha testlarni o'chirmaydi, oddiy test deb ko'rsatadi. Eski kod yaratgan bazada eski, yangi, eski, yangi tartibida yuritib ko'rildi: test, savol, natija va xona yo'qolmadi.
- **O'zgargan test** (talab ataylab o'zgargan). `m20-katta-hemis`: 4 ta testga ruxsat bo'lganda 130 savolli faylning 30 tasi tashlab yuborilardi, endi butun fayl saqlanadi va bitta hisoblanadi.
- **Tezlik.** Tushgan savollarni sanash 200 ta qisqa imtihonda 10 ms, ustiga 100 ta 1190 savolli imtihon qo'shilganda 173 ms.
- **Sinaldi.** `m22-imtihon` (28 ta): 1197 savoldan 30 tasi, yangilash, takrorsizlik, xona, limit. Playwright: sozlama, yechish, natija 390, 768 va 1440 px da, Mini App'da Telegram tugmalari bilan. Yangi ekranlar ikkala mavzuda ko'rildi. Haqiqiy Telegram guruhida sinalmadi.

## [DEC-035] Kunlik reja, katak daftar va o'yin elementlari (v6/F4)
- **Hisob bazada, AI yo'q.** `question_progress` har odamning har savolini saqlaydi: necha marta tushgan, to'g'ri va xato soni, `streak`. Yakunlangan har urinish unga bitta tranzaksiyada yoziladi. Sahifa va bot shu jadvaldan o'qiydi.
- **Katak.** `streak` 0 bo'lsa qizil, 1 bo'lsa yarim, 2 bo'lsa to'la. U boshqa Toshkent kunida to'g'ri topilgandagina oshadi, xato javob nolga tushiradi. Bir kunda o'n marta yechish katakni to'ldirmaydi. Javobsiz savol "ko'rilgan" hisoblanmaydi.
- **Reja faqat testi bog'langan imtihonda chiqadi.** Imtihon yo'q bo'lsa, kabinet, Mini App va eslatma avvalgidek. Test katta faylning qismi bo'lsa, reja butun faylni oladi.
- **Kunlik son** = (ko'rilmagan + oxirgi javobi xato) / qolgan kun, yuqoriga yaxlitlanadi. TZ misolidagi 130 shuning uchun 131 chiqadi: aks holda oxirgi kunga savol qolib ketardi. "Oxirgi kun" imtihon kunining o'zi, unda faqat xatolar. Hammasi ko'rilgan va xato qolmagan bo'lsa, yarim kataklar takrorlanadi.
- **Vazifalar** kunning birinchi yakunlangan urinishida yozib qo'yiladi va kun davomida o'zgarmaydi. Imtihon almashtirilsa, qayta tuziladi. Xatosi yo'q odamga "xatoni yopish" vazifasi berilmaydi, shuning uchun ular uchta emas, ikkita bo'lishi mumkin.
- **Tarif chegarasi o'zgarmadi.** Xatolarni alohida yechish (`wrong_only`) yopiq tarifda xatolar "takrorlash" ichida boshqa savollar bilan aralash tushadi. Reja va daftar hammaga ochiq.
- **Mashq (`drill`)** ixtiyoriy parametr: `today` rejadagi savollar (bir o'tirishga 50 tagacha), `cells` daftardan tanlangan savol yoki qator, `exam` 20 savolli qisqa imtihon. U testning o'z tugallanmagan urinishini davom ettirmaydi va o'chirmaydi. Parametrsiz so'rov avvalgidek ishlaydi.
- **Mashq natijasida imtihonga baho berilmaydi:** "Mashq yakunlandi". Oddiy imtihondagi "Imtihonga tayyorsiz" yozuvi eski, unga tegilmadi. TZ bunday va'dani taqiqlaydi, uni o'zgartirish egasining qarorida.
- **XP.** Birinchi marta to'lgan katakka 5, yangi testning birinchi urinishiga 15. Ball va foiz uchun XP yo'q. Katak bo'shab qayta to'lsa, XP ikkinchi marta berilmaydi. Yig'ilgan eski XP va daraja nomlari qoldi. Daraja profilda va reja bor kabinetda ko'rinadi, hech narsani ochmaydi.
- **Ketma-ket kun** kamida 10 ta savolga javob berilgan kun. Kalendar haftada bir marta o'tkazib yuborilgan kun dam olish kuni bo'ladi: hisob uzilmaydi, lekin oshmaydi ham.
- **Kunlik eslatma.** Reja bor odamga o'sha xabar o'rniga reja boradi, kuniga bitta. Bugungi vazifalar bajarilgan bo'lsa, xabar kelmaydi.
- **Muhrlar** 12 ta, rasmi 7×7 katakka kodda chizilgan. Olingani qaytarib olinmaydi. Fayl, xona va kataklar bo'yicha eskilari ham beriladi. Ulashish oddiy matn va havola.
- **Guruh maqsadi** xonadagilar shu testda bir marta bo'lsa ham to'ldirgan kataklar yig'indisi, shuning uchun kamaymaydi. Maqsad pog'onali: 100, 250, 500, 1000 va hokazo, lekin mumkin bo'lgan kataklar sonidan oshmaydi.
- **Qilinmadi** (F4.7): jon, energiya, kutish, tasodifiy sovg'a, XP sotish, "do'stingiz o'zdi" xabari, umumiy reyting.
- **Migratsiya 017** faqat ustun, jadval va indeks qo'shadi. Eski urinishlar fonda ko'chiriladi, bir qadamda 5 tadan. Odam sahifani ochsa, uniki navbatsiz yoziladi. Savol raqami yozilmagan juda eski urinishlar o'tkazib yuboriladi. Bitta bazada eski, yangi, eski, yangi versiya navbat bilan yuritildi: natijalar yo'qolmadi, eski versiyada yechilgani ham keyin daftarga tushdi.
- **O'zgargan testlar** (talab ataylab o'zgargan). `m15-screens`: ikki kun oldingi zanjir endi uzilmaydi, uch kun oldingisi uziladi. `m18-groups`: shu qoida, va kun sanalishi uchun 4 emas, 10 ta savol yechiladi.
- **Tezlik.** 1197 savolli daftar 8 ms, kabinet 10 ms. Varaq bitta SVG, ichida 11 ta element. Protsessor 6 marta sekinlashtirilganda katak tanlash 15–25 ms. Ko'chirish: 500 savolli 5 ta urinishga 30 ms, 50 tasiga 288 ms.
- **Sinaldi.** `m23-oyin` (23 ta): bir testni 10 marta yechish, Toshkent kuni, imtihonsiz odam, reja, vazifa, muhr, guruh. Playwright: reja, mashq, qisqa imtihon, muhr va katakdan mashq 390, 768 va 1440 px da, Mini App'da Telegram tugmalari bilan. Ekranlar ikkala mavzuda ko'rildi. Haqiqiy Telegram'da sinalmadi.

## [DEC-036] Rasmli savollar (v6/F2) va fayllar zaxirasi (F7.1 ning bir qismi)
- **Qaysi fayldan.** Rasm faqat `.docx` dan olinadi. PDF'da rasmning qaysi savolniki ekani yozilmagan, u yerda avvalgi ogohlantirish qoladi. Rasm matndagi joyiga qarab savolga yoki variantga tushadi (`[rasm:3]` belgisi, foydalanuvchiga ko'rinmaydi).
- **Ikki jadval.** TZ'dagi `question_media` savol, joy va fayl nomini saqlaydi. Hajm, o'lcham va sha256 `media_files` da: bitta rasm bir nechta savolda turishi mumkin, bir xil ma'lumot takrorlanmaydi.
- **Kim ko'radi.** Rasm manzili `/api/media/<128 bitli nom>`, kirish so'ralmaydi: `<img>` kalit yubora olmaydi, Telegram Web ichida esa cookie yo'q. Nom faqat savolning o'zi bilan beriladi, savolga huquq avvalgidek tekshiriladi.
- **Javob oshkor bo'lmaydi.** Nom tasodifiy, javobda joy raqami yo'q, variant rasmi aralashgan variant bilan birga yuradi. Fayl vaqti va ETag ham berilmaydi: ular rasmlarning asl tartibini aytib qo'yardi.
- **Qachon egasidan so'raladi.** Rasm olinmasa (SVG, EMF, WMF, 1 MB dan katta, joy yo'q); Word'da qirqilgan, burilgan yoki ustiga chizilgan bo'lsa; faqat oxirgi variant yonida tursa (keyingi savolniki bo'lishi mumkin). Oxirgi ikki holda rasm qo'shiladi, egasi solishtirib tasdiqlaydi.
- **Chegaralar.** Rasm 1 MB, fayldan 200 ta, serverda 3 GB (TZ). Qo'shimcha uchta himoya: bitta joyda 6 ta rasm; bir odamning hali saqlanmagan rasmlari 100 MB; bitta fayldan chiqqan rasmlar fayl hajmining 4 barobaridan oshmaydi. Oxirgisi bo'lmasa, 0,2 MB li soxta fayl diskda 100 MB egallardi. Chegaraga yetganda matn saqlanadi va necha rasm qo'shilmagani aytiladi. 3 GB to'lsa, adminga kuniga bitta xabar boradi.
- **O'chirish.** Test o'chsa, boshqa joyda turmagan rasmlari ham o'chadi. Test yechilgan bo'lsa, natija sahifasi uchun qoladi. Qoralamadagi va muharrirda hozirgina olib tashlangan rasm 24 soat turadi: "ortga qaytarish" ishlashi kerak.
- **Mehmon** yuklagan fayldan rasm saqlanmaydi, savol avvalgidek tekshirishni kutadi. Shu odam kirib qayta yuklasa, rasmlari bilan oladi.
- **Bot.** Rasmli savol "10 ta savol" ga tushmaydi. Botga yuborilgan fayl rasmlari saytdagidek saqlanadi va tekshiriladi.
- **Eksport.** `.docx` ga rasm qo'yiladi, qayta yuklansa o'sha savol va o'sha fayl chiqadi. Rasmli `.docx` bo'laklab yuboriladi, butunicha xotiraga olinmaydi. `.txt` va `.xlsx` da `[rasm]`.
- **Zaxira.** Haftada bir marta `media/` va `proofs/` dagi yangi fayllar 45 MB gacha bo'lgan alohida `.tar` arxivlar bilan kanalga ketadi. Har arxiv o'zi butun, bo'lak birlashtirish kerak emas. Bir kechada ko'pi bilan 20 ta arxiv, qolgani ertasiga. Yuborilganlar nomi `backups/yuborilgan-fayllar.txt` da. Baza zaxirasi har doim birinchi ketadi.
- **`PARSER_VERSION` 4.** Keshdagi rasmsiz natija ishlatilmaydi, fayl qayta o'qiladi. Avval saqlangan testlarga rasm o'z-o'zidan qo'shilmaydi: faylni qayta yuklash yoki muharrirda qo'shish kerak.
- **Migratsiya 018** faqat ikkita jadval va indeks qo'shadi. Bitta bazada yangi, eski, yangi versiya navbat bilan yuritildi: eski versiya testni o'qidi, tahrirladi va o'chirdi, qaytganda rasmlar joyida edi.
- **O'zgargan test** (talab ataylab o'zgargan). `m17-bot-look`: katta faylga "Rasmlarni olib tashlab, qayta saqlang" deb javob berilardi. Endi rasm kerak, shuning uchun "Word'da rasmlarni siqing yoki faylni ikkiga bo'ling" deyiladi. Boshqa test o'zgarmadi.
- **O'lchov.** Productiondagidek 384 MB heap bilan, 200 rasmli fayl: 5 MB da 129 MB, 20 MB da 187 MB, ikki odam birdan 20 MB dan yuklaganda 243 MB xotira. Asosiy oqim 70 ms dan ko'p to'xtamadi. Windows'da o'lchandi, haqiqiy serverda emas.
- **Sinaldi.** `m24-rasm` (31 ta) va `m13-deploy` da zaxira hamda tiklash (3 ta). Playwright: yuklash, tekshirish, yechish, natija va muharrir 390, 768 va 1440 px da, Mini App'da Telegram'ning "Orqaga" tugmasi bilan. Eksport qilingan fayl haqiqiy Word 16 da ochildi. Ekranlar ikkala mavzuda ko'rildi. Haqiqiy Telegram kanaliga arxiv yuborib sinalmadi.

## [DEC-037] "Javob xato" belgisi, talaba izohi va AI izohi (v6/F3)
- **Kimga ochiq.** Izoh javobni oshkor qiladi, shuning uchun har so'rov bitta joydan (`openQuestion`, `src/lib/notes.ts`) o'tadi. Ochiq: test egasiga, savolni yechib bo'lganga, o'rganishda shu savolga javob berganga va kartochkasi ochiq odamga. Savol odamning ketayotgan imtihonida tursa, hech kimga ochilmaydi (403), test egasiga ham, eski natijadan ham. O'rganish rejimi imtihon emas.
- **Kim yozadi.** Testni yakunlagan odam va test egasi. Bitta savolga bitta izoh. Matn o'zgartirilsa, "Foydali" belgilari o'chadi: ular eski matnga berilgan.
- **Ism ko'rsatilmaydi.** Test ommaviy bo'lishi mumkin. Faqat "Talaba izohi", "Test egasining izohi" yoki "Sizning izohingiz" deyiladi. Muallifni admin ko'radi.
- **Shikoyat alohida jadvalda** (`note_reports`), lekin admin panelda o'sha navbatda. `quiz_reports` ga yozilsa, uchta shikoyat izohni emas, testning o'zini yashirardi, eski versiyaga qaytilganda ham. Admin olib tashlagan izoh o'rniga muallif shu savolga qayta yozolmaydi.
- **"Javob xato".** Belgi testdagi asl variant raqami bilan saqlanadi: variantlar har kimda boshqa tartibda tushgan bo'lsa ham bitta variantga yig'iladi. "To'g'ri javob variantlarda yo'q" ham tanlanadi. Test egasi javobni qoldirsa, o'sha odam qayta belgilay olmaydi, "Test egasi javobni tekshirgan" deb ko'radi.
- **Egasi bepul tuzatadi.** Boshqa savollarni o'zgartirish Muharrir huquqini talab qiladi. Belgilangan savolning faqat javobini egasi tarifidan qat'i nazar tuzatadi: fayldagi xato hamma yechganga zarar.
- **Eski ball o'zgarmaydi.** Natija ro'yxati hozirgi javob bilan chiqadi, shuning uchun bunday savol ostida "javobi keyin tuzatilgan, ball o'zgarmagan" deyiladi.
- **Bot xabari.** Kamida uch kishi (egasining o'zi sanalmaydi) bitta savolni belgilasa. Bitta testga kuniga bitta xabar, savollari birga.
- **AI izohi odatda o'chiq.** Admin panel, "Tariflar va AI". Limit alohida: `ai_explain_daily` 0 / 5 / 20 / 40 (TZ, Q2), panelda o'zgaradi. AI test limitiga tegilmadi. Tariflar sahifasida bu qator faqat AI izoh yoqilganda chiqadi.
- **Bir xil savol — bitta chaqiruv.** Kalit savol matni, saralangan variantlar va belgilangan javobdan olinadi: boshqa testda, boshqa tartibda ham tayyori chiqadi. Tayyor izoh limitdan yechilmaydi va bepul tarifda ham ko'rinadi, lekin yangisini bepul tarif yozdirmaydi. Javob tuzatilsa, izoh qayta yoziladi.
- **Qachon taklif qilinmaydi.** Talaba izohi yoki faylning o'z izohi bor savolda va rasmli savolda (model rasmni ko'rmaydi).
- **Harf emas, variant matni.** TZ'dagi "Faylda B belgilangan" o'rniga "Faylda «Ribosoma» belgilangan": variantlar aralashadi, natija sahifasida harf ko'rinmaydi.
- **Migratsiya 019** beshta jadval qo'shadi. Bitta bazada yangi, eski, yangi versiya navbat bilan yuritildi: eski versiya o'qidi, tuzatdi va o'chirdi, qaytganda izohlar joyida edi. Bitta farq: admin panelda tarif yangi maydon bilan saqlangan bo'lsa, eski versiyaning paneli o'sha tarifni saqlay olmaydi (400), yangi versiyaga qaytguncha.
- **O'lchov.** 100 000 izoh va 300 000 "Foydali" bilan 500 savolli natija sahifasining izohlari 10 ms, bitta savolniki 1 ms, 20 testli kabinet 5 ms.
- **Eski test o'zgarmadi.**
- **Sinaldi.** `m25-izoh` (23 ta), Playwright 390, 768 va 1440 px da hamda Mini App'da. AI soxta javob bilan sinaldi, haqiqiy Gemini kaliti bilan sinalmadi. Botning egasiga xabari haqiqiy Telegram'da yuborilmadi.

## [DEC-038] Xona egasi uchun tahlil, muddat, Excel (v6/F5)
- **Egasi kim.** `rooms.created_by`: guruhda xonani ochgan odam. Admin ham bu bo'limni ko'rmaydi. Guruhning yashirin admini ochgan xonada egasi yo'q; hech kim kirmagan bo'lsa, xonani qayta ochgan birinchi odam egasi bo'ladi, odam kirgan bo'lsa ega chiqmaydi.
- **Muddat** (`closes_at`, bepul). Imtihon shu vaqtgacha **tugagan** bo'lsa reytingga kiradi, boshlangani hisobga olinmaydi. Kirgan natija hech qachon chiqib ketmaydi. Muddat uzaytirilsa yoki olib tashlansa, kechikkan natijalar ham kiradi. Yopiq xonaga yangi odam kirmaydi (409), testni esa yechaveradi: natijasi o'ziga ko'rinadi.
- **"Yopilgan" xabari** daqiqada bir tekshiriladi va guruhdagi o'sha xabar tahrirlanadi. Yangi xabar yuborilmaydi.
- **Kim nima deb javob bergani egasiga ham ko'rsatilmaydi**, faqat umumiy son. Egasidan boshqa ikki kishi yechmaguncha savollar bo'limi yopiq: aks holda umumiy son bitta odamning javobi bo'lib qoladi.
- **To'g'ri javob chiqib ketmasin.** Egasining o'zi shu savollardan imtihon topshirayotgan bo'lsa yoki test unga yopiq bo'lsa, savollar berilmaydi, qolgan sonlar ko'rinadi.
- **Foiz**: savol tushganlardan nechtasi noto'g'ri variantni tanlagan. Javobsiz qolgani alohida yoziladi (`hardestQuestion` dagi qoida bilan bir xil). Tartib `xato / (tushgan + 2)` bo'yicha: savollar har xil tushadigan xonada bir kishidan bittasi adashgan savol hammasidan oldinga o'tib ketmaydi.
- **TZ'dan farq: hammasi SQL bilan emas.** Ro'yxat, o'rtacha va tugatmaganlar SQL'da. Eng qiyin savollar esa JavaScript'da: har urinishda variantlar boshqa tartibda va u `question-order.ts` da ochiladi, SQL'da ikkinchi nusxasi yozilsa, bir kun kelib ikkalasi farq qilardi. Javoblar 25 tadan o'qiladi, orasida server boshqa so'rovlarga javob beradi. AI yo'q.
- **Hozirgi kalit bilan.** Egasi javobni tuzatgan bo'lsa (DEC-037), tahlil ham tuzaladi, reytingdagi ballar esa o'zgarmaydi.
- **Chegara (Q3)**: `room_analysis_people` 5 / 5 / 99999 / 99999, yechganlar soni bo'yicha. Tahlil, Excel va yangi test shunga kiradi. Xona, reyting va muddat bepul. Admin panelda o'zgaradi. Bazadagi tariflarda bu maydon yo'q bo'lsa, shu qiymatlar olinadi.
- **Excel**: ism-familiya, natija, vaqt, holati. Telegram ID va javoblar yo'q. Ism matn bo'lib yoziladi, `=` bilan boshlansa ham formula bo'lmaydi. Telegram ichida fayl yuklash har telefonda ishlamaydi, shuning uchun Mini App'da uni bot shaxsiy chatga yuboradi.
- **"Xatolardan yangi test"** odatdagi `publish()` dan o'tadi: havola bilan ochiladi, testlar limitiga kiradi, rasmlar va izohlar ko'chadi. Xona ochgan odam test muallifi bo'lmasligi ham mumkin: u bu savol va javoblarni tahlilda baribir ko'radi.
- **Maxfiylik.** Xonaga kirishdan oldin "Natijangizni xona egasi ko'radi" yoziladi, Maxfiylik sahifasi yangilandi. Shu yangilanishgacha kirganlar bu yozuvni ko'rmagan: ularning ismi va natijasi oldin ham guruhda ko'rinardi, yangisi familiya, sarflangan vaqt va tugatmagani.
- **Migratsiya 020** bitta ustun qo'shadi. Eski, yangi, eski, yangi versiya bitta bazada navbat bilan yuritildi. Eski versiya muddatni bilmaydi: o'sha payt tugagan natijalar reytingga kiradi va qaytgandan keyin ham qoladi.
- **O'lchov** (500 savolli test). 30 kishi 21 ms, 300 kishi 127 ms, 1000 kishi 470 ms, shundan bir urinishda ko'pi bilan 19 ms band qiladi. 20 000 xonadan yopiladiganini topish 3 ms.
- **Eski test o'zgarmadi.**
- **Sinaldi.** `m26-xona` (22 ta), `e2e/xona` 390, 768 va 1440 px da, Mini App'da bitta. Haqiqiy guruhdagi "Yopilgan" tahriri va botdan kelgan Excel haqiqiy Telegram'da sinalmadi.

## [DEC-039] Do'st taklifi, OTM va fan bo'limlari, takror testlar (v6/F6)
- **Taklif shartlari** `plan-defaults.ts` dagi `REFERRAL` da: 3 ta do'st, 7 kunlik Start, ko'pi bilan 4 marta (Q4). Sayt, bot va admin panel sonni shu yerdan oladi.
- **Qachon do'st hisoblanadi.** Hisob shu havola bilan birinchi marta ochilgan (oldin kirgan odam sanalmaydi), odam birinchi to'liq urinishini tugatgan va unda kamida 10 ta javob bor (kichikroq testda hammasi). O'zini o'zi taklif qilib bo'lmaydi, bir do'st bir marta sanaladi. Kod Telegram imzolagan `start_param` dan olinadi, so'rov tanasidan emas.
- **Mukofot do'stlar soniga moslanadi**, har safar qayta hisoblanadi: ikki marta berilmaydi. `activateSubscription()` orqali beriladi, `source = 'referral'`. Pullik tarifi bor odamda navbatga turadi.
- **Bekor qilish.** Admin bitta do'stni yoki hammasini hisobdan chiqaradi. Mukofotga yetmay qolsa, uning **ishlatilmagan** kunlari qaytib olinadi. Mukofot va to'langan kunlar bitta obunada ketma-ket turadi, shuning uchun mukofot kunlarining obunadagi oxiri ham saqlanadi (`until_ms`): undan keyin sotib olingan kunlarga tegilmaydi. Qaytarsa, olingan kunlar qaytadi. Hammasi jurnalga yoziladi.
- **Do'stning ismi taklif qilganga ko'rsatilmaydi**, faqat soni. Admin ism va birinchi test natijasini ko'radi: soxta hisob bir necha soniyada topshirilgan testdan bilinadi. Maxfiylik sahifasi yangilandi.
- **Soxta hisobdan himoya chegarasi.** Bir odam bir nechta Telegram hisobi ochsa, dastur buni o'zi bilolmaydi. Shuning uchun chegara 4 marta va admin ro'yxati bor.
- **Havola** botning asosiy Mini App'i yoqilgan bo'lsa ilovani, bo'lmasa bot chatini ochadi (`?start=ref_…`). Ikkalasi ham hisoblanadi. Bot ulanmagan bo'lsa bo'lim ko'rinmaydi.
- **OTMlar ro'yxati** bazada: 148 ta, admin qo'shadi, nomini o'zgartiradi, yashiradi. Ro'yxatda yo'q OTM testga yozilmaydi, erkin matn bir OTMni o'n xil qilib yuborardi. Fan esa erkin yoziladi (142 tasi taklif qilinadi): odamlar yozgan fan taklifga uch xil odam yozgandan keyin chiqadi.
- **Bo'lim** `/library/<otm>/<fan>` kamida 3 ta **turli** ommaviy test bilan ochiladi. Kam bo'lsa API 404 qaytaradi, sahifa `noindex` va `sitemap.xml` ga kirmaydi. Shart bajarilsa o'z sarlavhasi, kanonik manzili va kutubxonada havolasi bor.
- **TZ'dan farq: fayl izi.** Yuklangan faylning o'zi yoki uning xeshi hech qachon saqlanmagan, eski testlar uchun uni qayta hisoblab bo'lmaydi. Shuning uchun iz savollar mazmunidan olinadi: savol, variantlar va to'g'ri javob, tartibi hisobga olinmaydi. Shu tufayli eski testlar ham birlashdi va bir fayl `.docx` va `.txt` holida yuklansa ham bitta ko'rinadi. Qo'lda yozilgan testda iz yo'q. Savollarining yarmi yoki ko'pi faqat rasm bo'lsa, iz qo'yilmaydi: matni bir xil, rasmi boshqa testlar birlashib ketmasin.
- **Bir xil testlar** ro'yxat, son, bo'lim va `sitemap.xml` da bitta: eng ko'p yechilgani, teng bo'lsa eng oldingisi. Qolganlari o'chmaydi, havolasi va egasidagi ro'yxatda turaveradi. Nusxa (fork) asli bilan bitta sanaladi, savollarining yarmidan ko'pi o'zgartirilsa alohida bo'ladi.
- **"Fan" maydonining nomi "Yo'nalish" bo'ldi**: endi "Fan nomi" alohida maydon, ikkalasi yonma-yon chalkashtirardi. Qiymatlari o'zgarmadi.
- **Migratsiya 021** faqat ustun, jadval va indeks qo'shadi. Eski, yangi, eski, yangi versiya bitta bazada navbat bilan yuritildi. Eski versiya paytida yaratilgan testda iz bo'lmaydi: u takror bo'lsa ham alohida ko'rinadi.
- **O'lchov** (5000 ommaviy test, 60 000 urinish). Kutubxona ro'yxati 43–69 ms, sanash 34 ms, bo'lim 0,9 ms, bo'limlar ro'yxati 29 ms, `sitemap.xml` 58 ms. Oldin sanash 4 ms edi: takrorlarni topish shuncha vaqt oladi.
- **Eski test o'zgarmadi.**
- **Sinaldi.** `m27-osish` (31 ta), `e2e/osish` 390, 768 va 1440 px da, Mini App'da bitta. Haqiqiy Telegram'da havola bilan kirish sinalmadi.

## [DEC-040] Ishonchlilik: xato xabari, haftalik hisobot, kesh, token (v6/F7)
- **Rasm va cheklar zaxirasi** (1-band) F2 da qilingan (DEC-036): haftada bir marta faqat yangi fayllar, tiklash `RUNBOOK.md` 4-bo'limda va `m13-deploy` da. Bu bosqichda faqat tekshirildi.
- **Xato xabarida matn yo'q.** Xatoning o'z matnida fayl nomi, savol, manzil yoki kalit bo'lishi mumkin va uni ishonchli tozalab bo'lmaydi. Shuning uchun matnga umuman qaralmaydi: turi, kodi, manzil andozasi (`GET /api/quizzes/:id`), koddagi joyi va soni yoziladi. To'liq matn server jurnalida, olti belgili raqam bilan topiladi.
- **Guruh**: qayerda chiqqani, turi va koddagi joyi. Bir guruh soatiga bir marta, hammasi daqiqasiga ko'pi bilan bitta xabarda. Ro'yxat bazada emas, `DATA_DIR/xatolar.json` da: baza ochilmasa ham, server yiqilsa ham xabar ketadi. Migratsiya yo'q.
- **Nima xato deb sanaladi.** 500 javoblari, fon ishlari, to'lovni yakunlash, botning kutilmagan xatosi, serverning yiqilishi va ishga tushmasligi. Sanalmaydi: 4xx, buzuq fayl, Telegram'ning kundalik rad javoblari, Gemini xatolari (admin panelda alohida ko'rinadi).
- **500 javoblarining matni o'zgarmadi.** Faqat ular endi jurnalga ham yoziladi: oldin ko'pi izsiz yo'qolardi.
- **Haftalik hisobot** o'tgan dushanbadan yakshanbagacha, Toshkent vaqti bilan, undan oldingi hafta bilan yonma-yon. "Qaytganlar" shu haftadan oldin ro'yxatdan o'tib, shu haftada biror ish qilganlar. Yuborilgani bazada belgilanadi, ikki marta ketmaydi.
- **Kesh** (Q5, egasi ruxsat berdi): jami 200 MB ga yetganda 60 kun ishlatilmagan yozuvlar o'chadi. To'lmagan bo'lsa, eskisiga ham tegilmaydi. O'lchov: 85 MB (750 ta) yozuv 0,6 soniyada o'chdi, server bir urinishda ko'pi bilan 34 ms band bo'ldi. Keyin bo'lak ikki baravar kichraytirildi.
- **Token.** Saytda access token endi faqat ochiq sahifaning o'zida turadi, sahifa ochilganda httpOnly cookie bilan yangisi olinadi. `localStorage` da "kirgan" degan belgi (ism va ID) qoladi. So'rovlar avvalgidek `Authorization` bilan ketadi: server yo'llari o'zgarmadi. `/api/auth/refresh` javobiga `user` qo'shildi, xolos.
- **Nega so'rovlar ham cookie'ga o'tkazilmadi.** Telegram Web Mini App'ni begona sayt iframe'ida ochadi, SameSite cookie u yerga bormaydi. Token xotirada tursa, sayt ham, Mini App ham bitta yo'ldan yuradi.
- **Mini App alohida tekshirildi**: ilova `web.telegram.org` sahifasidagi iframe'da ochildi, cookie bormadi, `localStorage` yopiq edi, test oxirigacha yechildi.
- **Narxi.** Kirgan odam sahifani yangilaganda birinchi so'rovlar sessiya tiklanishini kutadi (bitta qisqa so'rov). Bu yangilanishda hech kim qayta kirmaydi: cookie'lar oldindan bor. Lekin shundan **oldingi** versiyaga qaytilsa, saytdagi hamma qayta kirishi kerak bo'ladi.
- **O'zgargan testlar.** `e2e/admin`, `izoh`, `oqim`, `osish`, `rasm`, `xona`: sessiyani `localStorage` ga token yozib ochardi, talab esa aynan shuni olib tashlaydi. Endi `e2e/kirish.ts` haqiqiy kirishdagidek ikkita cookie qo'yadi. Tekshiruvlarining o'zi o'zgarmadi. Server testlaridan birortasi o'zgarmadi.
- **Sinaldi.** `m28-ishonch` (26 ta), `e2e/sessiya` 390, 768 va 1440 px da, Mini App'da ikkita yangi. Xato xabari va hisobot haqiqiy Telegram'ga yuborilmadi.

## [DEC-041] Telegram quizi: hamma savol sig'adi, shaxsiy chatda to'liq quiz (v6/F8.1 va F8.2)
- **Tartib.** Topshiriq `docs/TZ_V6_QUIZ.md`. Guruhdagi jonli quiz (F8.3) egasi tasdiqlagandan keyin. Shuning uchun natijada `Guruhda o'ynash` tugmasi hali yo'q: bosilganda hech narsa ochilmasdi. `live_games`, `live_answers` jadvallari va `bot_polls.game_id` ham F8.3 bilan keladi.
- **Tekshirildi.** TZ'dagi son to'g'ri: 1197 savolning 1092 tasi so'rovnomaga sig'adi, 105 tasi sig'masdi. Endi hammasi chiqadi, eng uzuni 671 belgi.
- **Savolning uch ko'rinishi** (`src/bot/poll.ts`). Sig'sa so'rovnomaning o'zi, bitta rasmi ham shuning ichida. Uzun matn, bir nechta rasm yoki rasmli variantda avval to'liq matn, ostidan variantlari harf bo'lgan so'rovnoma. 4096 belgidan yoki 12 variantdan ko'pi olinmaydi, soni oxirida aytiladi.
- **Izoh** so'rovnomada 200 belgigacha. Uzuni "To'liq izoh ilovada." bilan tugaydi: kesilgani yashirilmaydi.
- **`description` ishlatilmadi.** Bot API 9.6 dan bor, 1024 belgi. TZ uni haqiqiy telefonda qulay ko'rinsa olishni aytadi, bu esa hali ko'rilmagan. Hozir alohida xabar ketadi. Variant ichidagi rasm ham API'da bor (10.0), lekin TZ rasmlarni xabarda berishni aytadi.
- **Holat bitta jadvalda** (`bot_quizzes`, migratsiya 22): qaysi savolda, qaysi qismi yuborilgan, keyingi qadam vaqti. Server qayta yonsa, taymer o'sha joydan davom etadi. Taymer bitta, har soniyada, faqat vaqti kelgan qatorlarni o'qiydi.
- **Uzilishlar.** 429 da `retry_after` kutiladi, tarmoq xatosida 5 soniyadan keyin qayta yuboriladi, uzun matn ikki marta kelmaydi. Telegram bitta savolni rad etsa, u "faqat ilovada" deb sanaladi, ketma-ket uchtasini rad etsa, quiz to'xtab turadi.
- **Natija so'ralgan savollardan.** 50 tadan 18 tasida to'xtagan odam natijani 18 tadan ko'radi, urinishda ham shu 18 tasi qoladi. Birorta javob bo'lmasa, urinish saqlanmaydi. Javobsiz savol alohida sanaladi va `Xatolarim` ga tushmaydi.
- **To'xtab turish.** Vaqtli quizda ketma-ket ikki javobsiz savoldan keyin. `Davom etish` ikkalasini ham qaytadan so'raydi.
- **Kechikkan javob olinadi.** Vaqti o'tgan so'rovnomani Telegram'ning o'zi yopadi. Demak javob vaqtida berilgan, serverga kech yetgan.
- **`Yangilari`** hali ko'rilmagan savollar, **`Xatolarim`** ochiq xatolar (tarif qoidasi o'zgarmadi). `Xatolarim` quizida to'g'ri topilgan savol ro'yxatdan chiqadi, aks holda o'sha savollar qayta-qayta kelardi. Oddiy quizda avvalgidek chiqmaydi.
- **Bir odamda bitta quiz.** Yangisi boshlansa, eskisi shu joyida yakunlanadi va javoblari saqlanadi. Sozlash oynasi buni oldindan aytadi.
- **Eski xabarlar.** Suhbatda qolgan `Botda 10 ta savol` tugmasi avvalgidek 10 ta savol beradi. Yangilanish paytida ochiq turgan eski quiz birinchi javobda yangi tartibga o'tadi.
- **Orqaga qaytish.** Bitta bazada eski va yangi versiya olti marta almashtirildi, har safar quiz o'rtasida: savollar uzilmadi. Bu sinov bitta xatoni topdi: eski versiya jadvaldagi o'rinni surmagani uchun quiz qotib qolardi, tuzatildi. Eski versiyada vaqt yurmaydi, quiz javob kelgandagina davom etadi.
- **Tezlik** (1197 savolli test, Windows): sozlash oynasi 10 ms, boshlash 42 ms, javobdan keyingi savolgacha 14 ms, to'xtatish 48 ms. Telegram'ning o'z vaqti kirmagan.
- **Voronka o'zgarmadi.** `tg_quiz_start` va `tg_quiz_finish` hodisalari yoziladi, admin paneldagi qadamlarga qo'shilmadi.
- **O'zgargan testlar** (talab ataylab o'zgargan). `m17-bot-look` va `m4-bot`: tugma nomi va u ochadigan sozlash oynasi, uzun savol endi tashlab yuborilmaydi, to'liq matni bilan keladi. `m24-rasm`: faqat test nomi. TZ yangi testni `m28` deb ataydi, bu raqam F7 da band bo'lgan, shuning uchun `m29-tg-quiz`.
- **Yo'lakay tuzatildi** (quizga aloqasi yo'q, F3 dan beri bor). Egasi javobni tuzatganda "Tuzatildi" yozuvi server javobidan oldin chiqardi. Endi saqlanguncha "Saqlanmoqda…" turadi. `e2e/izoh` shu sabab ba'zan yiqilardi, test o'zgarmadi.
- **Sinalmadi.** Haqiqiy Telegram: rasmli so'rovnomaning eski ilovalardagi ko'rinishi, uzun savolning telefondagi ko'rinishi, vaqtli quiz.

## [DEC-042] Guruhda jonli quiz (v6/F8.3)
- **Migratsiya 23.** TZ 22 deydi, bu raqam F8.2 bilan chiqib bo'lgan. TZ'dagi ikki jadval yoniga ikkitasi qo'shildi: `live_players` (ism odam bo'yicha bir marta, "Tayyorman" bosgani) va `live_sends` (guruhga oxirgi daqiqada ketgan xabarlar).
- **O'yin xabarlarini faqat taymer yuboradi** (`src/bot/live-game.ts`). Tugma va javoblar bazaga yozadi, xolos. Shuning uchun bitta savol ikki joydan ikki marta ketmaydi va server istalgan paytda qayta yonishi mumkin.
- **Daqiqada 18 ta xabar**, Telegram chegarasi 20. Ikkitasi guruh xonasining xabariga qoldirildi. Kutish xabarini tahrirlash ham sanaladi. Sanoq bazada: server qayta yonsa ham Telegram sanashda davom etadi. Uzun savolning matni va so'rovnomasi birga sig'masa, ikkalasi ham kutadi.
- **Hamma javob berdi.** "Tayyorman" bosganlarning oxirgisi javob bergach 1,5 soniya kutiladi: u ham to'g'ri javobni ko'rib olsin. Vaqt tugagach yana 2 soniya kechikkan javob kutiladi.
- **Boshlash** faqat kutish xabarini ochgan odamda. U o'zi ham "Tayyorman" bosadi: o'ynamaydigan o'qituvchi bo'lishi mumkin. Guruhning yashirin admini ochgan bo'lsa, istalgan admin boshlaydi. To'xtatish tugma yoki `/stop` bilan. Boshqa odamning `/stop` iga bot javob yozmaydi.
- **Adminlar** `getChatAdministrators` dan. `getChatMember` bot admin bo'lmaganda kafolatlanmagan, bot esa admin huquqini so'ramaydi.
- **Oraliq natija** har 10 savolda, yangisi chiqsa eskisi o'chadi.
- **Teng ball.** To'g'ri javoblarga ketgan vaqti kam odam oldinda. Shoshib xato bosish foyda bermaydi.
- **Server o'chib yonsa** o'yin o'sha savoldan davom etadi. 10 daqiqadan uzoq o'chiq tursa, shu paytgacha bo'lgan natija bilan tugaydi.
- **Hisob ochilmaydi.** Guruhdagi gap, tugma va javob hisob ochmaydi. Ilgari guruhdagi har qanday tugma va botga yetib kelgan xabar ochardi, bu ham to'xtatildi: odam botga o'zi yozsa yoki buyruq bersa ochiladi. Hisobi yo'q odamning ismi va javobi 30 kundan keyin o'yin bilan birga o'chadi.
- **`Xatolarimni yechish` yangi odamda.** Tugmani bosib o'zi kirsa, shu testdagi guruh javoblari uning tarixiga o'tadi, aks holda yechadigan xatosi bo'lmasdi. Tarif qoidasi o'zgarmadi.
- **Tarixga yozish.** Hisobi bor odamga bitta urinish (`mode = study`, `scope = bot`), guruhga chiqqan hamma savol bilan. Javob bermagani javobsiz turadi va `Xatolarim` ga tushmaydi. Reyting, xona va imtihon natijalariga kirmaydi.
- **Yopiq test.** Faqat egasi ocha oladi va savollar guruhga ko'rinishiga rozi bo'ladi. Natijada ilova tugmalari chiqmaydi: guruhdagilar testni baribir ocholmaydi.
- **Yashirin admin guruh nomidan bergan javob** hisobga olinmaydi: Telegram kimligini aytmaydi.
- **Yo'lakay topildi va tuzatildi** (F8.2 dan beri saytda bor edi). So'rovnoma javobida grammY `ctx.from` bermaydi. Shu sabab hamma odamning javobi bitta navbatda turardi: birovga savol sekin yuborilsa, qolganlar kutardi. Bloklangan odamning javobi ham olinardi. Endi har odamniki o'z navbatida, bloklanganniki olinmaydi.
- **Orqaga qaytish.** Bitta bazada eski va yangi versiya olti marta almashtirildi: shaxsiy quiz ham, guruh o'yini ham davom etdi. Eski versiya guruh javoblarini e'tiborsiz qoldiradi va yiqilmaydi.
- **Tezlik** (Windows, 20 ta o'yin, har birida 100 kishi): bitta javob 3,4 ms, uning 2,4 ms diskka yozish. Natijani tarixga yozish har odamga 16 ms, orasida boshqa so'rovlarga navbat beriladi. Ish yo'qda taymer 0,05 ms.
- **O'zgargan testlar** (talab ataylab o'zgargan). `m17-bot-look` va `m29-tg-quiz`: test kartasi va natijada `Guruhda o'ynash` tugmasi paydo bo'ldi. DEC-041 da u F8.3 bilan kelishi yozilgan edi.
- **Sinalmadi.** Haqiqiy guruh: so'rovnoma vaqtining telefonda ko'rinishi, 429 ning haqiqiy qiymati, Mini App tugmalari.

## [DEC-043] Promokodni odam ishlata oladi (v6/F9.1)
- **Topshiriq** `docs/TZ_V6_F9.md`. Migratsiya kerak bo'lmadi. TZ "23 dan" deydi, lekin 23 F8.3 da ishlatilgan: F9.2 va F9.3 24 dan boshlaydi.
- **Uch yo'l, bitta qoida.** Havola (`promo_<KOD>`), bot (`/promokod`, `Promokodim bor`) va sayt bitta `promoOffer()` dan o'qiydi (`src/lib/promos.ts`). U kod nima berishini aytadi va hech narsani sarflamaydi. Saytda kod manzilda turadi (`/pricing?promo=KOD`): kirib qaytilsa va sahifa yangilansa ham saqlanadi. Mehmon kodi brauzerda ham qoladi, u boshqa sahifadan kirsa ham yo'qolmaydi.
- **Bepul kun** faqat `Ha, ochish` bosilgandan keyin. Odamda yuqoriroq tarif bo'lsa, kunlar u tugagach boshlanadi, bu so'rashdan oldin yoziladi.
- **Chegirma** `orders.amount` ga server tomonda yoziladi, klient faqat ko'rsatadi. Kartaga o'tkazishda avval buyurtma ochiladi, karta raqami shundan keyin chiqadi: odam pulni o'tkazib bo'lgach kod eskirib qolmasin.
- **Stars.** Narxi alohida maydonda, chegirma unga qo'llanmaydi. Promokod bilan Stars taklif qilinmaydi, server ham rad etadi. Stars yagona usul bo'lsa, buni odamga aytamiz.
- **Bir odam, bir kod, bir marta.** Bitta kod bilan ikkita arzon buyurtma ochib, ikkalasini to'lash mumkin edi. Endi ikkinchisi pul yechilishidan oldin to'xtaydi (Click Prepare, Payme CheckPerform, Telegram pre-checkout, chek yuborish). Pul Telegram'da o'tib bo'lgan yoki chekni admin tasdiqlagan bo'lsa, buyurtma baribir yopiladi: olingan pul evaziga tarif beriladi.
- **To'lanmagan buyurtma kodni sarflamaydi.** Buyurtma ochilgandan keyin muddat tugasa ham, o'sha summa amal qiladi: odam shu narxni ko'rgan. Soni tugagan bo'lsa, Click, Payme va Telegram to'lovi pul yechilishidan oldin to'xtaydi. Karta cheki esa qabul qilinadi: pul allaqachon o'tgan.
- **Tanlab topishga qarshi.** Kirgan odamga soatiga 20 urinish. Sayt, Mini App, bot va kodli buyurtma bitta hisobda. Mehmonga IP bo'yicha 100: yotoqxonada yuzlab odam bitta IP'da. Hisob xotirada, server qayta yonsa noldan boshlanadi. Botdagi tugmada turgan kod faqat yaroqsiz chiqsa sanaladi.
- **Bor kod qayta yaratilmaydi.** `INSERT OR REPLACE` eski kodni yangi raqam bilan almashtirardi: hisobi nolga tushar, ishlatganlar yana ishlata olardi. Endi 409 "Bu kod bor".
- **O'chirilgan kod** nomi bilan yangisi yaratilsa, oldin ishlatganlar yana ishlata oladi. Admin oynasida yozib qo'yildi, `To'xtatish` tavsiya qilinadi.
- **Yo'lakay topildi va tuzatildi.** Bot Click va Payme havolasiga buyurtma summasini emas, tarif narxini yozardi. Promokodsiz ikkalasi teng, shuning uchun sezilmagan. Promokod bilan to'lov "Summa noto'g'ri" deb rad etilardi.
- **Bot holati.** Kod kutilayotgani usta holatiga yozilmaydi: fonda tuzilayotgan AI testi yo'qolib qolardi. Server qayta yonsa, odam tugmani yana bosadi.
- **Test yordamchisi.** `tests/helpers/server.ts` portni 20000 dan yuqoridan tanlaydi. Windows 1720 yoki 6000 kabi portni ham berardi, `fetch` esa ularni "bad port" deb rad etadi va test sababsiz yiqilardi. Tekshiruvlar o'zgarmadi.
- **Sinalmadi.** Haqiqiy Telegram'da havolani bosish, haqiqiy Click yoki Payme to'lovi.

## [DEC-044] Loyiha muallifi va botga savol (v6/F9.2)
- **Topshiriq** `docs/TZ_V6_F9.md`. Migratsiya 24: bitta jadval (`support_messages`).
- **Ma'lumot** `app_settings` da (`about`), admin panelning `Loyiha haqida` bo'limida to'ldiriladi. `Ko'rsatish` standart o'chiq. O'chiq bo'lsa: `/muallif` noma'lum buyruq kabi, `/about` 404 sahifasi, `/contacts` avvalgidek, xaritada (sitemap) va Footer'da yo'q.
- **Pochta** havolalar ro'yxatiga yoziladi (5 talik hisobda). TZ "faqat https:// va t.me" deydi, lekin pochtani ham so'raydi. Pochtani o'zimiz `mailto:` qilamiz, odam boshqa turdagi manzil kirita olmaydi. `https://google.com@boshqa.uz` ko'rinishidagi aldamchi havola ham rad etiladi.
- **Rasm** savol rasmlari yotadigan `media/` da, haftalik nusxaga ham kiradi. Savolda turmagan rasmlarni o'chiradigan tozalash endi bu rasmga tegmaydi. GIF olinmaydi: Telegram uni surat deb yubormaydi.
- **`/contacts`** muallif yoqilganda uning Telegrami, kanali va havolalarini ham ko'rsatadi. Pochta kiritilmagan bo'lsa, `support@quizgen.uz` qoladi.
- **Savolga javob.** Adminga borgan har nusxaning raqami bazaga yoziladi, javob kimga borishi faqat shundan olinadi. Xabar matnidagi ID ga ishonilmaydi: uni odamning o'zi yozishi mumkin. Javob paytida odam hali ham adminmi, qayta tekshiriladi.
- **Savol matni saqlanmaydi.** Bazada faqat kim, qachon va qaysi xabar. Maxfiylik sahifasiga yozildi.
- **10 daqiqa** endi bazadan hisoblanadi, server qayta yonsa ham amal qiladi. `/paysupport` hisobi alohida: to'lov muammosi oddiy savol ortidan kutib qolmasin.
- **Savol o'rniga rasm** kelsa, matn so'raladi: aks holda u to'lov cheki bo'lib ketardi. `/` bilan boshlangan javob esa odamga bormaydi, buyruq bo'lib bajariladi (`/refund`).
- **Buyruqlar ro'yxati** beshtaligicha qoldi: `/muallif` ishlaydi, Yordam ekranida tugmasi bor, menyuda yo'q.
- **Sinalmadi.** Haqiqiy Telegram'da rasm va reply.

## [DEC-045] Majburiy obuna (v6/F9.3)
- **Topshiriq** `docs/TZ_V6_F9.md`. Migratsiya 25: `gate_channels` (kanallar), `gate_asks` (kimdan so'ralgani va kim qo'shilgani), `gate_waits` (obunani kutib turgan fayllar). Standart o'chiq, `Qachon so'ralsin`: `Ikkinchi fayldan`.
- **Bitta qaror joyi**: `gateFor` (`src/services/gate.ts`). Bot, sayt va Mini App shundan so'raydi. Sayt 403 va `SUBSCRIBE` kodini oladi, o'chiq bo'lsa API javoblari avvalgidek.
- **Nima to'siladi.** `Ikkinchi fayldan` va `Birinchi fayldan` da faqat fayl. Matn, AI va qo'lda yozilgan test `Boshidan` da to'siladi: TZ birinchi ikkitasida faqat faylni aytadi.
- **Birinchi fayl** `file_upload` voqeasidan bilinadi: savoli topilgan birinchi fayl. O'qilmagan fayl hisobga kirmaydi, bot va saytning hisobi bitta.
- **Hech qachon to'silmaydigan yo'llar** `gateFor` ni chaqirmaydi: ro'yxat alohida yozilmagan, u yerda tekshiruvning o'zi yo'q. Har bandi testda eng qattiq sozlama bilan yuriladi.
- **"A'zo bo'ldim" yangidan so'raydi.** TZ "a'zo emas" natijasini 30 soniya eslab turishni aytadi. Odam kanalga 10 soniyada qo'shilib qaytadi, eski natija unga "hali a'zo emassiz" derdi. Shuning uchun 30 soniya fayl yuborishda ishlaydi, tugma esa Telegram'dan qayta so'raydi, ko'pi bilan 3 soniyada bir marta.
- **Bilib bo'lmasa, odam o'tadi.** Telegram 4 soniyada javob bermasa, xato qaytarsa yoki bot admin bo'lmasa. "A'zo emas" degan javobga ham bot o'sha yerda admin bo'lsagina ishoniladi: odam to'xtatilishidan oldin botning adminligi tekshiriladi (daqiqasiga bir marta). Nosoz kanal bir daqiqa qayta so'ralmaydi.
- **Adminga bitta xabar**: nosozlik boshlanganda. Uzilib-ulanib tursa ham bir kunda bittadan ko'p emas. Telegram bitta odamni tanimagani nosozlik emas.
- **Fayl qayta so'ralmaydi.** Botda faylning Telegram raqami bazada turadi (ko'pi bilan 10 ta, 7 kun), server qayta yonsa ham yo'qolmaydi. Bir nechta fayl kelsa ham so'rov bitta xabar. Saytda fayl sahifaning o'zida turadi.
- **"Ketdi"** (`gate_leave`): so'rovni ko'rib, bir kunda a'zo bo'lmagan odam. Buni server yozadi, shuning uchun u qaytganlar hisobiga (voronka va haftalik hisobot) kirmaydi.
- **Xususiy kanal** -100 raqami yoki undagi post havolasidan (`t.me/c/...`) topiladi. Bot kanalning taklif havolasini ko'rsa, uni yozish shart emas.
- **Maxfiylik sahifasiga** a'zolik so'ralishi yozildi.
- **Sinalmadi.** Haqiqiy kanal va haqiqiy `getChatMember`.
