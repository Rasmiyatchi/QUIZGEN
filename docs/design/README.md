# Dizayn: "Katak daftar"

Katak daftar, ko'k ruchka, sariq marker va imtihon chiptasi. Eski qorong'i shisha uslubi (blur, gradient, neon, emoji) butunlay ketadi.

## Bu papkada nima bor

- `png/` — har bir ekranning tayyor rasmi. **Ekranni yozishdan oldin uning PNG faylini oching.**
- `screens/*.dc.html` — o'sha ekranlarning ishlaydigan prototipi. Brauzerda to'g'ridan-to'g'ri ochiladi. O'lcham, matn va holatlar mantig'ini shu yerdan oling.
- `screens/support.js` — prototiplarni ko'rsatadigan yordamchi. Ilovaga kirmaydi.
- `tokens.css` — ranglar, shriftlar, chipta va katak fon. `src/index.css`ga asos bo'ladi.

## Qanday ko'chiriladi

1. PNG maqsadni, prototip esa aniq qiymatlarni ko'rsatadi. Ikkalasi farq qilsa, prototip to'g'ri.
2. Prototipdagi inline `style` va `DCLogic` ko'chirilmaydi. React komponent va Tailwind token klasslari yoziladi.
3. Prototipdagi ismlar, test nomlari, ball va sonlar namuna. Hammasi API'dan keladi. Narx va limitlar `GET /api/pricing/plans`dan olinadi, komponentga yozib qo'yilmaydi.
4. Hex rang yozilmaydi, faqat tokenlar (`bg-paper`, `text-ink-2`, `border-line`).
5. Rasm chizilmagan holatlar (yuklanmoqda, bo'sh, xato, offline) ham shu tilda qilinadi, matni quyida.

## Ekranlar

| PNG | Prototip | Yo'l va fayl | Eslatma |
|---|---|---|---|
| `08`, `09` landing | `WebLanding` | `/` (mehmon), `Landing.tsx` | Chiptadagi savol bosiladi. FAQ `<details>` |
| `10` kabinet | `WebHome` | `/` (kirgan), `Home.tsx` | Taqvim: `ExamCalendar.tsx`. Menyudagi "Guruhlar": `/rooms` va `/room/:roomId` |
| `11` tekshirish | `WebReview` | `/review/:quizId`, yangi `Review.tsx` | Bepul tarifda ham ochiq |
| `12` test | `WebQuiz` | `/quiz/:quizId`, `Quiz.tsx` | Klaviatura: A B C D, ← →, F |
| `12` natija | `WebQuiz` | `/result/:resultId`, `Result.tsx` | |
| `13` kutubxona | `WebLibrary` | `/library`, `Library.tsx` | Mehmonga ham ochiq |
| `14` tariflar | `WebPricing` | `/pricing`, `Pricing.tsx` | Mehmonga ham ochiq |
| `04` app bosh | `AppHome` | `/` Mini App ichida | Tepadagi "Yopish" qatori Telegram'niki, chizilmaydi |
| `05` app test | `AppQuiz` | `/quiz/:quizId` Mini App | Pastdagi ikki tugma Telegram MainButton va SecondaryButton |
| `06` app natija | `AppResult` | `/result/:resultId` Mini App | |
| `07` app kartochka | `AppNight` | `/flashcards/:quizId` | Qorong'i mavzu namunasi |
| `01`–`03` bot | `Main`, `BotFile`, `BotGroup` | `telegram-bot.ts` | Pastda alohida izoh |
| `00` tizim | `Tokens` | `src/index.css` | |

Chizilmagan sahifalar (Login, Profile, History, Editor, PublicQuiz, CreateQuiz, NotFound, legal, Paywall) shu komponentlardan yig'iladi. Admin panel faqat tokenlarga o'tadi, joylashuvi o'zgarmaydi.

## Komponentlar (`src/components/ui/`)

| Komponent | Qayerda | Qoida |
|---|---|---|
| `Button` | hamma joyda | `primary` (pen), `outline`, `dark`, `quiet`. Bitta ekranda bitta `primary`. Balandligi kamida 44px |
| `Ticket` | test, tekshirish, landing | Sariq yoki och sariq bosh qism, punktir chiziq, yon teshiklar. `ticket` + `ticket-shadow` |
| `TicketStub` | "Davom ettirish" | Chapda sariq qism va chipta raqami, o'ngda to'q blok |
| `AnswerOption` | test, tekshirish | Holatlar: oddiy, tanlangan, to'g'ri, xato. Holat faqat rang bilan emas, belgi bilan ham bildiriladi (✓, ×, ustidan chizilgan matn) |
| `QuestionMap` | test | Katak = savol. Belgilangan savolda sariq burchak, joriy savolda to'q halqa |
| `DayGrid` | tariflar, landing | Katak = kun |
| `Marked` | sarlavhalar | Bitta ekranda bir marta |
| `ScoreCircle` | natija | Sariq qo'lda chizilgan SVG halqa |
| `IndexCard` | kutubxona | Sarlavha ostida qizil chiziq, orqasida ikkinchi varaq |
| `EmptyState` | hamma joyda | Punktir ramka, bir gap, bitta tugma |

## Shrift

Onest: sarlavha 800, tugma va savol 700, matn 400–500. JetBrains Mono: faqat raqam, vaqt, chipta raqami va fayl matni. Asosiy matn 16px dan, eng kichik yozuv 14px. Katta sarlavhada `letter-spacing: -0.03em` va `text-wrap: balance`.

Shriftlar `@fontsource-variable` paketlaridan, o'z serverimizdan beriladi. Google Fonts ishlatilmaydi: production CSP uni to'sadi, TAS-IX tarmog'ida esa sekin ochiladi.

## Holatlar matni

| Holat | Matn | Tugma |
|---|---|---|
| Testlar yo'q | Hali test yo'q. O'qituvchi bergan faylni yuklang. | Fayl yuklash |
| Xato yo'q | Takrorlanadigan xato qolmadi. | Yangi test yechish |
| Kutubxonada topilmadi | Bunday test hali yo'q. Faylingiz bo'lsa, yuklang, guruhdoshlaringizga ham asqotadi. | Fayl yuklash |
| Fayl o'qilmadi | Bu fayldan savol topa olmadik. Savollar ++++ yoki 1., 2. bilan ajratilganini tekshiring. | Boshqa fayl tanlash |
| Fayl katta | Fayl {N} MB dan katta. Word'da rasmlarni siqing (Compress Pictures, «Сжать рисунки») yoki faylni ikkiga bo'lib yuboring. | Boshqa fayl tanlash |
| Navbat band | Hozir fayllar ko'p. Bir daqiqadan keyin qayta yuboring. | Qayta urinish |
| Internet yo'q | Internet uzildi. Javoblaringiz saqlangan, ulanishi bilan yuboramiz. | — |
| Mini App sessiyasi eskirgan | Ilova uzoq ochiq turibdi. Yopib, qayta oching. | Yopish |

Matn qoidasi: qisqa gap, "siz" murojaati, emoji va undov belgisi yo'q, "100%", "mutlaqo", "cheksiz" kabi va'dalar yo'q.

## Bot ekranlari haqida

Bot xabarlari Telegram ichida chiziladi, shuning uchun rasmlar tuzilishni ko'rsatadi, pikselni emas:

- katak fon, ko'k va sariq tugma ranglari, jadval ko'rinishidagi kartalar oddiy bot xabarida chiqmaydi;
- xabar HTML matn, tugmalar esa inline keyboard bo'ladi. Aniq matnlar `docs/TZ_V5.md`, F7 bo'limida;
- "Fayl biriktirish" tugmasining sariq bo'lishi va unga ishora qiluvchi pufak faqat rasmda.
