# QUIZGEN v5 — Claude Code uchun texnik topshiriq

2026-yil 24-dekabr. Bu hujjat `TZ_V4.md` o'rnini bosadi. V4 dagi ikki ish keyinga qoldirildi va v5 ga kirmaydi: OTM → fakultet → fan daraxti hamda referal. Kod havolalari v3 holatiga tegishli (`server.ts` 2269 qator).

## 1. Maqsad

QUIZGEN talabaga o'qituvchi bergan HEMIS test faylini vaqtli imtihonga aylantirib beradi. Sayt, Telegram bot va Mini App bitta akkaunt bilan ishlaydi.

v5 uchta natija beradi:

1. Ball to'g'ri hisoblanadi, to'lov xavfsiz, server ishlaydi (F0–F3).
2. Hamma ekran "Katak daftar" dizayniga o'tadi (F4–F7).
3. Guruh bilan tayyorlanish imkoniyati qo'shiladi (F8).

| Reliz | Bosqichlar | Qachon |
|---|---|---|
| 1. Ishonchli ishga tushirish | F0, F1, F2, F3 | Yanvar sessiyasidan oldin |
| 2. Yangi ko'rinish | F4, F5, F6, F7 | Sessiya davomida, bosqichma-bosqich |
| 3. Guruh va taqvim | F8 | Reliz 2 dan keyin |

## 2. Cheklovlar

- Server: 1 vCPU, 1 GB RAM, 20 GB NVMe, bitta mashina. Redis, Postgres, qo'shimcha jarayon yo'q. SQLite qoladi.
- Stek o'zgarmaydi: React 19, Vite 6, Tailwind v4, Express 4, `node:sqlite`.
- Yangi runtime paketlar faqat: `@fontsource-variable/onest`, `@fontsource-variable/jetbrains-mono`. Dev uchun: `@twa-dev/types`, `@playwright/test`. Boshqasi kerak bo'lsa, avval egasidan so'raladi.
- Interfeys matni o'zbekcha, lotin yozuvida.

## 3. Boshlang'ich holat

Toza nusxada o'lchangan:

| Tekshiruv | Natija |
|---|---|
| Mavjud testlar | 59 tadan 59 tasi o'tadi |
| `npm run lint` | **48 ta xato**: `telegram-tma.ts` 17, `server.ts` 5, `ErrorBoundary.tsx` 1, `db.ts` 1, `telegram-bot.ts` 1, testlar 23 |
| `tests/m10-regressions.test.ts` | **16 tadan 16 tasi yiqiladi** (kerakli holat, F0 shularni tuzatadi) |
| JS bundle | bitta fayl, 550 KB, gzip 141 KB |

---

## F0 — Buzuq joylar

Har biri ishlab turgan serverda takrorlab ko'rilgan. F0.11 va F0.14 da server javobi tekshirilgan, Telegram tomonidagi oqibati esa hujjatga asoslanadi: haqiqiy bot bilan sinab ko'ring. "Test" ustuni `tests/m10-regressions.test.ts` dagi nom.

### Ball va javoblar

| Test | Hozir nima bo'ladi | Talab |
|---|---|---|
| F0.1 | `Quiz.tsx:317` savol va variantlarni brauzerda aralashtiradi, server esa asl tartib bo'yicha baholaydi. 10 ta to'g'ri javobga **4 ball** chiqdi | Aralashtirish serverga o'tadi. Pastda "Urinish tartibi" |
| F0.2 | `retry_wrong` rejimi javoblarni butun testning birinchi savollari bilan solishtiradi. 2 ta to'g'ri javobga **0 / 4** chiqdi | Faqat berilgan savollar bo'yicha baholanadi |
| F0.3 | `POST /api/attempts/:id/answer` (`server.ts:1665`) imtihon rejimida ham `correctAnswer` qaytaradi | `exam` rejimida 403. Javobda `correctAnswer` va `isCorrect` bo'lmaydi |
| F0.4 | Mehmon va begona birovning urinishini ko'radi va yakunlaydi | Egasi bor urinish faqat egasi va adminga ochiq. `anonymous` urinishlar UUID bo'yicha ochiq qoladi |
| F0.5 | `finish` har chaqirilganda XP qo'shadi | Yakunlangan urinish o'zgarmaydi, saqlangan natija qaytadi, `gamification: null` |

