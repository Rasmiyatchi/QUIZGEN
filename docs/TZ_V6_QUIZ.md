# QUIZGEN v6/F8 — Telegram quizi

2026-yil 28-dekabr. `TZ_V6.md` ning davomi, o'sha hujjatdagi 2- va 6-bo'lim qoidalari shu yerda ham kuchda. Kod havolalari `dbe14a8` holatiga tegishli.

## 1. Maqsad

Talaba HEMIS faylni botga tashlaydi va testni Telegram'ning o'z quizi bo'lib oladi: ilova ochmasdan, shaxsiy chatda yoki butun guruh bilan birga.

**Hozir bor** (`src/bot/chat-solve.ts`, `src/bot/poll.ts`): shaxsiy chatda tasodifiy 10 ta savol, `sendPoll`, natija va xatolar bazada.

**Yetishmaydi:** 10 tadan ko'p savol, vaqt, to'xtatish va davom ettirish, guruhda birga yechish, uzun va rasmli savollar.

AI ishlatilmaydi. Yangi paket kerak emas.

## 2. F8.1 — Hamma savol quizga sig'sin

`fitsPoll` sig'magan savolni tashlab yuboradi. Haqiqiy bazada (Tarixshunoslik, 1197 savol) 1092 tasi sig'adi, **105 tasi botda hech qachon chiqmaydi**: 75 tasida savol 300 belgidan, 30 tasida variant 100 belgidan uzun.

| Savol | Qanday beriladi |
|---|---|
| Sig'adi | Hozirgidek |
| Savol yoki variant uzun | Avval to'liq matn va `A) … B) …` oddiy xabar, ostidan variantlari `A`, `B`, `C`, `D` bo'lgan quiz |
| Rasmli | Rasm quizning `media` maydonida. Variantda ham rasm bo'lsa: rasmlar xabarda, quizda harflar |
| Shunda ham sig'masa (4096 belgi) | Boshqa savol olinadi, oxirida "2 ta savol faqat ilovada" deb aytiladi |

- Matn hech qachon jimgina kesilmaydi.
- `sendPoll` parametrlarini (`media`, `description`, `correct_option_ids`) joriy Bot API hujjatidan tekshiring. `description` ko'rinishi haqiqiy telefonda qulay bo'lsa, alohida xabar o'rniga shu ishlatiladi.

## 3. F8.2 — Shaxsiy chatda to'liq quiz

Fayl o'qilgach va test kartasida `Telegram quizi` tugmasi (hozirgi `Botda 10 ta savol` o'rniga). Bitta xabarda sozlash:

- Nechta savol: `10`, `25`, `50`, `Hammasi`
- Har savolga vaqt: `Vaqtsiz`, `15 s`, `30 s`, `60 s`
- Qaysilari: `Aralash`, `Yangilari`, `Xatolarim` (tarif qoidasi `exam-setup.ts` dagidek)

Quiz paytida:

- `/stop`: natija chiqadi, yechilganlari saqlanadi.
- Vaqtli quizda ketma-ket 2 savolga javob bo'lmasa, o'zi to'xtaydi: "To'xtatib turdim. 18/50." va `Davom etish`.
- Javob berilmagan savol xato emas, `Xatolarim` ga tushmaydi.
- Oxirida bitta xulosa: natija, `Xatolarni yechish`, `Yana boshlash`, `Guruhda o'ynash`.
- Server qayta yonsa, quiz bazadagi joyidan davom etadi.
- Urinish hozirgidek `scope = 'bot'`, `mode = 'study'`: javob darrov ko'ringani uchun imtihon reytingiga kirmaydi. Katak daftar va XP qoidasi o'zgarmaydi.

## 4. F8.3 — Guruhda jonli quiz (asosiy qism)

