import { Link } from 'react-router-dom';
import { useAppConfig } from '../lib/app-config';

const LINKS = [['/oferta', 'Oferta'], ['/privacy', 'Maxfiylik'], ['/refund', 'Pulni qaytarish'], ['/contacts', 'Aloqa']];

/** Ochiq sahifalar (landing, tariflar, hujjatlar) osti: huquqiy havolalar */
export default function Footer() {
  const links = useAppConfig()?.hasAbout ? [...LINKS, ['/about', 'Loyiha haqida']] : LINKS;
  return (
    <footer className="bg-block text-on-block-2">
      <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-x-8 gap-y-3 px-[clamp(16px,3vw,40px)] py-8 text-[15px]">
        <span>© {new Date().getFullYear()} QUIZGEN</span>
        <nav aria-label="Huquqiy" className="flex flex-wrap gap-x-6.5">
          {links.map(([to, label]) => (
            <Link key={to} to={to} className="flex min-h-11 min-w-11 items-center text-on-block hover:underline">{label}</Link>
          ))}
        </nav>
      </div>
      <div className="pb-safe" />
    </footer>
  );
}
