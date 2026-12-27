# QUIZGEN v6 — Claude Code uchun texnik topshiriq

2026-yil 27-dekabr. `TZ_V5.md` dan keyingi ishlar. Kod havolalari `92929ad` commit holatiga tegishli.

## 1. Maqsad

QUIZGEN ishga tushdi: sayt, bot va Mini App `quizgen.uz` da ishlayapti. v6 mavjud narsani qayta yozmaydi, faqat ustiga qo'shadi. Uchta natija kerak:

1. Fayldagi savol hech qachon jimgina buzilmaydi (F0, F2).
2. Mashq haqiqiy imtihonga o'xshaydi (F1).
3. Talaba imtihongacha har kuni qaytadi, guruhini olib keladi (F4, F5, F6).

**Asosiy yo'nalish: AI kam, foyda ko'p.** Yangi ishlarning deyarli hammasi token sarflamaydi. AI faqat F3.3 da, standart holatda o'chiq.

| Navbat | Bosqichlar | Nega shu tartibda |
|---|---|---|
| 1. Sessiyadan oldin | F0, F1 | Eng ko'p foyda, eng kam xavf |
| 2. Sessiya davomida | F4, F2 | Kunlik reja va o'yin elementlari odamni qaytaradi. Rasm tibbiyot, kimyo, matematikani ochadi |
| 3. Sessiyadan keyin | F3, F5, F6, F7 | Izohlar, guruh tahlili, o'sish |

## 2. Buzilmaydigan qoidalar

- `CLAUDE.md` dagi hamma qoida kuchda. Zid kelsa, `CLAUDE.md` ustun.
- **Ishlab turgan oqim o'zgarmaydi.** Yangi imkoniyat ixtiyoriy parametr bilan qo'shiladi. Parametr berilmasa, API avvalgidek javob beradi.
- Mavjud testlar o'zgartirilmasdan o'tadi. Talab ataylab o'zgargan bo'lsa, `DECISIONS.md` da sababi yoziladi.
- Migratsiya faqat ustun va jadval qo'shadi (`016` dan boshlab). Ustun o'chirilmaydi: `quizgen-release rollback` ishlashi kerak.
- Yangi runtime paket yo'q. Juda zarur bo'lsa, avval egasidan so'raladi.
- Server: 1 vCPU. Xotira hisobi 1 GB bo'yicha qoladi (`MemoryMax=600M`). Og'ir ish worker thread'da.
- **`main` ga push qilingan narsa darrov haqiqiy saytga chiqadi.** Shuning uchun har bosqich alohida branch'da. Egasi tasdiqlagandan keyingina `main` ga qo'shiladi.

---

## F0 — Jimgina yo'qoladigan narsalar

### F0.1 Daraja va indeks yo'qoladi (kritik)

**Hozir.** `shared/parser/docx-extract.ts:87` faqat `<w:t>` matnini oladi. Word'da `10⁵ nechaga teng?` deb yozilgan savol **`105 nechaga teng?`** bo'lib saqlanadi, `needsReview = false`. Talaba noto'g'ri savolga javob beradi va buni hech kim bilmaydi. Sinab ko'rilgan.

**Talab.**
- `w:vertAlign` = `superscript` yoki `subscript`: Unicode belgisi bo'lsa shu (`10⁵`, `H₂O`), bo'lmasa `^(…)` yoki `_(…)`.
- Parser belgilari (`#`, `*`, `====`, `A)`) bu o'zgarishdan ta'sirlanmaydi.
- Mammoth zaxira yo'lida ham (`<sup>`, `<sub>`) shu qoida.

### F0.2 Formula yo'qoladi (kritik)

**Hozir.** `Hisoblang: ½+x` (`m:oMath`) savoli **`Hisoblang:`** bo'lib qoladi, ogohlantirish yo'q. Sinab ko'rilgan.

**Talab.**
- Sodda formulalar bir qatorli matnga aylanadi: kasr `(1)/(2)`, daraja, indeks, ildiz `√(…)`, yig'indi belgisi.
- Matnga aylantirib bo'lmagani: `[formula]` va savol `needs_review`, yangi `review_reason = 'formula'`.

