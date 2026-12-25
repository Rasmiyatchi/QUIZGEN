import LegalPage from '../../components/LegalPage';

export default function Privacy() {
  return (
    <LegalPage title="Maxfiylik siyosati" updated="2026-yil 25-dekabr">
      <h2>1. Qanday ma'lumotlarni yig'amiz?</h2>
      <p>QUIZGEN xizmatidan foydalanishda faqat xizmat ko'rsatish uchun eng zarur bo'lgan minimal ma'lumotlar saqlanadi:</p>
      <ul>
        <li>Telegram foydalanuvchi identifikatori (ID), ismi va foydalanuvchi nomi (@username);</li>
        <li>Siz yaratgan testlar, savollar va ularning natijalari;</li>
        <li>Sotib olingan obunalar va buyurtmalar tarixi;</li>
        <li>O'zingiz kiritgan imtihon sanalari va kunlik eslatma vaqti;</li>
        <li>Xizmatni yaxshilash uchun ichki hisob: fayl yuklandi, test boshlandi yoki tugadi, tarif sahifasi ochildi kabi voqealar. Savol matni unga yozilmaydi, tashqi analitika xizmatlariga hech narsa yuborilmaydi.</li>
      </ul>

      <p>Guruh xonasiga kirsangiz, ismingiz va shu testdagi birinchi imtihon natijangiz guruhdagi xabarda va xona havolasini ochgan odamlarga ko'rinadi. Kunlik eslatma faqat o'zingiz yoqsangiz keladi, uni har xabardagi tugma bilan o'chirasiz.</p>

      <h2>2. Nimani yig'maymiz va saqlamaymiz?</h2>
      <p>Biz hech qachon sizning bank karta raqamlaringiz, PIN-kod yoki SMS tasdiqlash kodlaringizni so'ramaymiz va saqlamaymiz. Barcha to'lovlar faqat Click va Payme litsenziyalangan to'lov shlyuzlari orqali amalga oshiriladi.</p>

      <h2>3. Ma'lumotlar xavfsizligi</h2>
      <p>Barcha tarmoq so'rovlari TLS 1.3 shifrlash protokoli orqali amalga oshiriladi. Avtorizatsiya kriptografik xavfsiz JWT tokenlar va Telegram HMAC-SHA256 imzolari bilan himoyalangan.</p>
    </LegalPage>
  );
}
