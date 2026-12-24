import React from 'react';
import { Link } from 'react-router-dom';
import { Home, BookOpen } from 'lucide-react';
import { Marked } from '../components/ui/Marked';

export default function NotFound() {
  return (
    <div className="min-h-[75vh] flex items-center justify-center p-4">
      <div className="max-w-md w-full p-8 rounded-card bg-paper border border-line text-center space-y-4">
        <div className="mb-2 font-mono text-7xl font-bold text-ink"><Marked>404</Marked></div>

        <h2 className="text-xl font-extrabold text-ink tracking-tight">
          Sahifa topilmadi
        </h2>

        <p className="text-sm sm:text-base text-ink-3 leading-relaxed">
          Siz qidirayotgan sahifa ko'chirilgan, o'chirilgan yoki manzili noto'g'ri kiritilgan bo'lishi mumkin.
        </p>

        <div className="flex flex-col sm:flex-row items-center gap-3 pt-3">
          <Link
            to="/"
            className="w-full sm:flex-1 py-2.5 px-4 rounded-btn bg-pen hover:opacity-90 text-on-pen font-bold text-sm flex items-center justify-center gap-2 transition-colors min-h-11"
          >
            <Home className="w-4 h-4" />
            <span>Bosh sahifaga qaytish</span>
          </Link>

          <Link
            to="/library"
            className="w-full sm:w-auto py-2.5 px-4 rounded-btn bg-paper hover:bg-pen-soft border border-line text-ink-2 font-bold text-sm flex items-center justify-center gap-2 transition-colors min-h-11"
          >
            <BookOpen className="w-4 h-4" />
            <span>Kutubxona</span>
          </Link>
        </div>
      </div>
    </div>
  );
}