### F0.3 Rasm yo'qoladi (kritik)

**Hozir.** Rasmli savolda (`w:drawing`, `w:pict`) rasm tashlab yuboriladi, matn qoladi, `needsReview = false`. Sinab ko'rilgan.

**Talab (F2 gacha).**
- Matnda `[rasm]`, savol `needs_review`, `review_reason = 'image'`.
- Tekshirish sahifasida ikki tugma: `Rasmsiz ham tushunarli` (savol testga kiradi) va `Testdan olib tashlash`.
- Yuklash natijasida bitta qator: "8 ta savolda rasm bor, ularni tekshiring."
- PDF uchun: sahifada rasm bo'lsa, umumiy ogohlantirish yetarli.

`PARSER_VERSION` oshiriladi, eski kesh ishlatilmaydi. Avval yuklangan testlar o'zgarmaydi.

### F0.4 `www.quizgen.uz` ochilmaydi

**Hozir.** DNS'da `www` shu serverga qaragan, sertifikat esa faqat `quizgen.uz` uchun olingan. Brauzer `ERR_CERT_COMMON_NAME_INVALID` beradi. Tekshirilgan.

**Talab.** `deploy/setup.sh`: `www.DOMEN` DNS'da shu serverga qaragan bo'lsa, sertifikatga qo'shiladi (`--expand`), aks holda o'tkazib yuboriladi. nginx `www` ni `https://DOMEN` ga 301 qiladi. Skript qayta ishga tushirilganda mavjud sertifikat va `.env` buzilmaydi. `RUNBOOK.md` ga bitta qator.

### F0.5 Mayda, lekin ko'rinadigan

| Nima | Hozir | Talab |
|---|---|---|
| AI kunlik limiti | UTC kuni, Toshkentda 05:00 da yangilanadi (`entitlements.ts`, `todayStr`) | `shared/tashkent.ts` dagi kun |
| `expiresDays=0` promokod | darhol eskiradi | Muddatsiz yoki forma xatosi, admin panelda aniq yoziladi |
| Yo'q foydalanuvchini bloklash | "muvaffaqiyatli" deydi | 404 |
| `priority` ("Ustuvor tezlik") | hech narsa qilmaydi | Admin panelda "ishlatilmaydi" deb belgilanadi. Tarif matnida va'da qilinmaydi |
| 1/300 natija | 0 foiz ko'rinadi | 0 dan katta ball `<1` foiz bo'lib ko'rinadi, hisob o'zgarmaydi |

### F0.6 AI modelini tekshirish

Birinchi zaxirada `ai_usage` bo'sh edi: AI haqiqiy serverda hali sinalmagan. `GEMINI_MODEL` ning ishlayotganini haqiqiy kalit bilan bitta kichik so'rovda tekshiradigan `scripts/check-ai.ts` yozing (kalit chiqarilmaydi). Model topilmasa (404), adminga bot xabar beradi va qaysi sozlamani o'zgartirishni aytadi. Model nomi va narxini Google'ning joriy hujjatidan oling, yoddan yozmang: v5 dagi `gemini-2.5-flash-lite` ning muddati haqida Google hujjatlari bir-biriga zid.

**Qabul:** `tests/m21-parser-belgilar.test.ts`. Har biri uchun haqiqiy `.docx` tuzilishidagi namuna: daraja, indeks, sodda va murakkab formula, savolda rasm, variantda rasm, jadval ichida rasm. Belgisiz fayllarning natijasi avvalgi bilan bir xil.

---

## F1 — Haqiqiy imtihondek

**Muammo.** Yuklangan bazaning hammasi bitta imtihon bo'ladi. 1197 savolli fayl to'rtta testga bo'linadi va har biri 300 savolli. Yakuniy imtihonda esa katta bazadan bir nechta o'nta savol tasodifiy tushadi. Hozir buni mashq qilib bo'lmaydi: `POST /api/attempts` da `limit` faqat `scope = 'mistakes'` uchun ishlaydi.

