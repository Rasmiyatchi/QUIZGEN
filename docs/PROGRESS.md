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

## v4 (TZ: `docs/TZ_V4.md`)

| Bosqich | Mazmun | Branch | Holat |
|---|---|---|---|
| **F0** Production blokerlari | SPA/dist (server bundle sizishi yopildi), /api 404, trust proxy, VACUUM INTO backup, fail-fast, /api/health, 5 MB + worker parse navbati, graceful shutdown, unhandledRejection (DEC-019) | `v4/f0-hardening` | ✅ 214/214 test |
| **F1** AI xarajati | | `v4/f1-ai-cost` | ⏳ |
| **F2** TMA native | | `v4/f2-tma` | ⏳ |
| **F3** O'sish | | `v4/f3-growth` | ⏳ |
| **F4** Deploy | | `v4/f4-deploy` | ⏳ |

## v5 (TZ: `docs/TZ_V5.md`)

| Bosqich | Mazmun | Branch | Holat |
|---|---|---|---|
| **F0** Buzuq joylar | server aralashtirish, `wrong_only`, `pay_demo` teshigi, cheklar himoyasi va admin tasdig'i, `start_code`, vidjet, Telegram Web sessiyasi, limitlar, kutubxona/natija/yuklash sahifalari (DEC-020) | `v5/f0-fixes` | ✅ 250/250 test |
| **F1** Bot, mehmon, matnlar | chatlar navbati, fonda `/broadcast`, Mini App tugmalari, sodda xato matnlari, noaniq javobni egasi belgilaydi, `/library` va `/pricing` mehmonga ochiq, yangi test `unlisted`, SEO va OG, va'dalar olib tashlandi (DEC-021) | `v5/f1-bot-guest` | ✅ 281/281 test |
| **F2** AI xarajati | Gemini bitta modulda, `GEMINI_MODEL`, matn va chiqish chegarasi, `ai_usage`, kunlik budjet va adminga xabar, fayl keshi, admin panelda xarajat (DEC-022) | `v5/f2-ai-cost` | ✅ 315/315 test |
| **F3** Serverga chiqarish | `deploy/` (systemd, nginx, `setup.sh`, `quizgen-release`), CI va qo'lda chiqarish, o'zi qaytish, tungi zaxira va tiklash, `docs/RUNBOOK.md`, server kodi ochilib qoladigan teshik yopildi (DEC-023) | `v5/f3-deploy` | 334/334 test. CI topgan audit log xatosi tuzatildi. Server sinovi egasida |
| **F4** Dizayn poydevori | tokenlar va lokal shriftlar, 10 ta komponent, `/ui` ko'rgazmasi, hamma sahifa alohida yuklanadi, oddiy skroll, blur va emoji yo'q, landing JS 156 KB dan 103 KB ga tushdi (DEC-024) | `v5/f4-design` | ✅ 348/348 test |
| **F5** Sayt ekranlari | landing, tekshirish, test, natija, kabinet, kutubxona, tariflar, tarix, profil, kartochkalar, yangi test, muharrir; chipta raqami, xatolar daftari, `/mistakes`; kabinet, kutubxona va tarif API'lari; Telegram SDK faqat Telegram ichida; Playwright (DEC-025) | `v5/f5-screens` | ✅ 369/369 test, Playwright 6/6. Lighthouse mobil (15 sahifa, 3 tadan o'lchov, medianasi): Performance 94–100, Accessibility 100. Landing JS 105 KB. CI'da ham o'tdi. Haqiqiy telefonda hali sinalmagan |
| **F6** Mini App | `src/tma/` (SDK, tugmalar navbati, hook'lar, qobiq), bosh sahifa, test va natija ekranlari dizayn bo'yicha, hamma ekranda Telegram tugmalari, `initData` bilan jim sessiya, `startapp` havolalari, tashqi brauzerda to'lov, `shareMessage`, `?tma=mock` (DEC-026) | `v5/f6-tma` | ✅ 393/393 test, Playwright 14/14, haqiqiy Telegram SDK bilan tekshirildi. Landing JS 107,4 KB. Haqiqiy Android, iOS, Desktop va Telegram Web sinovi egasida |
| **F7** Botning yangi ko'rinishi | bitta ish — bitta xabar, fayl darhol testga aylanadi, `Botda 10 ta savol`, `Guruhga yuborish`, namuna test, beshta buyruq va "Ochish" tugmasi, hamma matn emojisiz (DEC-027) | `v5/f7-bot` | ✅ 425/425 test, Playwright 14/14. Haqiqiy Bot API matn, tugma va so'rovnomalarni qabul qildi. Guruhga yuborish BotFather'da inline rejim va Mini App yoqilgach sinaladi |
| **F8** Guruh, taqvim, eslatma | guruh xonasi va reyting xabari, `/rooms`, `/room/:id`, sessiya taqvimi, kunlik eslatma, Telegram Stars (o'chiq) va `/paysupport`, 3 ta shikoyatda kutubxonadan yashirish, voronka va qaytish hisoboti (DEC-028) | `v5/f8-guruh` | ✅ 474/474 test, Playwright 22/22. Landing JS 107,6 KB. Haqiqiy guruhda va haqiqiy Stars to'lovi bilan sinov egasida |
| **Admin panel** (egasining talabi) | karta raqami va Stars narxi paneldan, chek saytdan ham botga rasm qilib ham keladi va faqat admin tasdig'i bilan tarif ochadi, takror chek belgisi, qaytarish, kunlik tushum, foydalanuvchi kartasi, filtr va qidiruv, telefonda ham ishlaydigan yangi ko'rinish (DEC-030) | `v5/admin-panel` | ✅ 498/498 test, Playwright 25/25. Landing JS 107,7 KB. Haqiqiy karta va haqiqiy chek bilan sinov egasida |
| **Katta HEMIS fayli** (egasining xabari) | mingdan ortiq savolli fayl endi saqlanadi, uzilgan ajratuvchilar tuzatiladi, savol raqami matndan tushadi, UTF-16 `.txt`, saqlash 3,4 s o'rniga 27 ms (DEC-031) | `fix/katta-hemis-fayl` | ✅ 511/511 test, Playwright 25/25. Landing JS 107,6 KB. Haqiqiy fayl `.txt` va Word ko'rinishida saytda va botda sinaldi |
| **Katta faylni bo'lish** (egasining qarori) | bitta testga sig'magan fayl tartib bilan bir nechta testga bo'linadi, qismlar saytda va botda yonma-yon (DEC-032) | `feat/faylni-bolish` | ✅ 518/518 test, Playwright 25/25. Landing JS 107,6 KB. 1197 savolli haqiqiy fayl saytda (kompyuter va telefon o'lchamida) va soxta Telegram bilan botda sinaldi |

## v6 (TZ: `docs/TZ_V6.md`)

| Bosqich | Mazmun | Branch | Holat |
|---|---|---|---|
| **F0** Jimgina yo'qoladigan narsalar | daraja, indeks va formula matnga o'tadi, rasm va o'qilmagan formula egasiga ko'rsatiladi, matnli ramka savolni buzmaydi, `www`, AI kuni Toshkent bo'yicha, muddatsiz promokod, yo'q odamni bloklash, `<1` foiz, `check-ai`, PDF oqimi serverni yiqitmaydi (DEC-033) | `v6/f0-parser` | ✅ 566/566 test, Playwright 25/25. Landing JS 107,6 KB. Haqiqiy AI kaliti va haqiqiy `www` sertifikati bilan sinov serverda, egasida |
| **F1** Haqiqiy imtihondek | boshlash oynasi: savol soni, vaqt, oraliq, hali tushmaganlari va xato qilinganlari; butun fayldan yoki tanlangan testlardan bitta imtihon; xona sozlamasi; reytingga faqat to'liq imtihon; limit fayl bo'yicha, joy bo'lmasa test 24 soat turadi (DEC-034) | `v6/f1-imtihon` | ✅ 594/594 test, Playwright 33/33. Landing JS 107,7 KB. Bepul limitni 20 dan 3 ga egasi panelda tushiradi. Haqiqiy guruhda sinov egasida |
| **F4** Kunlik reja va o'yin elementlari | imtihongacha reja va bugungi vazifalar, katak daftar (kabinet, test, natija), katak yoki qatordan mashq, XP yangi to'lgan katak uchun, dam olish kuni, 12 ta muhr, guruh maqsadi, eslatma reja haqida (DEC-035) | `v6/f4-oyin` | ✅ 617/617 test, Playwright 37/37. Landing JS 107,8 KB. Haqiqiy botdagi kunlik eslatma va haqiqiy guruhda sinov egasida |
| **F2** Rasmli savollar | Word'dagi rasm savol va variantda ko'rinadi, kattalashadi, muharrirda qo'shiladi va almashadi, eksportga tushadi; to'g'ri javobni oshkor qilmaydi; rasm va cheklar haftalik zaxirada (DEC-036) | `v6/f2-rasm` | ✅ 651/651 test, Playwright 41/41. Landing JS 107,8 KB. 200 rasmli fayl: xotira 243 MB gacha, asosiy oqim 70 ms dan ko'p to'xtamadi (Windows'da o'lchandi). Serverda va haqiqiy Telegram kanalida sinov egasida |
| **F3** Izoh va xato javoblar | natijada "Javob xato", talaba izohi va "Foydali", shikoyat admin navbatida; egasi belgilangan savolni tekshirish sahifasida tuzatadi, uch kishidan keyin bot xabari; izoh o'rganishda va kartochkada ham chiqadi, imtihon paytida yopiq; AI izohi odatda o'chiq, bir savolga bir marta yoziladi (DEC-037) | `v6/f3-izoh` | ✅ 674/674 test, Playwright 48/48. Landing JS 107,9 KB. Haqiqiy Gemini kaliti va botning haqiqiy xabari sinalmadi |
| **F5** Guruh sardori va o'qituvchi | xonani ochgan odamga tahlil (o'rtacha, eng qiyin 10 savol, tugatmaganlar), Excel, eng qiyin savollardan yangi test, xona muddati va guruhda "Yopilgan"; 5 kishigacha bepul, ko'pi Pro (DEC-038) | `v6/f5` | ✅ 696/696 test, Playwright 58/58 (7 tasi 60 soniyaga sig'may, bittadan qayta yurgizilganda o'tdi: kompyuterda xotira yetmagan). Landing JS 108,0 KB. Haqiqiy Telegram guruhida sinalmadi |
| **F6** O'sish | do'st taklifi (`ref_<kod>`, 3 ta do'st uchun 7 kunlik Start, ko'pi bilan 4 marta), admin ro'yxati va bekor qilish; testga ixtiyoriy OTM va fan, `/library/<otm>/<fan>` bo'limlari va `sitemap.xml`; bir xil testlar kutubxonada bitta (DEC-039) | `v6/f6` | ✅ 727/727 test, Playwright 65/65. Landing JS 108,2 KB. Haqiqiy Telegram'da taklif havolasi bilan kirish sinalmadi |
| **F7** Ishonchlilik | kutilmagan server xatosi adminga (bir xili soatiga bir marta, matnsiz), dushanba 09:00 da haftalik hisobot, 200 MB ga yetgan keshdan 60 kun ishlatilmagani o'chadi, token `localStorage` dan olindi; rasm va cheklar zaxirasi F2 da qilingan (DEC-040) | `v6/f7` | ✅ 753/753 test, Playwright 79/79 (bitta yangi test o'z xatosi sabab yiqildi, tuzatilib qayta o'tdi). Landing JS 108,3 KB. Production build xabarlarni soxta Telegram'ga yubordi, haqiqiysida sinalmadi |
| **F8.1, F8.2** Telegram quizi (`docs/TZ_V6_QUIZ.md`) | hamma savol botda chiqadi: uzuni va rasmlisi to'liq xabar bilan; shaxsiy chatda savol soni, vaqt va qaysi savollar tanlanadi, `/stop`, to'xtab turish va davom etish, qayta yonishdan keyin o'sha savol (DEC-041) | `v6/f8-quiz` | ✅ 787/787 test, Playwright 76/79, qolgan uchtasi alohida yurgizilganda o'tdi (bittasi haqiqiy xato edi, tuzatildi; ikkinchisi band kompyuterda vaqtga sig'magan). Landing JS 108,3 KB. Haqiqiy Telegram'da sinalmadi |
| **F8.3** Guruhda jonli quiz | `Guruhda o'ynash`: kutish xabari, hamma bir vaqtda bir xil savolga javob beradi, har 10 savolda oraliq natija, oxirida birinchi 10 o'rin, eng qiyin savol va ilovaga tugmalar; server yangilansa davom etadi, daqiqada 18 xabardan oshmaydi, hisobi yo'q odamga hisob ochilmaydi (DEC-042) | `v6/f8-guruh` | ✅ 824/824 test, Playwright 79/79. Landing JS 108,4 KB. Haqiqiy guruhda sinalmadi |
| **F9.1** Promokod (`docs/TZ_V6_F9.md`) | kod uch yo'l bilan ishlaydi: havola, bot (`/promokod`) va sayt bilan Mini App (`Promokodim bor`); bepul kun avval so'raladi, chegirma eski narx yonida chiqadi, urinishlar cheklangan, bor kod qayta yaratilmaydi; adminda havola, post matni va kimlar ishlatgani. Botdagi Click va Payme havolasi endi buyurtma summasini oladi (DEC-043) | `v6/f9-promo` | ✅ 852/852 test, Playwright 89/89. Landing JS 108,4 KB. Haqiqiy Telegram'da va haqiqiy to'lov bilan sinalmadi |
| **F9.2** Loyiha muallifi va savollar | admin panelda `Loyiha haqida` (standart o'chiq): botda `/muallif`, saytda va Mini App'da `/about`, `/contacts` ham shundan oladi; Yordam ekranida `Savol yozish`, admin reply qilsa javob o'sha odamga boradi, `/paysupport` ham shu yo'lda; migratsiya 24 (DEC-044) | `v6/f9-muallif` | ✅ 871/871 test, Playwright 94/94 (2 tasi ataylab o'tkazilgan: umumiy sozlama faqat 390 px da saqlab ko'riladi). Landing JS 108,6 KB. Haqiqiy Telegram'da sinalmadi |
| **F9.3** Majburiy obuna | admin panelda 3 tagacha kanal yoki guruh (standart o'chiq), bot u yerda admin bo'lsagina saqlanadi; obuna ikkinchi fayldan, birinchisidan yoki boshidan so'raladi, a'zo bo'lgach yuborilgan fayl o'zi testga aylanadi; yechish, natija, xona, to'lov va promokod to'silmaydi; Telegram javob bermasa odam o'tadi, adminga bitta xabar; ko'rdi, o'tdi, ketdi hisobi; migratsiya 25 (DEC-045) | `v6/f9-obuna` | ✅ 913/913 test, Playwright 104/104 (2 tasi ataylab o'tkazilgan). Landing JS 108,6 KB. Haqiqiy kanal bilan sinalmadi |

## Ma'lum cheklovlar / keyingi qadamlar
* Majburiy obunani yoqishdan oldin: botni kanalga admin qiling, admin panelda kanalni qo'shing, keyin bepul tarifdagi ikkinchi hisob bilan ikkita fayl yuborib ko'ring (DEC-045).
* Telegram quizini telefonda bir marta sinang: uzun savol, rasmli savol, 15 soniyalik vaqt, `/stop`. Uzun savol hozir alohida xabarda keladi, so'rovnomaning `description` maydoni qulayroq ko'rinsa almashtiriladi (DEC-041).
* Fayl keshi 200 MB ga yetsa, 60 kun ishlatilmagan yozuvlar o'chadi. Hammasi yangi bo'lsa, joy bo'shaguncha yangi fayllar keshlanmaydi (DEC-040).
* Xato haqidagi xabar va haftalik hisobot faqat server ishlab turganda ketadi. Server butunlay o'chib qolganini tashqi kuzatuvchi (masalan, UptimeRobot) aytishi kerak: u ulanmagan.
* Muharrirdagi eksport faylni brauzer yuklab olishi bilan beradi, Telegram ichidagi oynada bu ishlamasligi mumkin. `downloadFile` (8.0+) uchun faylning vaqtinchalik ochiq havolasi kerak bo'ladi (F6 matnida yo'q, qilinmadi).
* Mini App'da kulrang yozuvlar Telegram mavzusining o'z rangida (dizayn tokenlari shunday). iOS yorug' mavzusida ularning kontrasti 3,3:1, saytdagi 4,5:1 dan past.
* Bot oddiy savolni hech kimga uzatmaydi, faqat `/paysupport` xabari adminlarga boradi. "Aloqa" sahifasi esa savollar uchun ham botni ko'rsatadi. Egasi manzil berishi kerak.
* Telegram bot va Mini App ichida raqamli xizmatni faqat Stars bilan sotishga ruxsat beradi. Karta u yerda ham qoldi, egasining qarori (DEC-029).
* Server yonayotganda Telegram javob bermasa, bot qayta urinadi, lekin har safar uzoqroq kutadi va logga yozmaydi (grammY'ning o'z tartibi). Logda "Telegram bot: polling rejimi" yoki "webhook rejimi" chiqmasa, serverni qayta yoqing.
* PDF'da daraja, indeks va formula tanilmaydi: PDF matnida ularning belgisi yo'q. Word nusxasi aniqroq o'qiladi (DEC-033).
* HEMIS shaklida bo'lmagan fayldan AI tuzgan testda rasm haqida ogohlantirish chiqmaydi.
* Testlar: `npm test` ham, `npx tsx --test …` ham vaqtinchalik bazada ishlaydi. Bazaga tegadigan yangi test faylining birinchi importi `./helpers/private-db.ts` bo'lsin.
* Anonim foydalanuvchi `/api/generate-quiz` orqali HEMIS faylni bepul tahlil qila oladi (mahsulot qarori) — parse navbatini band qilishi mumkin; IP bo'yicha 5/daqiqa limit va navbat (429) bilan cheklangan.
* Haqiqiy guruhda bir marta sinang: xonaga muddat qo'ying, "Hozir yopish"ni bosing va guruhdagi xabarda "Yopilgan" chiqishini ko'ring. Mini App'da "Excel qilib olish" fayli bot chatiga kelsin (DEC-038).
* AI izohi haqiqiy Gemini kaliti bilan sinalmagan. Yoqishdan oldin serverda AI'ni tekshiring (RUNBOOK, 6-bo'lim), keyin bir necha savolda izohni o'qib ko'ring (DEC-037).
* Rasm va cheklar kanalga haftada bir marta ketadi: server butunlay yo'qolsa, oxirgi bir haftaniki tiklanmasligi mumkin. Hosting panelidagi snapshot buni yopadi (DEC-036).
* Rasm faqat `.docx` dan olinadi. PDF'dagi rasm avvalgidek faqat ogohlantirish beradi (DEC-036).
* Rasmli Word fayllar ko'pincha 5 MB dan katta bo'ladi. `MAX_UPLOAD_MB` (hozir standart 5, eng ko'pi 20) ni ko'tarish egasining qarorida, 20 MB li fayl xotirani 190 MB gacha oshirdi.
* 2 GB swap, haqiqiy domen sertifikati va GitHub Actions hali haqiqiy serverda sinalmagan (DEC-023).
* **Bot tokeni git tarixida** (`f589379`, `eff9f3c`) — BotFather'da `/revoke` qiling; tarixni qayta yozish qaror egasiga qoldirilgan.
* **Haqiqiy tashqi tizimlar bilan qo'lda sinov kerak:** Telegram webhook/polling, Click/Payme sandbox, Telegram Payments tokeni, Gemini (testlarda tarmoqqa chiqilmaydi, chaqiruvlar tutib olinadi).
* Sayt faqat o'zbekcha (DEC-025). `src/lib/i18n.tsx` dagi ruscha matnlar ishlatilmaydi.
* Bepul va Start tarifida bitta testga 300 tagacha savol sig'adi, TZ misolidagi 412 savolli fayl ikkita testga bo'linadi (DEC-032). Limitni egasi hal qiladi.
* AI vazifalari jarayon xotirasida (bir nusxa); bir nechta server bo'lsa tashqi navbat (Redis) kerak.
* Telegram'ga "admin obuna berdi" xabari bot tokeni bo'lmagan test muhitida tekshirilmaydi (kod yo'li mavjud).
