# QUIZGEN v4 — Takomillashtirish TZ (Claude Code uchun)

> **Qanday ishlatiladi:** bu faylni repozitoriyga `docs/TZ_V4.md` qilib qo'ying, `CLAUDE.md`ni esa repozitoriy ildiziga joylang. Keyin Claude Code'ga quyidagini yozing:
>
> ```
> docs/TZ_V4.md ni to'liq o'qi. Avval docs/TZ_FULL.md, docs/DECISIONS.md, docs/PROGRESS.md ni ko'rib chiq.
> F0 bosqichidan boshla. Har bir bosqich oxirida to'xta, qabul mezonlarini tekshir va menga qisqa hisobot ber.
> ```

---

## 0. Kontekst

QUIZGEN v3 — O'zbekiston OTM talabalari uchun HEMIS test fayllarini testga aylantiruvchi platforma. Stek: React 19 + Vite 6 + Tailwind v4 (frontend), Node 22 + Express 4 + `node:sqlite` WAL (backend), Telegram Bot (long polling) + Telegram Mini App (TMA), Gemini AI, Click/Payme/qo'lda to'lov. M0–M9 bosqichlari yakunlangan, 59 ta test bor.

**Ishlab chiqarish muhiti (o'zgarmas cheklov):** 1 vCPU, 1 GB RAM, 20 GB NVMe, TAS-IX 200 Mb/s, internet 30 Mb/s, bitta server. Har bir qaror shu cheklovga mos bo'lishi shart.

**Maqsad:** 3 oy ichida (dekabr–fevral, yanvardagi qishki sessiya eng yuqori yuklama bo'ladi) barqaror ishlaydigan, AI xarajati nazorat ostida bo'lgan va **Telegram Mini App'i native ilovadek his qilinadigan** mahsulot.

### Qilinmaydigan ishlar (non-goals)
- Stekni almashtirmang: Postgres, Next.js, Redis, mikroservislar yo'q. SQLite qoladi.
- Yangi og'ir kutubxona qo'shmang (har biri uchun gzip hajmini asoslab bering). Faqat tiplar uchun `@twa-dev/types` ruxsat etiladi.
- Tarif narxlarini o'zgartirmang: limitlar va narxlar `src/lib/entitlements.ts`/env orqali sozlanadigan bo'lsin, qiymatlarni egasi hal qiladi.
- UI matnlari o'zbek tilida (lotin) qoladi.

---

## F0 — Production blokerlari (birinchi navbatda)

Shu bosqich tugamaguncha boshqasiga o'tilmaydi.

| # | Muammo | Joy | Talab |
|---|---|---|---|
| F0.1 | Production'da frontend 404: bundle `dist/server.js` ichida `__dirname` = `dist`, kod esa `dist/dist/index.html`ni qidiradi | `server.ts` ~2226 | `distPath`ni to'g'ri aniqlang (`path.basename(__dirname) === 'dist' ? __dirname : join(__dirname,'dist')`). `npm run build && npm start` dan keyin `/` 200 qaytarishini test bilan isbotlang |
| F0.2 | Noma'lum `/api/*` so'rovlari javobsiz osilib qoladi | `app.get('*')` | `/api/*` uchun JSON 404 qaytaring |
| F0.3 | Nginx orqasida hamma IP `127.0.0.1` bo'lib qoladi va rate-limit butun sayt uchun umumiy bo'ladi | `server.ts` | `TRUST_PROXY` env (default `1`) → `app.set('trust proxy', ...)` |
| F0.4 | Backup ishlab turgan WAL faylni `copyFileSync` bilan nusxalaydi | `scripts/backup.ts` | `VACUUM INTO` ishlating, yaxlitlikni nusxada tekshiring |
| F0.5 | `node:sqlite` xato bersa, tizim jimgina JSON fallback'ga o'tadi | `src/lib/db.ts` ~482 | Production'da fail-fast (jarayon xato bilan to'xtaydi), fallback faqat dev/testda |
| F0.6 | `/health` yo'q | — | `GET /api/health` → `{ok, db, uptime, version, memoryMB}`, auth talab qilmaydi |
| F0.7 | 15 MB fayl `memoryStorage`da, `pdf-parse`/`mammoth` yagona CPU yadrosini band qiladi | `multer` sozlamasi | Limit `MAX_UPLOAD_MB` env (default 5). Parse'ni `worker_threads` ichida 1–2 tadan ko'p bo'lmagan navbat bilan bajaring, 20 soniyalik timeout qo'ying. Navbat to'lsa 429 va o'zbekcha xabar qaytsin |
| F0.8 | Graceful shutdown yo'q | `server.ts` | SIGTERM'da polling'ni to'xtating, so'rovlarni yakunlang, DB'ni yoping |
| F0.9 | Global unhandled rejection'lar | — | `process.on('unhandledRejection')` loglansin, jarayon yiqilmasin |

**Qabul mezonlari:** `npm run lint`, barcha testlar, `npm run build && npm start` muvaffaqiyatli; `/`, `/library`, `/quiz/x` HTML qaytaradi; `/api/yoq` darhol 404 beradi; F0.1–F0.7 uchun yangi testlar `tests/m10-hardening.test.ts`da.

---

## F1 — AI xarajatini nazorat qilish

Hozirgi holat: model `gemini-2.5-flash`, 100 000 belgigacha kirish matni, Master tarifida kuniga 300 ta AI test. Bitta chaqiruv taxminan $0.02–0.03 turadi, ya'ni Master obunachisi o'z to'lovidan ko'p marta ortiq xarajat qildirishi mumkin.

1. **Model konfiguratsiyasi:** `GEMINI_MODEL` env (default `gemini-2.5-flash-lite`), `thinkingConfig.thinkingBudget = 0`, `maxOutputTokens` cheklovi. Model nomi ikkita joyda takrorlangan (`server.ts` va `quiz-creation.service.ts`), uni bitta `src/services/ai.service.ts` moduliga jamlang.
2. **Kirish hajmi:** `AI_MAX_INPUT_CHARS` env (default 40 000). Matn uzun bo'lsa, foydalanuvchiga "birinchi N sahifa ishlatildi" degan ogohlantirish chiqsin.
3. **Hisob-kitob jadvali** `ai_usage(id, user_id, model, input_tokens, output_tokens, cost_usd_micro, file_hash, created_at)`. Qiymatlar `response.usageMetadata`'dan olinadi.
4. **Global kunlik budjet:** `AI_DAILY_BUDGET_USD` (default 3). Budjet tugasa AI o'chadi, HEMIS parser ishlashda davom etadi, adminlarga Telegram xabari bir marta yuboriladi.
5. **Fayl xeshi bo'yicha kesh:** yuklangan faylning SHA-256 xeshi + parse rejimi bo'yicha natija saqlanadi. Bir xil fayl qayta yuklanganda AI/parse chaqirilmaydi, mavjud savollardan foydalanuvchiga **yangi nusxa (fork)** yaratiladi. Bu bot orqali yuklangan fayllarga ham taalluqli.
6. **Limitlar:** `entitlements.ts`dagi `ai_daily_limit` qiymatlarini env/konfiguratsiya orqali o'zgartiriladigan qiling. Default'lar: free 1, start 5, pro 20, master 40.
7. Admin dashboard'ga "AI xarajati: bugun / 7 kun / 30 kun, eng ko'p sarflagan 10 foydalanuvchi" kartasini qo'shing.

**Qabul:** testlar keshdan qaytishni (AI mock chaqirilmaydi), budjet tugagandagi xatti-harakatni va limitlarni tekshiradi.

---

## F2 — Telegram Mini App'ni "native" darajaga olib chiqish ⭐ (eng muhim bosqich)

### Hozirgi muammolar (kod bo'yicha aniqlangan)
- `src/lib/telegram-tma.ts`da `setBackButton` va `setMainButton` yozilgan, lekin **hech bir sahifada ishlatilmaydi**. `onClick` qo'shiladi, `offClick` esa yo'q, ya'ni ishlatilsa handler'lar to'planib qoladi.
- **Mavzu sinxronlanmagan:** ranglar `#090d16` qilib qattiq yozilgan, `--tg-theme-*` o'zgaruvchilari CSS'da statik. Telegram'ni light mavzuda ishlatadigan foydalanuvchi uchun header, fon va ilova bir-biriga mos kelmaydi. `themeChanged` tinglanmaydi, `setHeaderColor`/`setBackgroundColor`/`setBottomBarColor` chaqirilmaydi.
- **Safe area yo'q:** `App.tsx`dagi `pb-safe` klassi hech qayerda aniqlanmagan. `h-screen` (100vh) ishlatiladi, `viewportStableHeight` esa ishlatilmaydi. iPhone notch va Android navigatsiya paneli kontentni yopib qo'yadi, klaviatura ochilganda layout sakraydi.
- **Deep-link ishlamaydi:** `start_param`/`startapp` umuman o'qilmaydi. Do'stga yuborilgan test havolasi bosh sahifani ochadi.
- **Unumdorlik:** `App.tsx`da 3 ta `blur-[120–140px]` orb, kod bo'ylab 59 ta `backdrop-blur`, `motion` + `canvas-confetti`, bitta 550 KB (140 KB gzip) bundle bor, Admin sahifasi ham shu bundle ichida. Telegram WebView'da arzon Android telefonlarda bu qotish va batareya sarfiga olib keladi.
- TMA ichida suzuvchi bottom-nav test yechish paytida ham ko'rinib turadi, Telegram'ning pastki tugmalari bilan to'qnashadi.
- `Window.Telegram` uchun ikki xil `declare global` bor (`AuthContext.tsx` va `telegram-tma.ts`), tiplar bir-biriga zid.
- `index.html`da `viewport-fit=cover` yo'q, SDK skripti `<head>`da bloklovchi holda yuklanadi.

### F2.1 Arxitektura
- `src/tma/` papkasi: `sdk.ts` (yagona tiplangan wrapper, `@twa-dev/types`; `isVersionAtLeast` tekshiruvlari, eski klientlarda jim degradatsiya), `TMAProvider.tsx` (context: `isTMA`, `platform`, `version`, `theme`, `safeArea`, `startParam`, `isLowEnd`), hook'lar: `useBackButton`, `useMainButton`, `useSecondaryButton`, `useHaptic`, `useClosingConfirmation`, `useTMATheme`, `useViewport`.
- Har bir hook unmount'da `offClick`/`hide` qiladi, handler sizib chiqmasligi kerak.
- Dev rejimida `?tma=mock` parametri `window.Telegram.WebApp` mock'ini yuklasin (`src/tma/mock.ts`, faqat dev bundle'da). Mock `initData` server tomonidan dev kaliti bilan imzolanadi, shunda TMA oqimini oddiy brauzerda va Playwright'da sinash mumkin bo'ladi.