### F1.1 Imtihon sozlamasi

`POST /api/attempts` ga ixtiyoriy maydonlar:

| Maydon | Ma'nosi |
|---|---|
| `count` | Nechta savol tushadi |
| `minutes` | Vaqt, testdagi o'rniga |
| `from`, `to` | Savollar oralig'i, masalan 101–200 |
| `pick` | `random` (standart), `unseen` (hali tushmaganlari oldin), `weak` (xato qilinganlari oldin) |

- Tanlash **serverda**, `question_order` ga yoziladi. Baholash, davom ettirish va natija hozirgi `resolveOrder` bilan ishlayveradi.
- `count` testdagidan ko'p bo'lsa, xato emas, hammasi olinadi.
- Boshlash oynasida tayyor tugmalar: `20`, `30`, `50`, `Hammasi`, va o'zi yozadigan maydon. Oxirgi tanlov shu qurilmada eslab qolinadi.
- "Hammasi" hozirgi xulqni aynan beradi.

### F1.2 Bo'lingan fayldan bitta imtihon

Bitta fayldan chiqqan qismlar (DEC-032) bir-birini tanimaydi. `quizzes.bundle_id` ustuni: bitta `publish()` dan chiqqan qismlar bir xil qiymat oladi. `scope = 'bundle'` urinish butun fayldan tasodifiy savol tanlaydi. Ko'p testli urinish mexanizmi `scope = 'mistakes'` da bor (`getAttemptQuiz`), shuni kengaytiring, yangisini yozmang.

Eski qismlarni nomidagi oraliq ("1–300: …") bo'yicha avtomatik bog'lamang: egasi kabinetda bir nechta testni belgilab `Birga yechish` ni bosadi.

### F1.3 Reyting adolatli qolsin

- Test reytingiga faqat to'liq imtihon kiradi (`count` va oraliqsiz).
- Guruh xonasi ochilganda sozlama tanlanadi (`rooms.count`, `rooms.minutes`). Xonada hamma bir xil sondagi savol oladi, savollarning o'zi har kimda har xil tushishi mumkin. Buni xona matni aytadi.

### F1.4 Bepul va pullik chegarasi

**Egasining qarori** (2026-12-27): HEMIS fayldan test tuzish va yechish bepul. Bepul tarifda 3 tagacha saqlanadi, ortig'i pullik.

- **Limit test bo'yicha emas, fayl bo'yicha sanaladi.** Bu shart: hozir bepul tarifda 1197 savolli bitta fayl 4 ta test bo'ladi (DEC-032), 3 talik limitda birinchi faylning o'ziyoq sig'maydi. `bundle_id` bir xil bo'lgan qismlar bitta hisoblanadi.
- **Tartib muhim.** Avval shu o'zgarish chiqadi, keyin egasi admin panelda bepul tarifning "Testlar soni" ni 20 dan 3 ga tushiradi. Teskarisi qilinmaydi.
- Ortiqcha testi bor odamdan hech narsa o'chirilmaydi va yopilmaydi. Faqat yangisini saqlab bo'lmaydi.
- To'rtinchi faylda odam **ishini yo'qotmaydi**: fayl o'qiladi, imtihon boshlanadi, natija ko'rinadi. Saqlanmagan test 24 soatdan keyin o'chadi, bu oldindan aytiladi. Tugmalar: `Eskisini o'chirish` va `Tarifni ko'rish`.
- Namuna test, boshqalarning havolasi va kutubxonadagi test limitga kirmaydi.
- **Havola bilan ulashish bepul qoladi** (Q3): do'st havolani ochib, QUIZGEN'ni taniydi. Pullik bo'ladigani: guruh tahlili, Excel, muharrir, eksport, kartochka.

**Qabul:** `tests/m22-imtihon.test.ts`. 1197 savoldan 30 tasi takrorsiz tushadi. Sahifa yangilansa, o'sha 30 tasi qoladi. `unseen` hamma savolni ko'rsatib bo'lmaguncha takrorlamaydi. Parametrsiz so'rov natijasi eskisi bilan bir xil. Qisqa imtihon reytingga tushmaydi. Playwright: 390 va 1440 px da sozlash → yechish → natija.