**Urinish tartibi.** `attempts.question_order` endi shunday saqlanadi:

```json
[{ "id": "<question_id>", "perm": [2, 0, 3, 1] }]
```

- `POST /api/attempts` tanasida `shuffle?: boolean`. Server savollarni va har bir savol variantlarini aralashtiradi, klientga aralashgan holda beradi, `perm`ni saqlaydi.
- `answersGiven[i]` — klient ko'rgan tartibdagi `i`-savol va variant. Baholash va `/answer` shu `perm` orqali asl javobga qaytaradi.
- `retry_wrong`da `question_order` faqat xato savollarning `id`laridan iborat, `total` ham shunga teng.
- `wrong_questions` va natija sahifasi talaba ko'rgan variant tartibini ko'rsatadi.
- Eski qatorlarda `question_order` sonlar massivi. Ular asl tartib deb o'qiladi, migratsiya kerak emas.
- `Quiz.tsx`dagi `executeShuffle` o'chiriladi. Tugma yangi urinish boshlaydi. Javob berilgan bo'lsa, avval tasdiq so'raydi.
- `finish` `deadline_at`ni tekshiradi: 30 soniyadan ortiq kechiksa, serverda saqlangan oxirgi javoblar baholanadi, status `expired`.
- `wrong_only` huquqi serverda tekshiriladi. Hozir bepul tarif ham `retry_wrong`ni ocha oladi.

### To'lov va kirish

| Test | Hozir nima bo'ladi | Talab |
|---|---|---|
| F0.13 | **Kritik.** `PAYME_KEY` yo'q bo'lsa, kod `'payme_test_key'`ni qabul qiladi (`server.ts:784`). `.env.example`da esa nom `PAYME_SECRET_KEY`, ya'ni kalit hech qachon o'qilmaydi. Shu kalit bilan bepul foydalanuvchiga 90 kunlik Master ochildi. Click'da ham shunday: `'click_test_secret'` (uch joyda) | Zaxira kalitlar o'chiriladi. Kalit yo'q bo'lsa, webhook hammani rad etadi va usul `payments/config`da `false`. Kod `PAYME_SECRET_KEY`ni o'qiydi |
| F0.8 | Kod `MANUAL_PAYMENT_CARD`ni kutadi, `.env.example`da `MANUAL_PAYMENT_CARD_NUMBER`. Natijada talabaga **o'ylab topilgan karta raqami** ko'rinadi | `.env.example`dagi nom ishlatiladi. Karta yo'q bo'lsa, `manual: false` va hech qayerda ko'rinmaydi |
| F0.6 | Chek yuklash ishlamaydi: `fs is not defined` (`server.ts:821`). Tuzatilsa, cheklar hammaga ochiq bo'lib qoladi (`/api/proofs/:filename` himoyasiz) | `node:fs` import. Chekni faqat egasi va admin ko'radi. Fayl nomi `randomUUID()`. Admin panel rasmni `authFetch` va blob orqali oladi, botda adminga `sendPhoto` bilan boradi |
| F0.7 | Admin obunani bekor qila olmaydi: `clearEntitlementsCache is not defined` (`server.ts:1954`) | Import qo'shiladi |
| F0.12 | `JWT_SECRET` yo'q bo'lsa, ochiq repodagi matn ishlatiladi. Har kim admin tokeni yasay oladi | Productionda kalit yo'q, 32 belgidan qisqa yoki `.env.example`dagidek bo'lsa, server ishga tushmaydi |
| F0.14 | Saytdan kirish havolasi `?start=login_` + 64 belgi = 70. Telegram hujjatida chegara 64 | Brauzer siri (64 hex, `auth_tokens.token`) o'zgarmaydi. Havola uchun alohida qisqa `start_code` (24 bayt, base64url) qo'shiladi. `Login.tsx` havolani o'zi yasamaydi, `botUrl`ni oladi |