### F2.2 Mavzu va ko'rinish
- Telegram `themeParams` → CSS o'zgaruvchilari (`--tg-bg`, `--tg-secondary-bg`, `--tg-text`, `--tg-hint`, `--tg-link`, `--tg-button`, `--tg-button-text`, `--tg-accent`, `--tg-destructive`, `--tg-section-bg`, `--tg-header-bg`). Tailwind v4 `@theme` token'lari shu o'zgaruvchilarga bog'lanadi.
- Brauzerda saytning o'z brendli qorong'i mavzusi qoladi, TMA'da esa Telegram mavzusi (light **va** dark) ishlatiladi. Ikkalasi ham chiroyli ko'rinishi shart.
- `themeChanged` tinglanadi. Har bir sahifada `setHeaderColor`, `setBackgroundColor` va (7.10+) `setBottomBarColor` mos qiymatlarga qo'yiladi.
- Kontrast WCAG AA bo'lishi kerak (light mavzuda ayniqsa tekshirilsin).

### F2.3 Viewport va safe area
- Balandlik uchun `var(--tg-viewport-stable-height, 100dvh)`, `h-screen` TMA rejimida ishlatilmaydi.
- 8.0+ klientlarda `safeAreaInset` va `contentSafeAreaInset` + `safeAreaChanged`/`contentSafeAreaChanged` hodisalari → `--safe-top/bottom/left/right` o'zgaruvchilari; eski klientlar uchun `env(safe-area-inset-*)`.
- `pb-safe`, `pt-safe` utility'larini haqiqatan aniqlang.
- `index.html`: `viewport-fit=cover`, TMA'da pinch-zoom o'chirilgan; SDK skripti saqlanadi, lekin React render'ni bloklamasin.
- `disableVerticalSwipes()` faqat test yechish va flashcard ekranlarida yoqilsin (boshqa joyda Telegram'ning tabiiy yopilish swipe'i ishlashi kerak).