---

## F2 — Rasmli savollar

F0.3 rasmni **yo'qotmaslikni** ta'minlaydi, F2 uni **ko'rsatadi**.

- `question_media(id, question_id, slot, file, mime, width, height, bytes)`. `slot`: `question` yoki variant raqami.
- Fayllar `DATA_DIR/media/` da. Nom tasodifiy, 128 bitdan kam emas. Bir xil rasm (sha256) bir marta saqlanadi.
- Faqat PNG, JPEG, GIF, WebP, magic-bytes bilan tekshiriladi. SVG, EMF, WMF qabul qilinmaydi: `needs_review` qoladi.
- Chegara: bitta rasm 1 MB, bitta fayldan 200 rasm, serverda jami 3 GB. To'lsa, matn saqlanadi, odamga aytiladi, adminga xabar boradi.
- Test o'chirilsa, boshqa testda ishlatilmayotgan rasmlar ham o'chiriladi.
- Rasm to'g'ri javobni oshkor qilmasin: fayl nomi va tartibida javob belgisi bo'lmaydi.
- Muharrirda rasm qo'shish, almashtirish, o'chirish.
- Botdagi `10 ta savol`: rasmli savol o'rniga boshqasi olinadi (uzun savollardagi hozirgi qoida kabi).
- Eksport: `.docx` rasm bilan, `.txt` va `.xlsx` da `[rasm]`.
- Interfeysda: bosganda kattalashadi, 390 px da yon tomonga chiqib ketmaydi, `alt` bor.
- **Zaxira.** `media/` tungi zaxiraga qanday kirishini F7.1 bilan birga hal qiling.

**Qabul:** rasmli `.docx` yuklash → tekshirish → yechish → natija. 200 rasmli faylda asosiy jarayon to'xtab qolmaydi, xotira 600 MB dan oshmaydi.

---

## F3 — Izoh va xato javoblar

**Muammo.** HEMIS fayldan kelgan savollarda izoh yo'q. Talaba xatosini ko'radi, sababini bilmaydi. Joy tayyor: `Result.tsx:123`, `Flashcards.tsx:207` va o'rganish rejimi `explanation` ni ko'rsatadi.

### F3.1 Javob xato (AI'siz)

O'qituvchi faylida ham xato javob bo'ladi.

- Natija sahifasida har savolda `Javob xato` tugmasi (`question_reports`), qaysi variant to'g'ri deb o'ylashi bilan.
- Test egasi tekshirish sahifasida ko'radi va o'zi tuzatadi. Kamida uch kishi belgilasa, egasiga bot xabar beradi.
- Javob avtomatik o'zgarmaydi, eski ballar ham.

### F3.2 Talaba izohi (AI'siz)

- Egasi va shu testni yechgan odam savolga qisqa izoh yozadi (300 belgi): "Qoidasi shunday eslab qolinadi…".
- Bitta savolda eng foydali bitta izoh ko'rinadi, qolgani yopiq. `Foydali` tugmasi, bir odam bir marta.
- Havola yozib bo'lmaydi, matn `escapeHtml` dan o'tadi, shikoyat mavjud navbatga tushadi. 3 ta shikoyatda yashirinadi.
- **Imtihon tugamaguncha izoh hech qayerda chiqmaydi:** u javobni oshkor qiladi.

### F3.3 AI izohi (standart holatda o'chiq)

Admin panelda `AI izoh` o'chirgichi. Yoqilsa:

- Faqat talaba izohi yo'q savolda, faqat bosilganda, 2–4 gap.
- **Bir marta yoziladi, hammaga ishlatiladi:** `explanations(content_hash, text, verdict, model, created_at)`. Qayta ochilganda token sarflanmaydi.
- AI kalitga qo'shilmasa, uni isbotlamaydi: "Faylda B belgilangan, lekin C to'g'ri bo'lishi mumkin. Darslikdan tekshiring."
- Faqat `ai.service.ts` orqali, umumiy kunlik budjet ichida. Limit: Q2. Ostida "AI yozgan, xato bo'lishi mumkin."

