import { Users } from 'lucide-react';
import { useAppConfig } from '../lib/app-config';
import { isTma, openUrl } from '../tma/sdk';
import { Button } from './ui/Button';

/** "Guruh xonasi ochish": Telegram guruhni tanlatadi, bot unga qo'shilib, xona xabarini yuboradi. Yopiq testda ko'rsatilmaydi. */
export default function RoomInvite({ quiz }: { quiz: { id: string; visibility?: string; total_questions?: number } }) {
  const config = useAppConfig();
  if (!config?.hasTelegramBot || quiz.visibility === 'private' || quiz.total_questions === 0) return null;
  const url = `https://t.me/${config.telegramBotUsername}?startgroup=quiz_${quiz.id}`;
  const label = <><Users className="size-5" aria-hidden="true" />Guruh xonasi ochish</>;
  return isTma()
    ? <Button variant="outline" size="sm" onClick={() => openUrl(url)}>{label}</Button>
    : <Button variant="outline" size="sm" href={url} target="_blank" rel="noreferrer">{label}</Button>;
}
