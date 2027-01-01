# ⚡ QUIZGEN v3 — Professional HEMIS, AI & Telegram Test Platformasi

<div align="center">

![QUIZGEN Banner](https://img.shields.io/badge/QUIZGEN-v3.0.0-blue?style=for-the-badge&logo=telegram)
![License](https://img.shields.io/badge/License-MIT-emerald?style=for-the-badge)
![Node](https://img.shields.io/badge/Node.js-22.x-green?style=for-the-badge&logo=node.js)
![React](https://img.shields.io/badge/React-19-cyan?style=for-the-badge&logo=react)
![SQLite WAL](https://img.shields.io/badge/Database-SQLite%20WAL-lightgrey?style=for-the-badge&logo=sqlite)
![Tests](https://img.shields.io/badge/Tests-201%20Passing-success?style=for-the-badge)

**O'zbekiston OTMlarining HEMIS test fayllarini 0 AI sarfi bilan tahlil qiluvchi, Google Gemini 2.5 Flash sun'iy intellekti, 3D Flashcardlar, Test Muharriri, Ommaviy Test Kutubxonasi, 3-bosqichli Obuna (Click, Payme, Manual Chek) va Telegram WebApp (TMA) ga ega to'liq xavfsiz ta'lim ekotizimi.**

</div>

---

## 🌟 Ekotizim Imkoniyatlari

Web, Telegram bot va Mini App **bitta hisob va bitta ma'lumotlar bazasi** bilan ishlaydi. Barcha ruxsatlar FAQAT serverda tekshiriladi.

### 1. ⚡ Parser (`shared/parser/`) — 0 AI xarajat, hisobot bilan
* Formatlar: `++++ / ====` (`#` to'g'ri), `1. Savol A) … Javob: A`, raqamsiz bloklar, bir qatorda `A) x B) y`, **A–J** lotin va **А–Е kirill** (Жавоб/Ответ), `*`/`#`/`(+)` belgilari.
* **.docx:** qalin / rangli / belgilangan / tagiga chizilgan variant = to'g'ri javob; jadval (`№ | Savol | A | B | C | D | Javob`); Word avtoraqamlash. (Barcha variantlar bir xil ta'kidlangan bo'lsa — belgi hisoblanmaydi.)
* **Hisobot:** topildi / o'qildi / `needs_review` / ogohlantirishlar / vaqt. To'g'ri javobi aniqlanmagan savol **hech qachon jimgina "A" bo'lmaydi** — `needs_review`.
* 150 savolli fayl (.txt va .docx) 5 soniyadan ancha tez o'qiladi (test bilan tekshiriladi).

### 2. 🤖 AI (Gemini)
* Javob **zod** bilan tekshiriladi, variantlar aralashtiriladi, uzun matn bo'laklanadi, **fon vazifasi** (`POST /api/ai/jobs`).
* Kvota **atomik**, xatoda avtomatik **qaytariladi**; admin "AI o'chirgich"i.
* Gemini faqat `src/services/ai.service.ts` da chaqiriladi. Har chaqiruv narxi `ai_usage` da, kunlik umumiy budjet `AI_DAILY_BUDGET_USD`, hisobot admin panelning "Tariflar & AI" bo'limida.
* Bir xil fayl qayta o'qilmaydi (`file_cache`). O'qish qoidasi o'zgarsa `PARSER_VERSION` ni oshiring.

### 3. 🔐 Xavfsizlik (M0)
* `.env` zod bilan tekshiriladi (productionda zaif/bo'sh sirlar bilan server ishga tushmaydi); kodda hech qanday sir yo'q.
* httpOnly sessiya (JWT access + refresh), rol/ban har so'rovda bazadan, CSRF (Origin) himoyasi, helmet, rate-limit.
* Telegram `initData` HMAC + `auth_date ≤ 24 soat`. **Brauzer kirishi:** token + brauzerga bog'liq secret, botda **[Tasdiqlash/Rad etish]**, 5 daqiqa, **1 martalik**.
* Demo kirish va `/pay-demo` faqat development'da. Har marshrutda egalik tekshiruvi (IDOR), zod validatsiya, fayl magic-bytes, bot xabarlarida HTML-escape.

### 4. 💎 Obuna va to'lov (M1–M3)
| Tarif | Narx | Muddat | AI/kun |
|---|---|---|---|
| Bepul | 0 | — | 3 |
| Start | 7 999 | 7 kun | 10 |
| Pro | 29 999 | 30 kun | 50 |
| Master | 59 900 | 90 kun | 300 |

* Editor, Flashcards, eksport — **Pro+**; "faqat xatolar" — **Start+**. Cheklangan amal → **402 + paywall**.
* Tariflar va ruxsatlar bazada (`plans`), admin tahrirlaydi. Barcha obuna yo'llari (to'lov, admin, promo, trial) — yagona `activateSubscription()`; buyurtma idempotent; upgrade'da qolgan kunlar qo'shiladi, past tarif navbatga; cron 3 va 1 kun oldin Telegram eslatma.
* To'lov: **qo'lda (karta+chek)**, **Payme** (JSON-RPC), **Click** (md5), **Telegram invoice**, **Telegram Stars** (standart holatda o'chiq). Karta raqami va Stars narxlari admin panelda, "To'lov" bo'limida. Buyurtmani faqat server hodisasi "paid" qiladi; summa tiyinda tekshiriladi.

### 5. Telegram bot (grammY, webhook)
Bitta ish — bitta xabar: tugma bosilsa o'sha xabar yangilanadi. Fayl yuborilsa, u o'qiladi va darhol havola orqali ochiladigan testga aylanadi, xabarda `Imtihonni boshlash`, `Telegram quizi`, `Guruhga yuborish` va javobi belgilanmagan savollarni tuzatish tugmasi turadi.
Buyruqlar: `/start`, `/testlarim`, `/tariflar`, `/hisobim`, `/yordam`. `/create` matndan, mavzudan (AI), savolma-savol yoki uzatilgan so'rovnomalardan test tuzadi, `/cancel` to'xtatadi. Holat bazada. Web va bot bitta `QuizCreationService`dan foydalanadi. Matn va tugmalar `src/bot/cards.ts` da. To'lov bo'yicha murojaat: `/paysupport`.

**Telegram quizi** (`src/bot/chat-solve.ts`, `poll.ts`, holati `src/lib/bot-quiz.ts`). Test savollari shaxsiy chatga so'rovnoma bo'lib keladi. Savol soni, har savolga vaqt va qaysi savollar bitta xabarda tanlanadi. Uzun yoki rasmli savol avval to'liq xabar bo'lib tushadi. `/stop` natijani chiqaradi. Vaqtli quizda ikki savol javobsiz qolsa, u to'xtab turadi. Server qayta yonsa, o'sha savoldan davom etadi. Imtihon reytingiga kirmaydi.

**Guruhda jonli quiz** (`src/bot/live-game.ts`, `live-cards.ts`, `live-results.ts`, holati `src/lib/live-games.ts`). Test kartasidagi `Guruhda o'ynash` guruhga kutish xabarini yuboradi. Kamida ikki kishi `Tayyorman` bosgach o'yin boshlanadi: hamma bir vaqtda bir xil savolga javob beradi, oxirida o'rinlar chiqadi. Xabarlarni faqat server taymeri yuboradi va guruh limitini o'zi sanaydi. To'xtatish: `/stop`. Hisobi bor odamning javoblari tarixiga tushadi, hisobi yo'qniki 30 kundan keyin o'chadi.

**Promokod** (`src/lib/promos.ts`, `shared/promo.ts`). Odam uni uch yo'l bilan ishlatadi: havola (`t.me/<bot>?start=promo_KOD` yoki `?startapp=promo_KOD`), bot (`/promokod KOD`), sayt va Mini App (`Promokodim bor`, `/pricing?promo=KOD`). Bepul kun tasdiqdan keyin ochiladi. Chegirma buyurtmaga yoziladi va faqat to'langanda sarflanadi. Stars'ga qo'llanmaydi. Admin panelda havola, tayyor post matni va kimlar ishlatgani bor.

**Loyiha muallifi va savollar** (`src/lib/about.ts`, `src/lib/support.ts`). Muallif haqidagi ma'lumot admin panelning `Loyiha haqida` bo'limida to'ldiriladi va `Ko'rsatish` yoqilgandagina chiqadi: botda `/muallif`, saytda `/about` va `/contacts`. Botdagi Yordam ekranida `Savol yozish` bor: savol `ADMIN_TELEGRAM_IDS` dagi adminlarga boradi, admin o'sha xabarga javob (reply) yozsa, bot uni odamga yetkazadi.

**Majburiy obuna** (`src/services/gate.ts`). Admin panelda 3 tagacha kanal yoki guruh qo'shiladi, standart o'chiq. Kanal faqat bot u yerda admin bo'lsa saqlanadi. Yoqilganda bepul tarifdagi odamdan ikkinchi fayldan (yoki birinchisidan, yoki boshidan) a'zo bo'lish so'raladi, a'zo bo'lgach yuborgan fayli o'zi testga aylanadi. Test yechish, natija, guruh xonasi, to'lov va promokod to'silmaydi. Telegram javob bermasa, odam o'tkaziladi va adminga xabar boradi.

**Guruh xonasi.** "Guruh xonasi ochish" botni guruhga qo'shadi va u yerga xona xabarini yuboradi: birinchi 5 o'rin, qatnashchilar soni, eng ko'p xato qilingan savol raqami. Natija kelganda xabar yangilanadi. Reytingga birinchi imtihon kiradi. Xonani ochgan odam muddat qo'yadi, eng qiyin savollar va tugatmaganlarni ko'radi, natijalarni Excel qilib oladi (`src/lib/room-analysis.ts`). **Sessiya taqvimi** va **kunlik eslatma** (bugungi reja, reja bo'lmasa 10 ta ochiq xato, odam o'zi yoqadi) kabinetda va Mini App'da.

### 6. 📚 Kutubxona va yechish (M6)
* Mening testlarim / saqlanganlar / ommaviy (qidiruv, kategoriya, saralash), papkalar, fork, shikoyat, ulashish (`/q/slug`, `t.me/<bot>?startapp=slug`). **Yopiq test faqat egasiga.**
* Yechish serverda: urinish, javoblarni oraliq saqlash (boshqa qurilmada davom ettirish), ball serverda, **yechish paytida to'g'ri javob klientga yuborilmaydi**, taymer tugaganda javoblar yo'qolmaydi. Rejimlar: o'rganish, imtihon, xatolar.
* **Izoh va xato javob** (`src/lib/notes.ts`): natijada "Javob xato" belgisi va talaba izohi, javobni faqat test egasi tuzatadi. Imtihon tugamaguncha izoh berilmaydi. AI izohi odatda o'chiq, bir xil savolga bir marta yoziladi.
* **Katak daftar** (`question_progress`, `src/lib/progress.ts`): har savol bitta katak, ikki xil kunda ketma-ket to'g'ri topilsa to'ladi. Imtihoniga test bog'langan odamda kabinetda kunlik reja va vazifalar chiqadi. Hisobning hammasi bazada, AI ishlatilmaydi.
* **OTM va fan bo'limlari** (`src/lib/places.ts`): testga ixtiyoriy OTM va fan yoziladi, kamida 3 ta turli ommaviy test yig'ilsa `/library/<otm>/<fan>` ochiladi. Bir xil faylning testlari ro'yxatda bitta (`src/lib/file-mark.ts`).
* **Do'st taklifi** (`src/lib/referrals.ts`): `ref_<kod>` havolasi, mukofot shartlari `plan-defaults.ts` da, admin panelda ro'yxat va bekor qilish.

### 7. 🌐 Web / Mini App (M7)
Landing, `/create` ustasi, profil, 404, ErrorBoundary, toast (alert yo'q), **uz/ru**. Mini App: BackButton, MainButton, haptic, themeParams, yopishni tasdiqlash. **Flashcards — oraliq takrorlash**, **Editor — avtosaqlash**, **eksport txt/docx/xlsx**.

### 8. 🛡️ Admin panel (M2/M8)
Umumiy ko'rsatkichlar va kunlik tushum, to'lov kartasi va Stars narxlari, buyurtmalar (filtr, qidiruv, chekni tasdiqlash, rad etish, ko'rikka va pulni qaytarish, takror chek belgisi), foydalanuvchi kartasi (to'lovlari, tariflari, testlari), obuna berish/uzaytirish/bekor qilish (+Telegram xabar), odamga xabar, shaxsiy AI limiti, ban, ommaviy obuna (ID/CSV), tarif va promo CRUD, CSV eksport, test moderatsiyasi, broadcast, AI o'chirgich, voronka va 1/7 kunlik qaytish (`events` jadvali, tashqi analitika yo'q), **audit jurnali**. Botda: `/grant`, `/stats`, `/pending`, `/refund`.

---

## 🛠 Texnologiyalar Steki

* **Frontend:** React 19, Vite 6, Tailwind CSS v4, Lucide Icons, Canvas Confetti.
* **Backend:** Node.js 22, Express 4, TypeScript (`tsx`).
* **Ma'lumotlar bazasi:** SQLite (`node:sqlite` DatabaseSync) WAL (Write-Ahead Logging) rejimida.
* **Hujjatlarni o'qish:** OOXML (`jszip`) + `mammoth` zaxirasi (.docx), `pdf-parse` (.pdf). Parser: `shared/parser/`.
* **AI:** Google Gen AI SDK (`@google/genai`, model `GEMINI_MODEL`: standart `gemini-2.5-flash-lite`).
* **Telegram Bot:** grammY — production'da webhook, developmentda polling; inline query, TMA.
* **Tekshiruv:** zod (env va barcha kirish ma'lumotlari).

---

## 🚀 Ishga Tushirish (Quick Start)

### 1. Repozitoriyni klonlash
```bash
git clone https://github.com/Rasmiyatchi/QUIZGEN.git
cd QUIZGEN
```

### 2. Kutubxonalarni o'rnatish
```bash
npm install
```

### 3. Muhit o'zgaruvchilari (.env)
`.env.example` faylidan nusxa olib `.env` yarating:
```bash
cp .env.example .env
```
`.env` ga bot tokeni (`TELEGRAM_BOT_TOKEN`), productionda webhook uchun `TELEGRAM_WEBHOOK_SECRET`,  `JWT_SECRET`/`JWT_REFRESH_SECRET` (>=32 belgi; `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`) va `ADMIN_TELEGRAM_IDS` ni kiriting. Qiymatlar ishga tushishda zod bilan tekshiriladi; productionda zaif/bo'sh sirlar bilan server ishga tushmaydi. **Sirlarni hech qachon README yoki git ga yozmang** — token oshkor bo'lsa BotFather'da `/revoke` qiling.

### 4. Dasturni ishga tushirish (Development)
```bash
npm run dev
```

Brauzerda oching: `http://localhost:3000`

Mini App'ni Telegram'siz ko'rish: `http://localhost:3000/?tma=mock`. Qo'shimcha: `&tmaTheme=dark`, `&tmaVersion=7.0`, `&tmaStart=quiz_<id>`. O'chirish: `?tma=off`. Faqat dev'da ishlaydi.

### 5. Ishlab chiqarish (Production Build & Run)
```bash
npm run build
npm start
```

### 6. Serverga chiqarish
Ubuntu 24.04 serverini `deploy/setup.sh` tayyorlaydi, versiyalarni GitHub Actions'dagi **Serverga chiqarish** chiqaradi. Tartib, orqaga qaytish va zaxiradan tiklash: [docs/RUNBOOK.md](docs/RUNBOOK.md).

---

## 🐳 Docker orqali Ishga Tushirish

QUIZGEN v3 multi-stage Docker konteynerida to'liq izolyatsiyalangan holda ishlaydi:

```bash
# Konteynerni yig'ish va fonda ishga tushirish
docker compose up -d --build

# Loglarni ko'rish
docker compose logs -f
```

---

## 🧪 Avtomatlashtirilgan Testlar

```bash
npm test                      # hamma fayllar, har biri alohida vaqtinchalik bazada (dev bazasiga tegmaydi)
npm test -- tests/m3-payments.test.ts
npm run lint                  # tsc --noEmit (testlar ham tekshiriladi)
npm run build && npm run e2e  # brauzerda to'liq oqim: sayt 3 ekran o'lchamida va Mini App (Chrome kerak, baza vaqtinchalik)
```

| Fayl | Nimani tekshiradi |
|---|---|
| `m0-env-auth`, `m0-security`, `m0-idor-http` | env zod, initData/widget, bir martalik brauzer kirishi, **IDOR/403/401**, CSRF, to'g'ri javob sizmasligi |
| `m1-entitlements`, `m1-subscription-core` | tariflar (bazada), huquqlar matritsasi, **10 marta "paid" = 1 obuna**, upgrade/navbat, atomik AI kvota va qaytarish, cron eslatmalar |
| `m2-admin`, `m2-admin-http` | admin rollari, obuna berish (darhol kuchga kiradi), AI limit/o'chirgich, tariflar/promo CRUD, bulk CSV, ban, audit |
| `m3-payments` | **Click/Payme imzo va xato kodlari**, tiyin summa, Telegram invoice, idempotentlik, qo'lda to'lov |
| `m4-bot`, `m4-parser` | bot menyusi, **5 usulli usta**, `/cancel`, holat bazada, chatda yechish |
| `m5-parser-ai` | parser (docx qalin/rang/jadval, A–F, kirill, **150 savol < 5 s**), AI zod/aralashtirish/bo'laklash, fon vazifasi |
| `m5-attempts`, `m6-library`, `m6-library-http` | urinishlar, taymer, kutubxona, papka/fork/shikoyat egaligi, rejimlar |
| `m7-export-srs`, `m7-client`, `m7-web-tma` | eksport paywall va qayta import, flashcards oraliq takrorlash, Editor, i18n uz/ru, Mini App |
| `m8-admin-v2`, `m9-release` | admin v2, E2E to'liq tsikl, zaxira |
| `m12-ai-cost` | Gemini so'rovi, `ai_usage`, kunlik budjet (parallel ham), fayl keshi, admin xarajat hisoboti |
| `m13-deploy` | tungi zaxira (tiklash bilan), kanalga yuborish, server kodi tashqariga chiqmasligi, `deploy/` sozlamalari |
| `m14-design` | eski uslub va emoji qaytmasligi, sahifalar alohida yuklanishi, `/ui` productionga kirmasligi, bundle hisobi |
| `m15-screens` | chipta raqami, xatolar daftari, kabinet, kutubxona filtrlari, tarif limitlari, muharrir savollarni yo'qotmasligi |
| `m16-tma` | startapp havolalari, Telegram mavzusi, tugmalar va hook'larning tozalanishi, natija bo'limlari, ulashish, `?tma=mock` productionga kirmasligi |
| `m17-bot-look` | botda bitta ish — bitta xabar, fayl holatlari, Telegram quizi tugmasi, guruhga yuborish, matnda emoji va va'da yo'qligi |
| `m18-groups` | guruh xonasi va reyting, 30 soniyalik yangilanish, taqvim, kunlik eslatma, Stars, `/paysupport`, 3 ta shikoyat, voronka |
| `m23-oyin` | katak daftar, imtihongacha reja, kunlik vazifalar, XP faqat yangi katak uchun, dam olish kuni, muhrlar, guruh maqsadi, eski urinishlarni ko'chirish |
| `m26-xona` | xona muddati va "Yopilgan", tahlil faqat xonani ochgan odamga, tarif chegarasi, Excel, eng qiyin savollardan yangi test, kechikkan natija |
| `m27-osish` | taklif havolasi, do'st qachon hisoblanishi, mukofot va bekor qilish, OTM va fan bo'limlari, fayl izi, takror testlar bitta ko'rinishi |
| `m28-ishonch` | xato haqida xabar (bir soatda bir marta, matnsiz, yiqilishdan keyin ham), haftalik hisobot, 60 kunlik kesh, cookie bilan sessiya |
| `m29-tg-quiz` | uzun va rasmli savol to'liq chiqishi, sozlash, vaqt, `/stop`, to'xtab turish va davom etish, qayta yonish, 429, xatolar va reyting o'zgarmasligi |
| `m30-guruh-quiz` | guruhdagi o'yin: kutish xabari, o'rinlar, takror va kechikkan javob, oraliq natija, to'xtatish, qayta yonish, 429, daqiqadagi xabar soni, navbat, yopiq test, hisobsiz odam, tarix va xatolar |
| `m30-promo` | promokod: havola, bot va sayt, uchala tur, bir vaqtdagi 10 so'rov, ikki buyurtma, Click, Payme va Stars summasi, xato matnlari, urinishlar chegarasi, admin |
| `m31-muallif` | loyiha muallifi: o'chiq bo'lsa hech qayerda yo'q, havolalar tekshiruvi, rasm; botda savol, adminning javobi aynan o'sha odamga, begona odam javob yubora olmaydi, 10 daqiqa |
| `m32-obuna` | majburiy obuna: o'chiq bo'lsa Telegram'dan so'ralmaydi, uch xil vaqti, fayl qayta so'ralmaydi, to'silmaydigan har bir yo'l, Telegram xatosida odam o'tadi va adminga bitta xabar, kanal qo'shish |
| `m19-admin` | karta va Stars paneldan, chek saytdan va botdan, takror chek, rad etish va qaytarish, tushum, ro'yxatlar, jurnal |
| `e2e/admin` | admin kartani kiritadi, talaba chek yuboradi, tarifni admin tasdig'i ochadi (390, 768, 1440 px) |
| `e2e/promo` | havola → kirish → tasdiq → tarif ochildi; chegirma to'lov oynasigacha boradi; admin havolani nusxalaydi (390, 768, 1440 px) |
| `e2e/muallif` | admin to'ldiradi va yoqadi, mehmon ko'radi, o'chirsa sahifa yo'qoladi; uzun matn 390, 768, 1440 px da |
| `e2e/obuna` | obuna so'ralganda fayl va yozilgan savollar yo'qolmaydi, admin kanalni tekshirib saqlaydi |
| `e2e/oqim` | fayl yuklash → tekshirish → yechish → natija → xatolar, taqvim va guruhlar, reja va katak daftar (390, 768, 1440 px) |
| `e2e/xona` | xonani ochgan odam muddat qo'yadi, tahlilni ko'radi, Excel oladi, yangi test tuzadi; qatnashchi bularni ko'rmaydi (390, 768, 1440 px) |
| `e2e/osish` | testga OTM va fan yoziladi, uchinchi test bilan bo'lim ochiladi, admin soxta do'stni chiqaradi, OTM qo'shadi (390, 768, 1440 px) |
| `e2e/sessiya` | token brauzer xotirasida yo'q, sessiya cookie bilan tiklanadi, chiqish, server vaqtincha javob bermasa, boshqa hisob (390, 768, 1440 px) |
| `e2e/mini-app` | Mini App: fayldan natijagacha Telegram tugmalari bilan, kartochka, tarif, Click va Stars, guruh xonasi, do'st taklifi, eslatma, eskirgan `initData`, Telegram Web iframe'i cookie'siz, saytga kirish, mavzu, eski Telegram |

### Qabul mezonlari → qaysi test
| Mezon | Test |
|---|---|
| Bepul foydalanuvchi Editor/Flashcards/eksport → 402 | `m0-idor-http`, `m7-export-srs` |
| Admin obuna bergach darhol ochiladi (< 5 s) + Telegram xabari | `m2-admin-http` (ochilish); xabar `server.ts` admin marshrutida (bot tokeni bilan) |
| Bir buyurtmani 10 marta "to'landi" → obuna 1 marta | `m1-subscription-core`, `m3-payments` |
| Boshqa foydalanuvchi ID siga so'rov → 403 | `m0-idor-http`, `m6-library-http` |
| Botda 5 usulda test yaratib yechish | `m4-bot` (5 usul + chatda yechish), `m6-library-http` (Mini App/web yechish) |
| 150 savolli HEMIS fayl 5 soniyada hisobot bilan | `m5-parser-ai` |

---

## 💾 Ma'lumotlar Bazasini Zaxiralash (Backup)

SQLite bazasining xavfsiz va yaxlit nusxasini yaratish uchun:

```bash
npx tsx scripts/backup.ts
```
Zaxira nusxalari `./data/backups/` katalogida vaqt tamg'asi bilan saqlanadi va eski nusxalar (14 kundan oshgan) avtomatik tozalanadi.

Serverda har kecha `scripts/nightly-backup.ts` ishlaydi: nusxani siqadi, tekshiradi va `BACKUP_CHAT_ID` yopiq kanaliga yuboradi ([docs/RUNBOOK.md](docs/RUNBOOK.md), 4-bo'lim).

---

## ⚖️ Litsenziya

MIT License © 2026 QUIZGEN Team.