**Qabul:** imtihon paytida izoh so'ralsa 403. O'chirgich o'chiq bo'lsa, AI chaqiruvi 0. Bir xil savol ikki testda bitta AI chaqiruvi.

---

## F4 — Kunlik reja va o'yin elementlari

Hammasi bazadagi hisob, AI ishlatilmaydi.

### F4.1 Imtihongacha reja

`exams`, `user_mistakes` va kunlik eslatma bor. Ularni bitta rejaga ulang.

- `question_progress(user_id, question_id, seen, right_count, wrong_count, last_at)`. Yakunlangan urinishdan to'ldiriladi. `streak` ustuni katak holati uchun. Eski urinishlar bir martalik, bo'laklangan skript bilan ko'chiriladi, server to'xtamaydi.
- Kabinet va Mini App bosh sahifasida imtihon kartasi: "6 kun qoldi. 1197 savoldan 412 tasi ko'rilgan. Bugun 130 ta."
- Kunlik son: (ko'rilmagan + ochiq xato) / qolgan kun. Oxirgi kun faqat xatolar.
- `Bugungi mashq` tugmasi F1 dagi `unseen` va `weak` bilan urinish ochadi.
- Kunlik eslatma shu reja haqida yozadi. Yangi xabar turi qo'shilmaydi: kuniga bittadan ko'p emas.
- "Tayyorsiz", "80 foiz olasiz" kabi va'da yo'q. Faqat nima qilingani.

### F4.2 Katak daftar (asosiy element)

Har savol bitta katak. Butun fayl bitta daftar varag'i bo'lib ko'rinadi:

| Katak | Ma'nosi |
|---|---|
| bo'sh | hali ko'rilmagan |
| qizil | oxirgi javob xato |
| yarim | bir marta to'g'ri |
| to'la | ketma-ket ikki marta to'g'ri, turli kunda |

- Kabinetda, test sahifasida va natijada. Natijada yangi to'lgan kataklar ko'rinadi: "Bugun 24 katak to'ldi."
- Katak bosilsa, o'sha savol ochiladi. Qator tanlansa, o'sha oraliqdan mashq.
- Rang yagona belgi emas: shakli ham farq qiladi. 1200 katak telefonda sekinlashmasin (bitta SVG yoki canvas).
- Dizaynga mos: "Katak daftar" tokenlari, yangi rang yo'q.

### F4.3 XP, daraja va ketma-ket kunlar

XP, `streak_days` va darajalar bazada bor (`db.ts`), lekin XP va daraja faqat profilda ko'rinadi. Yangisini yozmang, shuni tartibga keltiring:

- Asosiy XP **yangi to'lgan katak** uchun. Bir testni qayta-qayta yechib XP yig'ib bo'lmaydi.
- Ketma-ket kun: kamida 10 savol. Haftada bir marta **dam olish kuni** o'zi ishlatiladi, bitta o'tkazib yuborilgan kun hisobni nolga tushirmaydi.
- Daraja faqat profil va kabinetda. Hech qanday funksiyani ochmaydi va yopmaydi.

### F4.4 Bugungi uch vazifa

Rejadan tuziladi: "20 ta yangi savol", "5 ta xatoni yopish", "bitta qisqa imtihon". Uchalasi bajarilsa, taqvimda shu kun muhrlanadi. Vazifa Toshkent vaqti bilan yangilanadi.

### F4.5 Muhrlar

12 tagacha, har biri aniq ish uchun: birinchi imtihon, daftar to'ldi, 7 kun, 100 xato yopildi, xona ochdi va hokazo. Ulashiladigan rasm serverda yasalmaydi, oddiy matn va havola yetadi. Rasmlar egasining dizayni, mashhur ilovalarnikiga o'xshatilmaydi.

### F4.6 Guruh maqsadi

Xonada reyting yonida umumiy maqsad: "Guruh 1000 katak to'ldirsin: 640". Hamma hissa qo'shadi, oxirgi o'rindagi ham.

### F4.7 Qilinmaydi

Jon, energiya, kutish, tasodifiy sovg'a, XP sotish, "do'stingiz sizdan o'zdi" xabarlari, umumiy sayt reytingi.


**Qabul:** `tests/m23-oyin.test.ts`. Bir testni 10 marta yechish 1 marta yechgandan ko'p XP bermaydi, agar yangi katak to'lmasa. Kun `Asia/Tashkent` bo'yicha almashadi. Imtihoni yo'q odamda hech narsa o'zgarmaydi.

---

## F5 — Guruh sardori va o'qituvchi

Xonada reyting va eng ko'p xato qilingan **bitta** savol raqami bor (`hardestQuestion`). Xona ochgan odamga ko'proq kerak:

- `/room/:id` da faqat ochgan odamga `Tahlil` bo'limi: eng qiyin 10 savol (matni, necha foiz xato, qaysi noto'g'ri variant ko'p tanlangan), o'rtacha natija, kim boshlab tugatmagan. Hammasi SQL bilan, AI'siz.
- `Excel qilib olish`: ism, natija, vaqt. `src/services/export.ts` dagi yozuvchidan foydalaning.
- Xonaga muddat (`closes_at`). O'tgach natija reytingga kirmaydi, xabarda "Yopilgan" yoziladi.
- `Xatolardan yangi test`: eng qiyin savollardan yangi `unlisted` test.
- **Maxfiylik.** Oddiy qatnashchi boshqalarning javoblarini ko'rmaydi. Xonaga kirishda "Natijangizni xona egasi ko'radi" yoziladi, Maxfiylik sahifasi yangilanadi.

