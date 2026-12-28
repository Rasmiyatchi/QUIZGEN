import { ChevronDown } from 'lucide-react';
import { useAppConfig } from '../lib/app-config';

const SAMPLES = [
  {
    title: '++++ va ==== belgilari bilan',
    note: "Savollar orasida ++++, variantlar orasida ==== turadi. To'g'ri variant oldiga # qo'yiladi.",
    text: "++++\nO'zbekiston Davlat bayrog'i qachon qabul qilingan?\n====\n1990-yil 31-avgust\n====\n#1991-yil 18-noyabr\n====\n1992-yil 8-dekabr",
  },
  {
    title: 'Raqam va harflar bilan',
    note: "Word'da odatdagidek yozilgan test. To'g'ri javob «Javob: B» yoki # bilan belgilanadi.",
    text: "1. Dasturlashda o'zgaruvchi nima?\nA) O'zgarmas kattalik\nB) Xotiraning nomlangan sohasi\nC) Funksiya nomi\nJavob: B",
  },
];

/** Fayl qanday yozilsa AI'siz o'qilishi. Yopiq turadi, kerak bo'lganda ochiladi. */
export default function FormatGuide() {
  const bot = useAppConfig()?.telegramBotUsername;
  return (
    <details className="group">
      <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-2 font-bold text-link [&::-webkit-details-marker]:hidden">
        <ChevronDown className="size-5 transition-transform group-open:rotate-180" aria-hidden="true" />Fayl qanday yozilgan bo'lishi kerak?
      </summary>
      <div className="mt-3 grid gap-5 sm:grid-cols-2">
        {SAMPLES.map((s) => (
          <div key={s.title} className="min-w-0">
            <h3 className="font-bold">{s.title}</h3>
            <p className="mt-1 text-ink-2">{s.note}</p>
            <pre className="mt-2.5 rounded-xl border border-line bg-desk p-4 font-mono text-sm leading-relaxed whitespace-pre-wrap">{s.text}</pre>
          </div>
        ))}
      </div>
      <p className="mt-4 text-ink-2">Word'dagi rasmlar ham olinadi. Savol rasmini savol matnidan keyin, variantlardan oldin qo'ying, variantnikini esa variantning o'zida.</p>
      {bot && <p className="mt-2 text-ink-2">Faylni Telegram'da <a href={`https://t.me/${bot}`} target="_blank" rel="noreferrer" className="font-bold text-link underline">@{bot}</a> botiga yuborsangiz ham bo'ladi.</p>}
    </details>
  );
}