Hamma bir vaqtda bir xil savolga javob beradi. Mavjud guruh xonasi (har kim o'zi ilovada yechadi) o'z holicha qoladi.

**Boshlash.** `Guruhda o'ynash` → guruh tanlanadi → guruhda kutish xabari: test nomi, savol soni, vaqt, `Tayyorman (3)`. Boshlagan odam `Boshlash` ni bosadi, eng kami 2 kishi. 10 daqiqada boshlanmasa, bekor bo'ladi.

**O'yin.**
- Savol soni 10, 20 yoki 30. Vaqt 15, 30 yoki 60 soniya, standart 30. Vaqtsiz bo'lmaydi.
- Savol `open_period` bilan yuboriladi, vaqt tugagach keyingisi. `Tayyorman` bosganlarning hammasi javob bersa, kutilmaydi.
- Savol va variantlar tartibi hammaga bir xil, bir marta aralashtiriladi.
- Har 10 savolda oraliq birinchi uch o'rin, **bitta** xabarda.
- Ketma-ket 3 savolga hech kim javob bermasa, to'xtaydi.
- To'xtatish: boshlagan odam yoki guruh admini.
- Keyin qo'shilganlar ham o'ynaydi.

**Yakun.** Bitta xabar: birinchi 10 o'rin (to'g'ri javob soni, teng bo'lsa javob vaqti), eng qiyin savol, `Yana o'ynash`, `Xatolarimni yechish`, `Testni ochish`. Oxirgi ikkitasi Mini App'ni ochadi: yangi odam shu yerdan keladi.

**Kim nima ko'radi.**
- Kutish xabarida yoziladi: "Javobingizni guruhdagilar ko'rishi mumkin." Bot javobni faqat nomi ochiq quizda oladi.
- Botda hisobi bor odamning javoblari o'z tarixiga va `Xatolarim` ga tushadi. Hisobi yo'q odamniki faqat shu o'yin uchun, 30 kundan keyin o'chadi. Hisob uning xabarisiz ochilmaydi.
- Yopiq test: boshlagan odam uni ocha olsagina. Boshlashdan oldin "Savollar guruhga ko'rinadi" deb tasdiqlatiladi.

**Chegaralar.**
- Telegram bitta guruhga daqiqada 20 tadan ko'p xabarga ruxsat bermaydi. Uzun va rasmli savol 2 xabar bo'lgani uchun hisobga olinadi. 429 kelsa, `retry_after` kutiladi, savol yo'qolmaydi.
- Bitta guruhda bitta o'yin. Serverda bir vaqtda 20 ta o'yin, ko'pi navbatda.
- Bot guruhda faqat o'z o'yiniga oid xabar yozadi. Admin huquqi so'ralmaydi.

## 5. Baza va kod

- Migratsiya 22: `live_games(id, chat_id, quiz_id, started_by, status, question_order, current_index, seconds, next_at, message_id, created_at)`, `live_answers(game_id, user_id, name, question_index, option_index, correct, ms)` (uchligi yagona), `bot_polls` ga `game_id`.
- `poll_answer` avval `game_id` ga qaraydi, bo'lmasa hozirgi yo'l.
- Navbatdagi savol vaqti bazada (`next_at`). Jarayon ichida bitta taymer sikli, har o'yin uchun alohida `setInterval` yo'q.
- Server yangilanishi o'yinni buzmaydi. Bu tez-tez bo'ladi: `main` ga har push serverni qayta yoqadi.
- `events`: `tg_quiz_start`, `tg_quiz_finish`, `live_start`, `live_finish` (odam soni bilan), `live_to_app`.

## 6. Bepul va pullik

Hammasi bepul. Guruh quizi odam olib keladi, shuning uchun unga devor qo'yilmaydi. `Xatolarim` tanlovi hozirgi tarif qoidasida. Egasi boshqacha desa, limit bazadagi tarifdan olinadi.

## 7. Qabul

`tests/m28-tg-quiz.test.ts` (Telegram chaqiruvlari tutib olinadi, soat soxta):

- 1197 savolli bazada hech bir savol jimgina kesilmaydi. Uzun va rasmli savol to'g'ri baholanadi.
- 50 savollik quiz o'rtasida server qayta yonadi va o'sha savoldan davom etadi.
- Ikki savolga javobsiz to'xtaydi, `Davom etish` ishlaydi.
- Guruhda 5 kishi: o'rinlar to'g'ri, bitta odamning ikkinchi javobi hisoblanmaydi, kech kelgan javob olinmaydi.
- Hisobi yo'q odam uchun `users` da yozuv paydo bo'lmaydi.
- 429 dan keyin o'yin davom etadi. Daqiqada 20 xabardan oshmaydi.
- Reyting, xona va imtihon natijalari o'zgarmaydi.

**Egasi haqiqiy guruhda sinaydi:** 3 kishi, 10 savol, 30 soniya. Bittasi botda hech qachon bo'lmagan odam bo'lsin.

## 8. Ish tartibi

1. `v6/f8-quiz` branch'i. Avval F8.1 va F8.2, to'xtab hisobot. Tasdiqdan keyin F8.3.
2. `main` ga faqat egasi "main ga qo'sh" degandan keyin.
