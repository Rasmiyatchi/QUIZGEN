import { Link2, Send } from 'lucide-react';
import { useToast } from './Toast';
import AddToLibrary from './AddToLibrary';
import { Button } from './ui/Button';

interface ShareQuizProps {
  quiz: { id: string; slug?: string; title: string; visibility?: string };
  onChange: (visibility: 'public') => void;
}

/** Egasi uchun: test havolasi, Telegram'da ulashish, kutubxonaga qo'yish. */
export default function ShareQuiz({ quiz, onChange }: ShareQuizProps) {
  const toast = useToast();
  const url = `${window.location.origin}/q/${quiz.slug || quiz.id}`;
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); toast.success('Havola nusxalandi'); } catch { toast.info(url); }
  };
  return (
    <section aria-label="Testni ulashish" className="flex flex-wrap items-start justify-between gap-x-10 gap-y-5 rounded-card border border-line bg-paper p-6">
      <div className="min-w-0 flex-[1_1_320px]">
        <h2 className="text-[19px] font-extrabold">Guruhdoshlaringizga yuboring</h2>
        {quiz.visibility === 'private'
          ? <p className="mt-1 text-ink-2">Bu test yopiq: uni faqat siz ko'rasiz.</p>
          : <>
              <p className="mt-1 text-ink-2">Havolani ochgan odam shu testni yechadi, natijasi test reytingiga tushadi.</p>
              <p className="mt-2 font-mono text-[15px] break-all text-ink-3">{url}</p>
              <div className="mt-3 flex flex-wrap gap-2.5">
                <Button variant="outline" size="sm" onClick={copy}><Link2 className="size-5" aria-hidden="true" /> Nusxalash</Button>
                <Button variant="outline" size="sm" href={`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(quiz.title)}`} target="_blank" rel="noreferrer"><Send className="size-5" aria-hidden="true" /> Telegramda yuborish</Button>
              </div>
            </>}
      </div>
      <div className="flex-[1_1_260px]"><AddToLibrary quizId={quiz.id} visibility={quiz.visibility || 'private'} onChange={onChange} /></div>
    </section>
  );
}