### F2.4 Navigatsiya
- **BackButton** router bilan integratsiya qilinadi: ichki sahifalarda ko'rinadi va `navigate(-1)` qiladi (tarix bo'sh bo'lsa `/`ga), bosh tab'larda yashiriladi. TMA ichida veb "orqaga" tugmalari yashiriladi.
- **Bottom nav** TMA'da quiz, flashcards, editor va create wizard ekranlarida yashiriladi; safe area'ni hisobga oladi; tab almashganda `selectionChanged` haptic beradi.
- **MainButton / SecondaryButton** (7.10+) ishlatilishi:
  - Quiz: "Keyingi" / oxirgi savolda "Yakunlash" (progress bilan); Secondary: "Belgilash".
  - Create wizard: "Davom etish" / "Test yaratish" (yuklash paytida `showProgress`).
  - Pricing: "{narx} so'm — To'lash".
  - Result: "Qayta yechish"; Secondary: "Ulashish".
  - TMA'da shu ekranlardagi dublikat veb tugmalar yashiriladi.
- **Closing confirmation:** quiz (mavjud), editor va create wizard'da saqlanmagan o'zgarishlar bo'lsa yoqiladi.

### F2.5 Deep-link va ulashish
- `start_param` router'i (`src/tma/startParam.ts`): `q_<slug>` → `/q/:slug`, `quiz_<id>` → `/quiz/:id`, `res_<id>` → `/result/:id`, `ref_<code>` → referal saqlanadi va bosh sahifa ochiladi, `pay_<plan>` → `/pricing?plan=`. Noto'g'ri qiymat xavfsiz tarzda `/`ga yo'naltiriladi (validatsiya bilan).
- Botdagi barcha ulashiladigan havolalar **Direct Link** formatida bo'ladi: `https://t.me/<BOT_USERNAME>/<MINIAPP_SHORTNAME>?startapp=...` (yangi env: `TELEGRAM_MINIAPP_SHORTNAME`). Inline query natijalari va guruh xabarlarida `web_app` tugma o'rniga shu `url` tugma ishlatiladi (`web_app` tugmalari faqat shaxsiy chatda ishlaydi).
- Bot ishga tushganda `setChatMenuButton` (web_app) va `setMyCommands` chaqiriladi.
- "Ulashish": 8.0+ bo'lsa `shareMessage` (server `savePreparedInlineMessage` orqali tayyorlaydi), aks holda `switchInlineQuery` yoki `openTelegramLink('https://t.me/share/url?...')`.
- `addToHomeScreen` (8.0+): 3-muvaffaqiyatli testdan keyin bir marta taklif qilinadi, holat `checkHomeScreenStatus` bilan tekshiriladi.

