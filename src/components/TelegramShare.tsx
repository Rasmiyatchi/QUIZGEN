import { Send } from 'lucide-react';
import { useApi } from '../lib/api';
import { isTma } from '../tma/sdk';
import { shareInTelegram } from '../tma/share';
import { Button } from './ui/Button';

/** "Telegramda yuborish": Mini App'da chat tanlash oynasi ochiladi, saytda t.me sahifasi */
export default function TelegramShare({ quiz, url }: { quiz: { id: string; title: string }; url: string }) {
  const api = useApi();
  const label = <><Send className="size-5" aria-hidden="true" />Telegramda yuborish</>;
  if (isTma()) return <Button variant="outline" size="sm" onClick={() => shareInTelegram(api, { kind: 'quiz', id: quiz.id }, { url, text: quiz.title })}>{label}</Button>;
  return <Button variant="outline" size="sm" href={`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(quiz.title)}`} target="_blank" rel="noreferrer">{label}</Button>;
}
