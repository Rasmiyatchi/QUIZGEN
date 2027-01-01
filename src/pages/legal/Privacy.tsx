import LegalPage from '../../components/LegalPage';

export default function Privacy() {
  return (
    <LegalPage title="Maxfiylik siyosati" updated="2027-yil 2-yanvar">
      <h2>1. Qanday ma'lumotlarni yig'amiz?</h2>
      <p>QUIZGEN xizmatidan foydalanishda faqat xizmat ko'rsatish uchun eng zarur bo'lgan minimal ma'lumotlar saqlanadi:</p>
      <ul>
        <li>Telegram foydalanuvchi identifikatori (ID), ismi va foydalanuvchi nomi (@username);</li>
        <li>Siz yaratgan testlar, savollar va ularning natijalari;</li>
        <li>Sotib olingan obunalar va buyurtmalar tarixi, kartaga o'tkazganingizda yuklagan chek rasmingiz;</li>
        <li>O'zingiz kiritgan imtihon sanalari va kunlik eslatma vaqti;</li>
        <li>Xizmatni yaxshilash uchun ichki hisob: fayl yuklandi, test boshlandi yoki tugadi, tarif sahifasi ochildi kabi voqealar. Savol matni unga yozilmaydi, tashqi analitika xizmatlariga hech narsa yuborilmaydi.</li>
      </ul>

      <p>Guruh xonasiga kirsangiz, ismingiz va shu testdagi birinchi imtihon natijangiz guruhdagi xabarda va xona havolasini ochgan odamlarga ko'rinadi. Kunlik eslatma faqat o'zingiz yoqsangiz keladi, uni har xabardagi tugma bilan o'chirasiz.</p>

      <p>Xona egasi, ya'ni uni guruhda ochgan odam, qo'shimcha ravishda familiyangizni, imtihonga sarflagan vaqtingizni, tugatgan paytingizni va imtihonni boshlab tugatmaganingizni ko'radi, shularni Excel jadval qilib oladi. Qaysi savolga nima deb javob berganingiz unga ko'rsatilmaydi: savollar bo'yicha faqat umumiy son chiqadi. Boshqa qatnashchilar bularni ko'rmaydi.</p>

      <p>Birovning taklif havolasi bilan birinchi marta kirsangiz, kim taklif qilganini yozib qo'yamiz. U faqat nechta do'sti kirgani va nechtasi test yechganini ko'radi, ismingiz va natijangiz unga ko'rsatilmaydi. Soxta hisoblarni ajratish uchun administrator taklif qilganlar ro'yxatini va birinchi test natijasini ko'radi.</p>

      <p>Botda savol yoki to'lov bo'yicha murojaat yozsangiz, matni, ismingiz, @username va ID raqamingiz Telegram orqali administratorga boradi. Biz matnni saqlamaymiz, faqat kim va qachon yozganini yozib qo'yamiz: javob aynan sizga borishi uchun.</p>

      <p>Davom etish uchun Telegram kanalimizga a'zo bo'lishingizni so'rashimiz mumkin. Bunda Telegram'dan faqat shu kanalga a'zo ekaningizni bilamiz, qachon so'ralgani va a'zo bo'lganingizni yozib qo'yamiz. Boshqa kanallaringiz bizga ko'rinmaydi.</p>

      <p>Testga OTM va fan yozsangiz, ular test bilan birga kutubxonada ko'rinadi. Yozish shart emas.</p>

      <h2>2. Nimani yig'maymiz va saqlamaymiz?</h2>
      <p>Biz bank kartangiz raqamini, PIN-kod yoki SMS tasdiqlash kodini so'ramaymiz. To'lov ikki usulda bo'ladi. Telegram Stars to'lovini Telegram o'zi o'tkazadi, bizga faqat to'lov raqami va summasi keladi. Karta raqamimizga o'tkazsangiz, pulni o'z bank ilovangizda o'tkazasiz, bizga esa chek rasmini yuklaysiz. Chekni faqat administrator ko'radi.</p>

      <h2>3. Ma'lumotlar xavfsizligi</h2>
      <p>Barcha tarmoq so'rovlari TLS 1.3 shifrlash protokoli orqali amalga oshiriladi. Avtorizatsiya kriptografik xavfsiz JWT tokenlar va Telegram HMAC-SHA256 imzolari bilan himoyalangan.</p>
    </LegalPage>
  );
}