### F2.6 Kirish (auth) tajribasi
- TMA ichida **/login ekrani hech qachon ko'rinmasligi kerak**. `initData` bilan avtomatik kirish, shu vaqt ichida skeleton UI ko'rsatiladi (spinner emas).
- `initData` 24 soatdan eski bo'lsa (server rad etadi), "Ilovani qayta oching" ekrani va tugma (`close()`) chiqadi, foydalanuvchi cheksiz yuklanish holatida qolmaydi.
- Refresh token cookie TMA WebView'da (ayniqsa iOS'da) ishonchsiz. TMA'da access token muddati tugasa, qayta `initData` bilan jim re-auth qilinadi.
- Ikki xil `declare global` bitta tipga birlashtiriladi.

### F2.7 To'lovlar TMA ichida
- Click/Payme havolalari TMA ichida `openLink` (tashqi brauzer) bilan ochiladi; qaytgach `visibilityChanged`/`activated` hodisasida obuna holati yangilanadi.
- **Telegram Stars** (`XTR`) uchun ixtiyoriy to'lov usuli: `createInvoiceLink` → `openInvoice` → `pre_checkout_query` → `successful_payment` → mavjud `completeOrder` (idempotent). `/paysupport` buyrug'i qo'shiladi. Stars narxlari env'da. Telegram raqamli tovarlar uchun Stars'ni talab qilgan, shuning uchun bu bandni `STARS_ENABLED` flag ortida qiling.

