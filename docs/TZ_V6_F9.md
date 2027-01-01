# QUIZGEN v6/F9 — Promokod, loyiha egasi, majburiy obuna

2027-yil 1-yanvar. `TZ_V6.md` ning davomi, o'sha hujjatdagi 2- va 6-bo'lim qoidalari shu yerda ham kuchda. Kod havolalari `b465769` holatiga tegishli.

AI ishlatilmaydi. Yangi paket kerak emas. Uchala qism bir-biriga bog'liq emas, tartibi: F9.1 → F9.2 → F9.3.

---

## F9.1 — Promokodni odam ishlata olsin

### Hozir

Admin promokod yaratadi, server uni tekshiradi va ishlatadi (`/api/promos/validate`, `/api/promos/redeem`, `/api/subscriptions/order` dagi `promoCode`). Lekin **kodni yozadigan joy hech qayerda yo'q**: saytda ham, Mini App'da ham, botda ham. `PaymentDialog.tsx` buyurtmani `promoCode` siz ochadi. Ya'ni yaratilgan promokoddan hech kim foydalana olmaydi.

### Uch yo'l

| Yo'l | Qanday |
|---|---|
| **Havola** (asosiysi) | `t.me/<bot>?start=promo_TALABA2027` va `?startapp=promo_TALABA2027`. Odam bosadi, kod o'zi kiritiladi |
| **Bot** | `/promokod TALABA2027` yoki `/promokod`, keyin kodni yozadi. Tariflar va Hisobim ekranida `Promokodim bor` tugmasi |
| **Sayt va Mini App** | `/pricing` va to'lov oynasida `Promokodim bor` qatori. Bosilganda maydon ochiladi |

`promo_` qoidasi `shared/start-param.ts` ga, sahifasi `/pricing?promo=<KOD>`. Kirmagan odamda kod kirguncha saqlanadi.

### Kod turiga qarab

- **Bepul kun** (`free_days`): avval so'raladi: "Start tarifi 7 kunga ochiladi. Ishlataymi?" → `Ha, ochish`. Keyin: "Ochildi. 9-yanvar 14:20 gacha." Havola bosilishining o'zi kodni sarflamaydi.
- **Foiz yoki so'm**: tarif kartalarida eski narx ustidan chizilib, yangisi ko'rinadi. Chegirma to'lov oynasiga o'zi o'tadi. Yakuniy summani har doim server hisoblaydi.
- Faqat bitta tarifga tegishli kod boshqa tarifda o'chirilgan holda ko'rinadi va sababi yoziladi.
- Stars, Click va Payme summasi chegirma bilan mos chiqishini tekshiring. Stars narxi alohida maydonda: chegirma unga qo'llanmasa, promokod bilan Stars taklif qilinmaydi.

### Xato matnlari

| Holat | Matn |
|---|---|
| Yo'q kod | Bunday promokod yo'q. Harflarini tekshiring. |
| Muddati o'tgan | Promokod muddati tugagan. |
| Soni tugagan | Promokodni boshqalar ishlatib bo'lgan. |
| Ishlatgan | Bu promokodni oldin ishlatgansiz. |

Katta-kichik harf va bo'sh joy farq qilmaydi.

### Xavfsizlik va topilgan nosozliklar

- `/api/promos/validate` da cheklov yo'q, kodni tanlab topsa bo'ladi. `redeem` bilan umumiy cheklov: kirgan odamga soatiga 20, mehmonga IP bo'yicha.
- `createPromoCode` `INSERT OR REPLACE` ishlatadi: bir xil nomli kod qayta yaratilsa, eskisi va uning hisobi jim almashadi, oldin ishlatganlar yana ishlata oladi. Endi: "Bu kod bor" xatosi.
- 100% chegirma baribir 1 000 so'm qoldiradi (`price - 1000`). Admin formasida shu yozilsin va "Butunlay bepul bo'lsa, Bepul kun turini tanlang" deyilsin.
- Bir odam, bir kod, bir marta. Ikki so'rov bir vaqtda kelsa ham.
- To'lanmagan buyurtma promokodni sarflamaydi (hozir ham shunday, testi bo'lsin).

### Admin

Har promokod yonida `Havolani nusxalash` va `Post matni`: tayyor matn, muddat va havola bilan. Kimlar ishlatgani ro'yxati: ism, vaqt, buyurtma.

**Qabul:** `tests/m30-promo.test.ts`. Uchala yo'l, uchala tur. Bir vaqtda 10 so'rov bitta obuna beradi. Playwright: havola → tasdiq → tarif ochildi, 390 px da.

---

## F9.2 — Loyiha egasi haqida

### Hozir

Faqat `/contacts` sahifasi, matni kodga yozib qo'yilgan. Egasi haqida hech narsa yo'q. Sahifa "savollar ham botga" deydi, lekin bot oddiy savolni hech kimga uzatmaydi, faqat `/paysupport` ni.

### Talab

**Admin panelda `Loyiha haqida` bo'limi** (`app_settings`, kod o'zgarmaydi):