Kirish tasdig'i: `/start login_…` hozir darhol tasdiqlaydi (`telegram-bot.ts:494–507`). Birov havolani boshqa odamga yuborsa, o'sha odamning akkauntiga kirib oladi. Bot endi avval so'raydi: "Saytga kirmoqchimisiz? So'rov {vaqt}da yuborilgan." Tugmalar: "Ha, bu men" va "Yo'q". `callback_data` 64 baytdan oshmaydi. `DEC-004` shuni talab qilgan, lekin bajarilmagan.

### Server

| Test | Hozir nima bo'ladi | Talab |
|---|---|---|
| F0.10 | Productionda `/` 404 beradi (`dist/dist/index.html` qidiriladi, `server.ts:2226`). Noma'lum `/api/*` javobsiz osilib qoladi | Sahifalar 200, noma'lum API darhol JSON 404 |
| F0.11 | `X-Frame-Options: SAMEORIGIN` va `frame-ancestors 'self'`. Telegram Web Mini App'ni iframe ichida ochadi, brauzer esa to'sadi | `frameguard: false`, `frame-ancestors 'self' https://web.telegram.org` |
| F0.9 | Kirishni kutayotgan sahifa har 1,5 soniyada so'rov yuboradi, 20-so'rovda (30 soniyada) 429 oladi | Pastdagi limitlar |

**Limitlar.** `app.set('trust proxy', Number(process.env.TRUST_PROXY ?? 1))` — aks holda nginx orqasida hamma bitta IP bo'ladi. Yotoqxona Wi-Fi'sida ham yuzlab talaba bitta IP'da o'tiradi, shuning uchun:

| Nima | Kalit | Limit |
|---|---|---|
| `check-login-code` | token | daqiqada 60 |
| `telegram-code`, `telegram-widget` | IP | soatiga 200 |
| `auth/tma` | HMAC'dan o'tgan Telegram ID | soatiga 60. Imzosi noto'g'ri so'rovlar: IP bo'yicha soatiga 100 |
| Boshqa `/api/*`, kirgan | `uid` | 15 daqiqada 900 |
| Boshqa `/api/*`, mehmon | IP | 15 daqiqada 3000 |
| `/api/payments/*` webhook | — | limitsiz |

**Testi yo'q, lekin majburiy:**

- F0.15 `npm run lint` 0 xato. `Window.Telegram` tipi bitta joyda e'lon qilinadi. Xatoni `any` yoki `@ts-ignore` bilan yopmang.
- F0.16 `node:sqlite` ochilmasa, productionda jarayon xato bilan to'xtaydi. JSON zaxira rejimi faqat dev va testda (`db.ts:483`).
- F0.17 `scripts/backup.ts`: `copyFileSync` o'rniga `VACUUM INTO`, yaxlitlik nusxaning o'zida tekshiriladi.
- F0.18 `GET /api/health` → `{ ok, db, uptime, version, memoryMB }`, kirish talab qilmaydi.
- F0.19 `SIGTERM`da polling to'xtaydi, so'rovlar tugatiladi, DB yopiladi. `unhandledRejection` loglanadi.
- F0.20 Yuklash chegarasi `MAX_UPLOAD_MB` (default 5). PDF va DOCX o'qish worker thread'da: bir vaqtda 1 ta, navbatda 10 tagacha, 20 soniya timeout. Navbat to'lsa 429. Bot ham shu navbatdan foydalanadi.

**Qabul:** `npm run lint` 0 xato, 59 + 16 test o'tadi, `npm run build && npm start` dan keyin `/` ochiladi.

---

## F1 — Bot xatolari, mehmon va matnlar

