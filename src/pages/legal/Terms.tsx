import { Link } from 'react-router-dom';
import LegalPage from '../../components/LegalPage';

export default function Terms() {
  return (
    <LegalPage title="Ommaviy oferta" updated="2026-yil 25-dekabr">
      <p>QUIZGEN platformasidan foydalanish bo'yicha rasmiy shartnoma.</p>

      <h2>1. Umumiy qoidalar</h2>
      <p>1.1. Mazkur hujjat «QUIZGEN» elektron ta'lim xizmati (bundan buyon «Ijrochi») tomonidan O'zbekiston Respublikasi Fuqarolik Kodeksining 367 va 369-moddalariga muvofiq rasmiy ommaviy oferta hisoblanadi.</p>
      <p>1.2. Foydalanuvchi tomonidan xizmatdan ro'yxatdan o'tish, obunani tanlash yoki to'lovni amalga oshirish mazkur Oferta shartlarini to'liq va so'zsiz qabul qilish (aksept) deb hisoblanadi.</p>

      <h2>2. Xizmat tavsifi va imkoniyatlari</h2>
      <p>2.1. QUIZGEN — talabalar, repetitorlar va o'qituvchilar uchun mo'ljallangan test platformasi bo'lib, quyidagi xizmatlarni taqdim etadi:</p>
      <ul>
        <li>HEMIS test shablonlarini tahlil qilish (parsing) va raqamlashtirish;</li>
        <li>O'rganish va imtihon rejimlarida test yechish, xatolar tahlili;</li>
        <li>Kartochkalar orqali yod olish tizimi;</li>
        <li>Test muharriri orqali savollarni tahrirlash va HEMIS formatida eksport qilish;</li>
        <li>Sun'iy intellekt (Gemini AI) yordamida matn va mavzulardan test yaratish.</li>
      </ul>

      <h2>3. Obuna tariflari va to'lov tartibi</h2>
      <p>3.1. Xizmatlar bepul (Free) va pullik (Talaba Start, Sessiya Pro, Grand Master) tarif rejalari asosida ko'rsatiladi. Tariflar narxi va muddatlari <Link to="/pricing">Tariflar</Link> sahifasida ko'rsatilgan.</p>
      <p>3.2. To'lov Telegram Stars bilan yoki Tariflar sahifasida ko'rsatilgan karta raqamiga O'zbekiston so'mida o'tkazish orqali amalga oshiriladi. Kartaga o'tkazilganda obuna administrator chekni tasdiqlagandan keyin ochiladi. Qaysi usullar ochiqligi to'lov oynasida ko'rinadi.</p>
      <p>3.3. Foydalanuvchining bank kartasi raqami, PIN-kodi va SMS kodlari so'ralmaydi va saqlanmaydi. Kartaga o'tkazilganda foydalanuvchi yuklagan chek rasmi to'lovni tekshirish uchun saqlanadi, uni faqat administrator ko'radi.</p>

      <h2>4. To'lovni qaytarish</h2>
      <p>4.1. Agar platforma jiddiy texnik nosozlik tufayli o'z vazifasini bajara olmasa, foydalanuvchi to'lov qilingan kundan boshlab 7 (yetti) kalendar kuni ichida mablag'ni qaytarishni so'rashga haqlidir. Batafsil shartlar <Link to="/refund">To'lovni qaytarish</Link> sahifasida bayon etilgan.</p>

      <h2>5. Intellektual mulk va mas'uliyat</h2>
      <p>5.1. Foydalanuvchi platformaga yuklayotgan test va hujjatlarning qonuniyligi va mualliflik huquqlariga rioya etilishi uchun shaxsan o'zi javobgardir.</p>
      <p>5.2. QUIZGEN dasturiy kodi, dizayni va savdo belgisi himoyalangan intellektual mulk hisoblanadi.</p>
    </LegalPage>
  );
}