| Maydon | Majburiymi |
|---|---|
| Ism, qisqa tanishtiruv (500 belgi) | ha |
| Rasm | yo'q |
| Telegram username, kanal | yo'q |
| Instagram, pochta va boshqa havolalar (5 tagacha) | yo'q |
| `Ko'rsatish` o'chirgichi | standart o'chiq |

Bo'sh maydon hech qayerda ko'rinmaydi. Faqat `https://` va `t.me` havolalari.

**Qayerda chiqadi**
- Bot: `/muallif` buyrug'i va Yordam ekranida `Loyiha muallifi`. Rasm, matn, tugmalar: `Yozish`, `Kanal`.
- Sayt va Mini App: `/about`, Footer va Profildan havola. `/contacts` ham shu ma'lumotdan oladi.
- Telefon raqam va manzil so'ralmaydi.

**Savol yuborish.** Yordam ekranida `Savol yozish` → odam bitta xabar yozadi → adminga boradi: kim, qachon, matn. Admin o'sha xabarga **javob (reply)** qilsa, bot uni odamga yetkazadi. 10 daqiqada bitta savol. `/paysupport` ham shu yo'ldan foydalanadi, qoidasi o'zgarmaydi.

**Qabul:** `tests/m31-muallif.test.ts`. O'chirgich o'chiq bo'lsa, hech qayerda ko'rinmaydi. Javob aynan o'sha odamga boradi. Begona odam admin nomidan javob yubora olmaydi.

---

## F9.3 — Majburiy obuna

Hozir kodda yo'q.

### Admin panel: `Majburiy obuna`

- Kanal yoki guruh qo'shish: `@username` yoki xususiy kanal raqami va taklif havolasi. 3 tagacha.
- Saqlashdan oldin `Tekshirish`: bot u yerda **admin** ekanini ko'radi. Bo'lmasa saqlanmaydi va qanday qo'shish yoziladi. Sababi: Telegram `getChatMember` ni boshqa odamlar uchun faqat bot admin bo'lganda kafolatlaydi.
- Har kanalda: nomi, yoqilgan yoki o'chiq, tugash sanasi (ixtiyoriy), nechta odam shu orqali qo'shilgani.
- Umumiy o'chirgich, standart **o'chiq**. O'zgarishlar audit jurnaliga.
- **Qachon so'ralsin** (bitta tanlov):

| Tanlov | Ma'nosi |
|---|---|
| `Ikkinchi fayldan` (standart) | Birinchi fayl, imtihon va natija erkin. Keyingi fayl uchun obuna kerak |
| `Birinchi fayldan` | Fayl yuborilishi bilan |
| `Boshidan` | `/start` dan keyin |

### Odam nimani ko'radi

"Davom etish uchun kanalimizga a'zo bo'ling", har kanalga tugma va `A'zo bo'ldim`. Bosilganda tekshiriladi:

- a'zo bo'lsa, **to'xtagan joyidan davom etadi**: yuborgan fayli qayta so'ralmaydi;
- bo'lmasa, qaysi kanal qolgani aytiladi, yangi xabar yuborilmaydi, o'sha xabar o'zgaradi.

### Hech qachon to'silmaydi

Guruh xonasiga kirish, birovning havolasidagi testni yechish, boshlangan imtihon, o'z natijasi va testlari, to'lov, `/paysupport`, `/muallif`, promokod, adminlar. Pullik tarifdagi odamdan so'ralmaydi.

### Tekshiruv

- `getChatMember`. A'zo: `creator`, `administrator`, `member`, `restricted` va `is_member`. Natija xotirada: a'zo 6 soat, a'zo emas 30 soniya.
- **Telegram javob bermasa yoki bot adminlikdan olib tashlansa, odam o'tkaziladi**, adminga bitta xabar boradi. Kanaldagi nosozlik butun botni to'xtatmasin.
- Qaror serverda: bot, sayt va Mini App bitta funksiyadan so'raydi, klientga ishonilmaydi.
- Saytda Telegram bilan kirmagan mehmon to'silmaydi.
- `events`: `gate_view`, `gate_pass`, `gate_leave`. Admin panelda: nechta odam ko'rdi, nechta o'tdi, nechta ketdi.

**Qabul:** `tests/m32-obuna.test.ts` (Telegram chaqiruvlari tutib olinadi). O'chirgich o'chiq bo'lsa, `getChatMember` chaqirilmaydi. "Hech qachon to'silmaydi" ro'yxatining har bandi uchun test. Telegram xatosida odam o'tadi. Obunadan keyin yuborilgan fayl testga aylanadi.

---

## Egasi qiladi

- Botni har bir kanalga **admin** qilib qo'shadi (boshqa huquq shart emas).
- `Loyiha haqida` bo'limini to'ldiradi.
- `support@quizgen.uz` ga xat kelishini tekshiradi: sahifada shu manzil turibdi.

## Ish tartibi

1. Har qism alohida: `v6/f9-promo`, `v6/f9-muallif`, `v6/f9-obuna`. Har biridan keyin to'xtab hisobot.
2. Migratsiya 23 dan. Faqat jadval va ustun qo'shiladi.
3. Har qism tugagach lint, hamma test, build, `npm run size`, `npm run e2e`.
4. `main` ga faqat egasi "main ga qo'sh" degandan keyin.