1. **Navbat.** `poll()` har bir xabarni `await` qiladi (`telegram-bot.ts:157–170`): bitta katta fayl yoki `/broadcast` butun botni to'xtatadi. Har chat uchun alohida navbat, chatlar parallel, umumiy 8 tagacha. `/broadcast` fonda ishlaydi, sekundiga 25 tagacha, 429 da `retry_after`ni kutadi, bloklaganlarni belgilaydi.
2. **8 belgili so'z.** `/^[A-Z0-9]{8}$/i` (`:500`) oddiy so'zni kirish kodi deb o'ylaydi. Shart o'chiriladi: kodni qo'lda yozish `DEC-004` bilan bekor qilingan.
3. **`web_app` tugma.** Faqat HTTPS manzil va shaxsiy chatda ishlaydi. Yagona `miniAppButton(path, chatType)` yordamchisi: shaxsiy chatda `web_app`, guruh va inline natijada `https://t.me/<bot>/<app>?startapp=…`, HTTPS bo'lmasa oddiy `url`.
4. **To'lov tugmalari.** `'12345'`, `'67890'`, `'payme_merchant'` o'chiriladi (`:232–244`). Sozlanmagan usul ko'rinmaydi.
5. **Xato matni.** `createErr.message` foydalanuvchiga chiqmaydi (`:800`). Logga yoziladi, odamga sodda matn ketadi.
6. **Noaniq javob.** Parser belgisiz savolda jimgina 1-variantni oladi (`hemis-parser.ts:133–136`, `218–221`), bitta savolda ikkita belgi bo'lsa ham bilmaydi. Endi:
   - `questions` jadvaliga `needs_review INTEGER DEFAULT 0`, `review_reason TEXT` (`none` yoki `multiple`), `source_text TEXT` ustunlari;
   - noaniq savollar egasi tuzatmaguncha urinishga kirmaydi;
   - `GET /api/quizzes/:id/review` va `PATCH /api/quizzes/:id/questions/:questionId/answer { correctAnswer }`: faqat egasi, **muharrir huquqi talab qilinmaydi**;
   - ekrani F5 da, ungacha mavjud `CreateQuiz.tsx`da oddiy ro'yxat.
