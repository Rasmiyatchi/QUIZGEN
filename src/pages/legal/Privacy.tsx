import LegalPage from '../../components/LegalPage';

export default function Privacy() {
  return (
    <LegalPage title="Maxfiylik siyosati" updated="2026-yil 16-noyabr">
      <h2>1. Qanday ma'lumotlarni yig'amiz?</h2>
      <p>QUIZGEN xizmatidan foydalanishda faqat xizmat ko'rsatish uchun eng zarur bo'lgan minimal ma'lumotlar saqlanadi:</p>
      <ul>
        <li>Telegram foydalanuvchi identifikatori (ID), ismi va foydalanuvchi nomi (@username);</li>
        <li>Siz yaratgan testlar, savollar va ularning natijalari;</li>
        <li>Sotib olingan obunalar va buyurtmalar tarixi.</li>
      </ul>

      <h2>2. Nimani yig'maymiz va saqlamaymiz?</h2>
      <p>Biz hech qachon sizning bank karta raqamlaringiz, PIN-kod yoki SMS tasdiqlash kodlaringizni so'ramaymiz va saqlamaymiz. Barcha to'lovlar faqat Click va Payme litsenziyalangan to'lov shlyuzlari orqali amalga oshiriladi.</p>

      <h2>3. Ma'lumotlar xavfsizligi</h2>
      <p>Barcha tarmoq so'rovlari TLS 1.3 shifrlash protokoli orqali amalga oshiriladi. Avtorizatsiya kriptografik xavfsiz JWT tokenlar va Telegram HMAC-SHA256 imzolari bilan himoyalangan.</p>
    </LegalPage>
  );
}
