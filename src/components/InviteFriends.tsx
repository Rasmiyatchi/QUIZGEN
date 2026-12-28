import { useEffect, useState } from 'react';
import { Check, Link2, Send } from 'lucide-react';
import { INVITE_TEXT } from '../../shared/start-param';
import { useApi } from '../lib/api';
import { cn } from '../lib/utils';
import { isTma, openUrl } from '../tma/sdk';
import { useToast } from './Toast';
import { Button } from './ui/Button';

/** GET /api/me/referral. Shartlar serverdan keladi: matnda son yozilmaydi */
interface Referral { link: string | null; friends: number; days: number; planName: string; max: number; counted: number; waiting: number; rewards: number }

/** "Do'st taklif qilish" (v6/F6). Bot ulanmagan bo'lsa ko'rinmaydi: do'st faqat Telegram orqali kiradi. */
export default function InviteFriends({ className }: { className?: string }) {
  const api = useApi();
  const toast = useToast();
  const [r, setR] = useState<Referral | null>(null);
  useEffect(() => {
    let on = true;
    api('GET', '/api/me/referral').then((d) => { if (on) setR(d); }).catch(() => {});
    return () => { on = false; };
  }, [api]);
  if (!r?.link) return null;

  const link = r.link;
  const over = r.rewards >= r.max;
  const step = r.counted % r.friends;
  const share = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(INVITE_TEXT)}`;
  const copy = async () => { try { await navigator.clipboard.writeText(link); toast.success('Havola nusxalandi.'); } catch { toast.info(link); } };
  const send = <><Send className="size-5" aria-hidden="true" />Telegramda yuborish</>;
  return (
    <section aria-labelledby="taklif" className={className}>
      <h2 id="taklif" className="text-2xl font-extrabold tracking-[-0.015em]">Do'st taklif qilish</h2>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-x-10 gap-y-5 border-t-[1.5px] border-ink pt-4">
        <div className="min-w-0 flex-[1_1_340px]">
          <p className="max-w-[62ch] text-ink-2">
            {over
              ? `Mukofotlarning hammasini oldingiz: ${r.rewards} marta ${r.days} kundan «${r.planName}». Havolangiz ishlayveradi, lekin yangi mukofot bermaydi.`
              : `${r.friends} ta do'stingiz shu havola bilan birinchi marta kirib, bittadan test yechsa, sizga ${r.days} kunlik «${r.planName}» beriladi. Mukofot ko'pi bilan ${r.max} marta beriladi. Oldin kirgan hisob va deyarli javobsiz topshirilgan test sanalmaydi.`}
          </p>
          <p className="mt-2 font-mono text-[15px] break-all text-ink-3 select-all">{link}</p>
          <div className="mt-3 flex flex-wrap gap-2.5">
            <Button variant="outline" size="sm" onClick={copy}><Link2 className="size-5" aria-hidden="true" />Nusxalash</Button>
            {isTma() ? <Button variant="outline" size="sm" onClick={() => openUrl(share)}>{send}</Button> : <Button variant="outline" size="sm" href={share} target="_blank" rel="noreferrer">{send}</Button>}
          </div>
        </div>
        <div className="flex-[0_1_300px]">
          {!over && (
            <>
              <p className="font-bold" id="taklif-soni">{r.friends} ta do'stdan {step} tasi test yechdi</p>
              <div aria-hidden="true" className="mt-2 flex gap-2">
                {Array.from({ length: r.friends }, (_, i) => (
                  <span key={i} className={cn('flex size-11 items-center justify-center rounded-lg border-2', i < step ? 'border-green-line bg-green-soft text-green' : 'border-line bg-paper')}>{i < step && <Check className="size-6" strokeWidth={3} />}</span>
                ))}
              </div>
            </>
          )}
          <p className="mt-3 text-[15px] text-ink-2">{r.waiting > 0 && `Kirgan, hali test yechmagan: ${r.waiting}. `}Olingan mukofot: {r.rewards}.</p>
        </div>
      </div>
    </section>
  );
}
