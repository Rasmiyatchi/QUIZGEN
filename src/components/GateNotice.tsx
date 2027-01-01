import { useState } from 'react';
import { Send } from 'lucide-react';
import { gateTitle, keptFiles, type GateAction, type GateChat } from '../../shared/gate';
import { useApi } from '../lib/api';
import { Button } from './ui/Button';

interface GateNoticeProps {
  action: Exclude<GateAction, 'start'>;
  channels: GateChat[];
  /** Obunani kutib turgan fayl nomi */
  file?: string;
  /** A'zo bo'lgani tasdiqlandi: to'xtagan ish shu yerdan davom etadi */
  onJoined: () => void;
}

/** Majburiy obuna (v6/F9.3). A'zolikni server tekshiradi, bu yerda faqat so'raladi. */
export default function GateNotice({ action, channels, file, onJoined }: GateNoticeProps) {
  const api = useApi();
  const [left, setLeft] = useState(channels);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const check = async () => {
    setBusy(true);
    setNote('');
    try {
      const d = await api('POST', '/api/gate/check', { action });
      if (d.joined) return onJoined();
      setLeft(d.channels);
      setNote(d.message);
    } catch (e: any) { setNote(e.message); } finally { setBusy(false); }
  };
  return (
    <div>
      <p className="text-lg leading-snug font-bold text-balance text-ink">{gateTitle(left)}</p>
      {file && <p className="mt-1 break-words text-ink-2">{file}. {keptFiles(1)}</p>}
      <ul className="mt-3.5 flex flex-wrap gap-2.5">
        {left.map((c) => (
          <li key={c.url} className="min-w-0 max-sm:w-full">
            <Button variant="outline" size="sm" className="max-sm:w-full" href={c.url} target="_blank" rel="noreferrer"><Send className="size-5 shrink-0" aria-hidden="true" /><span className="min-w-0 break-words">{c.title}</span></Button>
          </li>
        ))}
      </ul>
      <div className="mt-3.5 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button size="sm" loading={busy} onClick={check} className="max-sm:w-full">A'zo bo'ldim</Button>
        {note && <p role="status" className="font-semibold text-red">{note}</p>}
      </div>
    </div>
  );
}