7. **Mehmon.** `/library` va `/pricing` `ProtectedRoute`dan chiqadi (API'lari allaqachon ochiq). Kirish faqat yechish, saqlash va to'lashda so'raladi, kirgandan keyin o'sha joyga qaytaradi.
8. **Test ko'rinishi.** Yuklangan har bir fayl hozir so'ramasdan ommaviy kutubxonaga chiqadi (`quiz-creation.service.ts:175, 282, 321`). Yangi testlar `unlisted` bo'ladi: havola bilan ochiladi, kutubxonada ko'rinmaydi. "Kutubxonaga qo'shish" alohida tugma. Mavjud testlar o'zgarmaydi. (Egasi qarori: E1)
9. **SEO va ulashish.** `index.html`ga tavsif, Open Graph, `canonical`. `/q/:slug` va `/library` uchun server `<title>` va OG teglarini joylab beradi (matn `escapeHtml` dan o'tadi). `robots.txt`, `sitemap.xml`. OG rasm: `docs/design/png/08-web-landing.png` yuqori qismidan 1200×630.
10. **Va'dalar.** "Cheksiz AI", "100%", "mutlaqo bepul" olib tashlanadi. Master limiti kodda 300 (`entitlements.ts:86`), `PRICING_PLANS`da 99999 (`db.ts:1575`): bitta manba qoladi, `entitlements.ts`. Pul qaytarish matni `Refund.tsx`dagi shart bilan bir xil: texnik nosozlikda, 7 kun ichida.

**Qabul:** har bir band uchun `tests/m11-bot-and-guest.test.ts`da test. Bot testlari `fetch`ni mock qiladi.

---

## F2 — AI xarajati

1. Gemini chaqiruvi bitta modulga yig'iladi: `src/services/ai.service.ts` (hozir `server.ts:943` va `quiz-creation.service.ts:232`).
2. `GEMINI_MODEL` (default `gemini-2.5-flash-lite`). O'rnatishdan oldin model hali ishlayotganini rasmiy hujjatdan tekshiring. `thinkingBudget: 0`, `maxOutputTokens` cheklangan.
3. `AI_MAX_INPUT_CHARS` (default 40 000). Matn kesilsa, talabaga aytiladi.
4. `ai_usage(id, user_id, model, input_tokens, output_tokens, cost_usd_micro, file_hash, created_at)`, qiymatlar `usageMetadata`dan.
5. `AI_DAILY_BUDGET_USD` (default 3). Tugasa AI to'xtaydi, HEMIS ishlayveradi, adminga bir marta xabar ketadi.
6. Fayl keshi: SHA-256 + parser versiyasi. Bir xil faylni ikkinchi talaba yuklasa, qayta o'qilmaydi, savollar unga nusxalanadi. Kesh birinchi egasining tuzatishlarini va ismini oshkor qilmaydi.
7. Admin panelda: bugun, 7 kun, 30 kunlik xarajat va eng ko'p sarflagan 10 kishi.

Tarif limitlari bu bosqichda o'zgarmaydi (E2).

---

## F3 — Serverga chiqarish

`deploy/` papkasi:

- `quizgen.service`: alohida foydalanuvchi, `Restart=always`, `MemoryMax=600M`, `NODE_OPTIONS=--max-old-space-size=384`.
- `nginx.conf`: HTTPS, HTTP/2, gzip, `/assets/*` bir yil `immutable`, `index.html` `no-cache`, `client_max_body_size` = `MAX_UPLOAD_MB` + 1, `X-Forwarded-For`.
- `setup.sh` (Ubuntu 24.04): Node 22, nginx, certbot, ufw (22, 80, 443), fail2ban, 2 GB swap, logrotate. Qayta ishga tushirsa ham buzilmaydi.
- `.github/workflows/ci.yml`: lint, test, build, bundle hajmi. `deploy.yml`: build GitHub'da, serverga `dist/` va `package*.json`, u yerda `npm ci --omit=dev`, restart, `/api/health` tekshiruvi, yiqilsa oldingi versiyaga qaytish.
- Tungi zaxira: `VACUUM INTO`, gzip, `BACKUP_CHAT_ID` yopiq kanaliga. 14 kun saqlanadi.
- `docs/RUNBOOK.md`: chiqarish, qaytarish, zaxiradan tiklash, disk to'lganda nima qilish.

**Reliz 1 shu yerda.** Egasi serverda tekshirib tasdiqlamaguncha F4 boshlanmaydi.

---

## F4 — Dizayn poydevori

`docs/design/README.md` ni o'qing.

1. `docs/design/tokens.css` → `src/index.css`. `@fontsource-variable` paketlari. Google Fonts importi o'chiriladi (productionda CSP uni baribir to'sadi).
2. `src/components/ui/` dagi komponentlar (ro'yxat dizayn README'sida). Har biri klaviatura bilan ishlaydi, fokus ko'rinadi, bosish maydoni kamida 44×44.
3. Eski uslub o'chiriladi: `glass-card`, `mesh-gradient-bg`, `animated-gradient-text`, `blur-[…]` (7 joy), `backdrop-blur` (59 joy), interfeysdagi emoji. `App.tsx`dagi ichki skroll (`h-screen overflow-hidden`) o'rniga oddiy sahifa skrolli.
4. Hamma sahifa `React.lazy`. `motion` faqat kerakli sahifada yoki umuman yo'q.
5. `scripts/check-bundle.ts`: landing uchun birinchi JS ≤ 110 KB gzip, CSS ≤ 20 KB gzip.
6. Dev uchun `/ui` sahifasi: hamma komponent va holatlar, yorug' va qorong'i. Production bundle'ga kirmaydi.

**Qabul:** `grep -rE "glass-card|mesh-gradient|animated-gradient|backdrop-blur" src` bo'sh. `/ui` skrinshotlari egasiga ko'rsatiladi.

---

## F5 — Sayt ekranlari

Tartib: landing → tekshirish → test → natija → kabinet → kutubxona → tariflar → qolganlari. Har bir ekran alohida commit.

Yangi yoki o'zgargan API:

| Yo'l | Nima beradi |
|---|---|
| `GET /api/me/dashboard` | Davom etayotgan urinish, testlar (chipta raqami, oxirgi foiz, xatolar soni), ketma-ket kunlar, xatolar jami. Bitta so'rov, N+1 yo'q |
| `GET /api/library/public` | `q`, `category`, `sort`, `page` hamda `counts`: har bir fandagi testlar soni |
| `GET /api/pricing/plans` | Narx, muddat va `entitlements.ts`dan olingan haqiqiy limitlar |

- **Chipta raqami:** `quizzes.ticket_no`, egasi bo'yicha 1, 2, 3… Mavjud testlarga `created_at` tartibida beriladi.
- **Xatolar:** `user_mistakes(user_id, quiz_id, question_id, wrong_count, last_wrong_at, resolved_at)`. Xato javobda ochiladi, `retry_wrong`da to'g'ri topilsa `resolved_at` qo'yiladi. "Xatolarim: 23" = yopilmaganlari. Barcha testlardagi xatolarni birga yechish ham shu jadvaldan.
- **Test:** `A B C D` va `1–4`, `← →`, `F`. Matn maydonida yozayotganda ishlamaydi. Javoblar har o'zgarishda 1,5 soniya kechikish bilan saqlanadi, internet uzilsa `localStorage`da kutadi.
- **Tekshirish:** 412 katakli xarita, noaniq savollar, chapda `source_text`. "Hozircha 409 tasi bilan boshlash" ishlaydi, qolganini keyin tuzatsa bo'ladi.
- **Tariflar:** kunlar surgichi `days ≤ 7 → start`, `≤ 30 → pro`, aks holda `master`. Tugma mavjud to'lov oynasini ochadi. Faqat sozlangan to'lov usullari chiqadi.
- **Landing:** guruh bo'limi F8 tayyor bo'lguncha qisqartiriladi: havola ulashish va test reytingi bor, "guruh xonasi" yo'q.

**Qabul:** har bir ekran 390, 768 va 1440 px da skrinshot qilinib, `docs/design/png` bilan solishtiriladi. Gorizontal skroll yo'q. Playwright: fayl yuklash → tekshirish → yechish → natija → xatolar. Lighthouse mobil: Performance ≥ 90, Accessibility ≥ 95.

---

## F6 — Mini App

### Asos

- `src/tma/`: `sdk.ts` (`window.Telegram.WebApp`ga yagona kirish joyi, `isVersionAtLeast` tekshiruvi), `TMAProvider`, hook'lar `useBackButton`, `useMainButton`, `useSecondaryButton`, `useHaptic`, `useClosingConfirmation`, `useViewport`. Har biri unmount'da `offClick` va `hide` qiladi. Eski `telegram-tma.ts` o'chiriladi.
- `<html data-tma data-theme>`: mavzu `colorScheme` va `themeChanged`dan. Sarlavha, fon va pastki panel rangi `setHeaderColor`, `setBackgroundColor`, `setBottomBarColor` (7.10+) bilan bir xil qilinadi.
- Balandlik `--tg-viewport-stable-height`, chetlar `--tg-safe-area-inset-*` va `--tg-content-safe-area-inset-*` (8.0+). `index.html`da `viewport-fit=cover`.
- `disableVerticalSwipes()` (7.7+) faqat test va kartochka ekranida. Hozir hamma joyda yoqilgan.
- Dev uchun `?tma=mock`, production bundle'ga kirmaydi.

### Tugmalar

| Ekran | MainButton | SecondaryButton (7.10+) |
|---|---|---|
| Test | Keyingi savol / Yakunlash | Belgilash |
| Natija | N xatoni takrorlash | Ulashish |
| Kartochka | Bilaman | Yana ko'rsat |
| Tekshirish | Testni boshlash | — |
| Tarif | {narx} so'm to'lash | — |

Telegram tugmasi bor ekranda veb nusxasi chizilmaydi. Ichki sahifalarda BackButton bor, veb "Orqaga" yo'q. Test, kartochka va tekshirishda pastki menyu yashirinadi.

### Kirish va havolalar

- Mini App ichida `/login` hech qachon ko'rinmaydi. Token eskirsa, `initData` bilan jimgina yangilanadi. `initData` ham eskirgan bo'lsa (24 soat), "Yopib, qayta oching" ekrani.
- `startapp`: `q_<slug>`, `quiz_<id>`, `review_<id>`, `room_<id>`, `pay_<plan>`. Noto'g'ri qiymat bosh sahifani ochadi.
- Click va Payme `openLink` bilan tashqi brauzerda ochiladi. `activated` (8.0+) yoki `visibilitychange`da obuna qayta so'raladi.
- Ulashish: `shareMessage` (8.0+), bo'lmasa `https://t.me/share/url`.

**Qabul:** startapp, mavzu va hook tozalanishi uchun unit testlar, `?tma=mock` bilan Playwright. Egasi haqiqiy Android, iOS, Desktop va Telegram Web'da yorug' va qorong'i mavzuda tekshiradi.

---

## F7 — Botning yangi ko'rinishi

Bitta ish — bitta xabar. Tugma bosilganda yangi xabar yuborilmaydi, o'sha xabar `editMessageText` bilan yangilanadi.

**Ishga tushganda:** `setChatMenuButton` (web_app, "Ochish"), `setMyCommands`: `start`, `testlarim`, `tariflar`, `hisobim`, `yordam`. Eski `/premium` va `/status` ishlayveradi.

**/start**

```
<b>Salom, {ism}!</b>

O'qituvchingiz bergan test faylini shu yerga yuboring, imtihonga aylantirib beraman.

HEMIS formati bepul: .docx, .pdf, .txt
```
Tugmalar: `Ilovani ochish` · `Namuna test` · `Qanday ishlaydi?` · testi bo'lsa `Mening testlarim ({n})`

**Fayl yuborilganda** (bitta xabar, uch holat):

```
{fayl}
O'qiyapman…
```
```
{fayl}
{n} ta savol topildi, javoblarni tekshiryapman…
```
```
<b>Test tayyor</b>
{nom}

{n} savol, {t} daqiqa
{r} ta savolda to'g'ri javob belgilanmagan. Taxmin qilmadik, o'zingiz belgilaysiz.
```
Tugmalar: `Imtihonni boshlash` · `Botda 10 ta savol` · `Guruhga yuborish` · r > 0 bo'lsa `{r} savolni tuzatish`

**Botda 10 ta savol:** `sendPoll`, `type: quiz`, `is_anonymous: false`, javoblar `poll_answer` orqali. Savol 300, variant 100 belgidan uzun bo'lsa, boshqa savol olinadi. To'g'ri javob parametri yangi Bot API'da `correct_option_ids` (ro'yxat), eskisida `correct_option_id` edi: joriy hujjatdan tekshiring. Tugagach bitta xulosa: "10 tadan 7 tasi to'g'ri" va `Xatolarni yechish`.

**Tariflar, hisob, xatolar:** shu ohangda, emoji va "cheksiz"siz. Limitlar `entitlements.ts`dan.

**Qabul:** fayl yuborilganda chatda bitta bot xabari qoladi. Guruh va inline natijadagi tugma Mini App'ni kerakli joyda ochadi.

---

## F8 — Guruh, taqvim, eslatma

1. **Guruh xonasi.** `rooms(id, quiz_id, chat_id, message_id, created_by, created_at)`, `room_results(room_id, user_id, attempt_id, percentage, completed_at)`. Bot guruhga xona xabarini yuboradi: test nomi, birinchi 5 o'rin, qatnashchilar soni, eng ko'p xato qilingan savol raqami, `Xonaga kirish`. Natija kelganda xabar tahrirlanadi, 30 soniyada bir martadan ko'p emas. Reytingga birinchi imtihon urinishi kiradi. Xona bepul.
2. **Sessiya taqvimi.** `exams(id, user_id, title, quiz_id, exam_date)`. Kabinet va Mini App bosh sahifasida "Imtihongacha N kun". Kunlar `Asia/Tashkent` bo'yicha.
3. **Kunlik eslatma.** Foydalanuvchi o'zi yoqadi va vaqtini tanlaydi. 10 ta ochiq xato, havola bilan. Xatosi yo'q bo'lsa, xabar ketmaydi. `Eslatmani o'chirish` tugmasi har xabarda.
4. **Sessiya pass, Telegram Stars.** `STARS_ENABLED=false` bilan yoziladi. `createInvoiceLink` (XTR) → `openInvoice` → `pre_checkout_query` → `successful_payment` → mavjud `completeOrder`. `/paysupport` buyrug'i. Narx E3 hal bo'lguncha bo'sh, tugma ko'rinmaydi.
5. **Shikoyat.** Sabablarga "mualliflik huquqi" qo'shiladi. Uchta turli odam shikoyat qilsa, test admin ko'rguncha kutubxonadan yashirinadi.
6. **O'lchov.** `events(name, user_id, props, created_at)`: `file_upload`, `review_done`, `quiz_start`, `quiz_finish`, `room_join`, `paywall_view`, `payment_done`. Admin panelda voronka, 1 va 7 kunlik qaytish. Tashqi analitika yo'q.

---

## 4. Egasi hal qiladi

Javob kelmasa, default bilan davom eting va `DECISIONS.md`ga yozing.

| № | Savol | Default |
|---|---|---|
| E1 | Yangi yuklangan test kutubxonada ko'rinsinmi? | Yo'q, faqat havola bilan |
| E2 | AI kunlik limitlari (hozir 3 / 10 / 50 / 300)? | O'zgarmaydi, umumiy budjet cheklaydi. Tavsiya: 1 / 5 / 20 / 40 |
| E3 | Sessiya pass narxi va muddati | Flag o'chiq |
| E4 | Test va savol soni limitlari (`max_quizzes`, `max_questions`, `share_links`, `library_saves`) kodda bor, tekshirilmaydi | Tekshirilmaydi va matnlarda va'da qilinmaydi |
| E5 | Domen | `APP_URL`dan olinadi, kodga yozilmaydi |

## 5. Ish qoidalari

1. Har bosqich alohida branch: `v5/f0-fixes`, `v5/f1-bot-guest` va hokazo. Bosqich tugagach to'xtang va hisobot bering.
2. Bosqich tugadi degani: `npm run lint`, `npx tsx --test --test-concurrency=1 tests/*.test.ts`, `npm run build` o'tdi va shu bosqichning qabul bandlari bajarildi. Bajarilmagan band bo'lsa, ochiq ayting.
3. Test o'tishi uchun testni o'zgartirmang. Talab ataylab o'zgargan bo'lsa, sababini `docs/DECISIONS.md`ga yozing (`DEC-006`dan davom eting).
4. Migratsiya faqat ustun yoki jadval qo'shadi. Ma'lumot o'chiradigan har qanday ish uchun avval so'rang.
5. Yangi env `.env.example`ga izoh bilan tushadi. Koddagi va namunadagi nomlar mosligini tekshiradigan test qo'shing: F0.8 va F0.13 aynan shundan chiqqan.
6. Tashqi API (Telegram, Gemini, Click, Payme) bo'yicha joriy rasmiy hujjatga qarang, xotiraga ishonmang.
7. Hisobot shakli: nima ishlaydi, qabul bandlari holati, topilgan yangi muammolar, egasi qiladigan ishlar.

## 6. Egasi qo'lda qiladigan ishlar

- BotFather: `/newapp` (Mini App qisqa nomi), `/setdomain`, Menu Button, `/setinline`.
- Domen, DNS, VPS'ga SSH kalit, GitHub Secrets.
- `.env`: yangi JWT kalitlari (`openssl rand -hex 32`), haqiqiy karta raqami, Payme va Click kalitlari.
- Google Cloud'da Gemini uchun budjet ogohlantirishi.
- Click va Payme shartnomasi (YaTT yoki MChJ).
- F6 oxirida haqiqiy telefonlarda sinov.