Xona bepul qoladi, tahlil chegarasi Q3 da.

---

## F6 — O'sish

v5 da keyinga qoldirilgan ikki ish. Asosiy talablar `TZ_V4.md`, 148–151-qatorlarda.

1. **Taklif.** `startapp=ref_<kod>`. Do'st hisoblanadi: yangi akkaunt, birinchi testini tugatgan, o'zi emas. 3 ta do'st uchun 7 kunlik Start `activateSubscription()` orqali, `source = 'referral'`. Bir odamga eng ko'pi Q4. Admin panelda ro'yxat va bekor qilish.
2. **OTM va fan bo'yicha kutubxona.** Avval faqat ikki maydon: OTM va fan. Fakultet va guruh keyin. Test qo'shishda ixtiyoriy so'raladi. `/library/<otm>/<fan>` sahifasi: o'z `<title>` i, `sitemap.xml` da. Ichida kamida 3 ta test bo'lgan sahifagina ko'rinadi, bo'sh sahifa yaratilmaydi.
3. **Takror testlar.** Bir xil fayldan yuklangan ommaviy testlar kutubxonada bitta bo'lib ko'rinadi (fayl izi bo'yicha), eng ko'p yechilgani oldinda.

---

## F7 — Ishonchlilik

1. **Cheklar va rasmlar zaxirasi.** `proofs/` va `media/` zaxiraga kirmaydi. Haftada bir marta faqat yangi fayllar arxivi `BACKUP_CHAT_ID` ga. Bo'laklash `nightly-backup.ts` da bor. Tiklash tartibi `RUNBOOK.md` da va testda.
2. **Xato haqida xabar.** Kutilmagan server xatolari guruhlanadi. Bir xil xato bir soatda bir marta adminga boradi. Xabarda foydalanuvchi matni, token va kalit bo'lmaydi.
3. **Haftalik hisobot.** Dushanba 09:00 da adminga bitta xabar: yangi odam, qaytganlar, yuklangan fayl, to'lov, AI xarajati, disk.
4. **Fayl keshi.** 200 MB ga yetganda 60 kun ishlatilmagan yozuvlar o'chadi. Test va savollarga tegmaydi (Q5).
5. **Token.** `localStorage` dagi access token olib tashlanadi, httpOnly cookie qoladi. **Eng oxirida**: Telegram Web iframe'ida cookie cheklanishi mumkin, Mini App alohida tekshiriladi. Ishlamasa, qilinmaydi va sababi yoziladi.

---

## 3. Bozor (2026-12-27 holati)

| Kim | Nimasi kuchli | Bizga xulosa |
|---|---|---|
| hemis-test.netlify.app | Savol soni va oralig'i tanlanadi, darrov boshlanadi. Faqat `.txt` | F1 zarur: bu imkoniyat ularda bor, bizda yo'q |
| testolog.negiz.uz | Word'dan rasm va formulani saqlashini va'da qiladi. O'quv markazlari uchun | F0 va F2 |
| osontestol.uz | Maktab va o'qituvchi uchun test, tahlil, AI | F5 oddiy bo'lsin, maktab tizimiga aylantirmang |
| Quizlet | Yaratish va ulashish bepul, ko'p mashq pullik | Ulashish bepul qoladi |

Bu saytlarning ochiq sahifalari bo'yicha, ichkaridan sinalmagan.

## 4. Hozir qilinmaydi

| G'oya | Nega |
|---|---|
| Alohida Android yoki iOS ilova | Mini App shu ishni qiladi, uchinchi ilovani yuritish qimmat |
| Postgres, Redis, ikkinchi server | Bitta SQLite hozirgi yukka yetadi. Admin panel ko'rsatkichlari buni aytganda qaytiladi |
| Erkin AI suhbat, AI reja, AI maslahat | Token sarflaydi, foydasi kam. Reja va mashq oddiy hisob bilan qilinadi |
| Jonli bellashuv | Guruh xonasi yetarli, uning ishlatilishi ko'rilsin |
| Skaner qilingan PDF'ni o'qish | Avval nechta odam shunday fayl yuborayotganini `events` da sanang |

## 5. Egasi hal qiladi

Javob kelmasa, standart qiymat bilan davom eting va `DECISIONS.md` ga yozing.

| № | Savol | Standart |
|---|---|---|
| Q1 | Imtihon sozlamasi (F1) bepul bo'lsinmi? | Ha. `weak` tanlovi "faqat xatolar" kabi Start va undan yuqorida |
| Q2 | AI limitlari | AI izoh o'chiq. Yoqilsa: 0 / 5 / 20 / 40. AI test tuzish hozir 3 / 10 / 50 / 300, tavsiya 1 / 5 / 20 / 40 (`TZ_V5.md`, E2), admin paneldan o'zgaradi |
| Q3 | Ulashish pullikmi? | Yo'q. Havola va guruh xonasi bepul. Xona tahlili (F5) 5 kishigacha bepul, ko'pi Pro |
| Q4 | Taklif mukofoti chegarasi | Bir odamga ko'pi bilan 4 marta (28 kun) |
| Q5 | Eski kesh o'chirilsinmi? | Yo'q, ruxsat kelguncha o'chirilmaydi |
| Q6 | GitHub repozitoriysi ochiq va MIT litsenziyali. Pullik mahsulot uchun yopiq qilinsinmi? | Tegilmaydi. Egasi GitHub sozlamasidan qiladi |

## 6. Ish tartibi

1. Har bosqich o'z branch'ida: `v6/f0-parser`, `v6/f1-imtihon` va hokazo.
2. Boshlashdan oldin `main` ni pull qiling va shu bosqich haqidagi da'volarni kodda tekshiring. Bu hujjat xato bo'lsa, kodga ishoning va ayting.
3. Bosqich tugadi degani: lint, hamma test, build, `npm run size` va `npm run e2e` o'tdi. Landing JS 110 KB dan oshmadi.
4. Interfeys o'zgarsa, 390, 768 va 1440 px da, ikkala mavzuda skrinshot.
5. `PROGRESS.md` va `DECISIONS.md` yangilanadi.
6. **To'xtang va hisobot bering.** Egasi ko'rib "main ga qo'sh" demaguncha merge ham, push ham qilinmaydi.
