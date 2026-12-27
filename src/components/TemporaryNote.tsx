import { cn } from '../lib/utils';
import { Button } from './ui/Button';
import { temporaryText } from '../../shared/temporary';

/** Saqlash joyi to'lganda tuzilgan test: qachon o'chishi va uni saqlab qolish yo'li (v6/F1.4) */
export default function TemporaryNote({ expiresAt, className }: { expiresAt: number; className?: string }) {
  return (
    <section aria-label="Test vaqtincha saqlangan" className={cn('rounded-card border border-marker bg-marker-soft p-5 print:hidden', className)}>
      <p>{temporaryText(expiresAt)}</p>
      <div className="mt-3.5 flex flex-wrap gap-2.5">
        <Button variant="outline" size="sm" to="/library?tab=mine">Eskisini o'chirish</Button>
        <Button variant="outline" size="sm" to="/pricing">Tarifni ko'rish</Button>
      </div>
    </section>
  );
}