### F2.8 Unumdorlik ("lite" rejim)
- `isLowEnd` aniqlash: `tg.platform === 'android'` va (`navigator.hardwareConcurrency <= 4` yoki `deviceMemory <= 4`), yoki `prefers-reduced-motion`.
- Lite rejimda (va umuman TMA'da): blur orb'lar o'rniga statik gradient, `backdrop-blur` o'rniga yarim shaffof solid fon, `motion` animatsiyalari faqat `transform/opacity` bo'yicha, confetti o'chiriladi yoki 30 zarrachagacha kamaytiriladi, 3D flashcard o'rniga oddiy flip.
- **Code-splitting:** barcha sahifalar `React.lazy`; Admin, Editor, Flashcards, Pricing, legal sahifalar alohida chunk bo'ladi; `motion` va `canvas-confetti` dinamik import qilinadi.
- **Byudjet (CI'da tekshiriladi):** birinchi yuklanadigan JS ≤ 90 KB gzip, CSS ≤ 15 KB gzip. Hajm oshsa skript (`scripts/check-bundle.ts`) xato beradi.
- Uzun ro'yxatlar (library, history) uchun pagination yoki "ko'proq yuklash"; 100+ elementni bir vaqtda render qilish yo'q.
- Maqsad ko'rsatkichlar (o'rta Android, 4G): TMA ochilishidan foydali kontentgacha < 1.5 s, Lighthouse mobile Performance ≥ 90, scroll paytida 60 fps (DevTools performance'da long task yo'q).

### F2.9 Haptic va mikro-tajriba
- Variant tanlash → `selectionChanged`; to'g'ri/noto'g'ri → `notificationOccurred(success/error)`; asosiy tugmalar → `impactOccurred('light')`. Hammasi `useHaptic` orqali, brauzerda jim.
- Bo'sh holatlar (empty states), xato holatlari va offline holati uchun o'zbekcha matnli komponentlar.
- Barcha tugmalar uchun bosish maydoni ≥ 44×44 px.

### F2 qabul mezonlari
- [ ] Telegram iOS, Android, Desktop va Web (A/K) klientlarida, light va dark mavzuda sinovdan o'tgan (har biri uchun skrinshot `docs/tma-qa/` papkasida).
- [ ] Hech bir ekranda kontent notch, pastki panel yoki Telegram tugmalari ostida qolmaydi.
- [ ] Orqaga qaytish faqat Telegram BackButton orqali ishlaydi va hech qachon ilovani kutilmaganda yopmaydi.
- [ ] `startapp` havolalari kerakli sahifani ochadi (har bir prefiks uchun test).
- [ ] TMA'da /login ekrani ko'rinmaydi; eskirgan `initData` holati to'g'ri ko'rsatiladi.
- [ ] Bundle byudjeti va Lighthouse maqsadlari bajarilgan.
- [ ] `tests/m11-tma.test.ts` (unit: startParam parser, theme mapping, hook cleanup) va Playwright e2e (`?tma=mock` bilan: kirish → test yechish → natija → ulashish).

---

## F3 — O'sish funksiyalari (F0–F2 dan keyin)

1. **Kutubxona daraxti "OTM → fakultet → fan":** `universities`, `subjects` jadvallari va testni teglash. Har bir fan sahifasi uchun SEO meta va `sitemap.xml` (server tomonidan generatsiya qilinadi).
2. **Guruh reytingi:** test Telegram guruhga ulashilganda `chat_instance`/guruh ID bo'yicha alohida leaderboard; bot guruhga haftalik top-5 xabarini yuboradi (opt-in).
3. **"Xatolarim" kunlik push:** foydalanuvchi yoqsa (opt-in), bot har kuni belgilangan vaqtda oxirgi xatolaridan 10 ta savolni `retry_wrong` rejimiga havola bilan yuboradi. Navbat sekundiga ≤ 25 xabar, bloklagan foydalanuvchilar avtomatik o'chiriladi.
4. **Referal:** `ref_<code>` orqali kelgan va birinchi testini yechgan 3 ta do'st uchun 7 kunlik Start; mavjud promo/grant mexanizmi ishlatiladi; o'zini o'zi taklif qilishga qarshi himoya (bitta Telegram ID, yangi akkaunt sharti).
5. **Mualliflik huquqi bo'yicha shikoyat:** report queue'ga "mualliflik huquqi" sababi, 3 ta shikoyatdan keyin test avtomatik `hidden_by_admin`; landing sahifada "tayyorlanish vositasi" pozitsiyasi aniq yozilgan bo'ladi.
6. **Analitika (o'z serverimizda, uchinchi tomonsiz):** `events` jadvali (`app_open`, `quiz_start`, `quiz_complete`, `paywall_view`, `checkout_start`, `payment_success`, `share`), admin panelda funnel va D1/D7 retention.

---

## F4 — Deploy va ekspluatatsiya (1 GB VPS)

`deploy/` papkasida quyidagilar tayyorlansin:
- `quizgen.service` (systemd: `MemoryMax=600M`, `Restart=always`, `NODE_OPTIONS=--max-old-space-size=384`, alohida `quizgen` foydalanuvchisi).
- `nginx.conf`: HTTPS, HTTP/2, gzip (brotli mavjud bo'lsa u ham), `/assets/*` uchun `Cache-Control: public, max-age=31536000, immutable`, `index.html` uchun `no-cache`, `client_max_body_size` = `MAX_UPLOAD_MB`, `X-Forwarded-For` uzatiladi.
- `setup.sh` (Ubuntu 24.04): Node 22, nginx, certbot, ufw (22/80/443), fail2ban, 2 GB swap, logrotate. Skript idempotent bo'lsin.
- `.github/workflows/ci.yml`: lint, test, build, bundle byudjeti tekshiruvi. `deploy.yml`: build GitHub'da bajariladi, `dist/` + `package*.json` rsync orqali yuboriladi, serverda `npm ci --omit=dev` va `systemctl restart`. **Build serverda bajarilmaydi.**
- Tungi backup (`VACUUM INTO`) cron yoki systemd timer orqali; nusxa gzip qilinib `BACKUP_CHAT_ID` (yopiq Telegram kanal) ga bot orqali yuboriladi; 14 kunlik saqlash muddati.
- `docs/RUNBOOK.md`: deploy, rollback, backup'dan tiklash, sertifikatni yangilash, server to'lib qolganda nima qilish kerakligi.

---

## Ish tartibi (Claude Code uchun qoidalar)

1. Har bir bosqich alohida branch'da: `v4/f0-hardening`, `v4/f1-ai-cost`, `v4/f2-tma`, `v4/f3-growth`, `v4/f4-deploy`. Kichik, mazmunli commit'lar.
2. Har bir bosqich oxirida: `npm run lint`, barcha testlar (`npx tsx --test --test-concurrency=1 tests/*.test.ts`), `npm run build && npm start` smoke-test. Biror narsa qizil bo'lsa bosqich tugamagan hisoblanadi.
3. Mavjud 59 ta testni buzmang; testni "o'tishi uchun" o'zgartirish taqiqlanadi. Xatti-harakat ataylab o'zgargan bo'lsa, sababini `DECISIONS.md`ga yozing.
4. Har bir muhim qaror `docs/DECISIONS.md`ga (`DEC-0xx` formatida), holat esa `docs/PROGRESS.md`ga yoziladi.
5. Yangi env o'zgaruvchilari `.env.example`ga izoh bilan qo'shiladi. Sirlarni commit qilmang.
6. Quyidagilardan oldin **to'xtab, egasidan so'rang:** ma'lumotlarni o'chiruvchi yoki qaytarib bo'lmaydigan migratsiya, tarif narxlari/limitlarining default qiymatlari, yangi tashqi xizmat yoki pullik API qo'shish.
7. Bosqich oxiridagi hisobot: nima qilindi, qabul mezonlari holati, qolgan xavflar, egasi qo'lda bajarishi kerak bo'lgan ishlar (masalan, BotFather sozlamalari).

## Egasi qo'lda bajaradigan ishlar (Claude Code bajara olmaydi)
- BotFather: `/newapp` orqali Mini App short name yaratish, `/setdomain`, Menu Button.
- Domen, DNS A yozuvi, VPS'ga SSH kalit.
- Click/Payme merchant shartnomasi (YaTT/MChJ), Stars yoqilsa payout sozlamalari.
- Gemini API kaliti va Google Cloud'da billing budget alert.
