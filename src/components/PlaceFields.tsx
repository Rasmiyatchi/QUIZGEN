import { useEffect, useMemo, useRef, useState } from 'react';
import { useApi } from '../lib/api';
import { plain, Suggest, type Option } from './ui/Suggest';

/** Serverdan keladigan belgi: qaysi OTM va fan. path: shu bo'lim sahifasi, ochilgan bo'lsa */
export interface QuizPlace { otm: { slug: string; name: string; short: string | null } | null; fan: string | null; path?: string }
/** Maydonlardagi holat. otm: ro'yxatdan tanlangani, otmText: yozilgani */
export interface PlaceDraft { otm: string | null; otmText: string; fan: string }
export const NO_PLACE: PlaceDraft = { otm: null, otmText: '', fan: '' };

const shortName = (o: { name: string; short: string | null }) => o.short || o.name;
export const placeDraft = (p?: QuizPlace | null): PlaceDraft => (p ? { otm: p.otm?.slug ?? null, otmText: p.otm ? shortName(p.otm) : '', fan: p.fan ?? '' } : NO_PLACE);
/** So'rovga qo'shiladigan ikki maydon */
export const placeBody = (d: PlaceDraft) => ({ otm: d.otm, fan: d.fan.trim() || null });
/** "SamDU, Falsafa" */
export const placeText = (p?: QuizPlace | null) => [p?.otm && shortName(p.otm), p?.fan].filter(Boolean).join(', ');

interface Places { universities: { slug: string; name: string; short: string | null; aliases: string | null }[]; subjects: string[]; last: string | null }

interface PlaceFieldsProps {
  value: PlaceDraft;
  onChange: (next: PlaceDraft) => void;
  /** Yangi test: oxirgi marta tanlangan OTM yozib qo'yiladi, talaba har safar bir joyda o'qiydi */
  remember?: boolean;
}

/** OTM va fan nomi. Ikkalasi ham ixtiyoriy: bo'sh qolsa, test kutubxonaning umumiy ro'yxatida turadi. */
export default function PlaceFields({ value, onChange, remember }: PlaceFieldsProps) {
  const api = useApi();
  const [places, setPlaces] = useState<Places | null>(null);
  const latest = useRef(value);
  latest.current = value;
  const touched = useRef(false);

  useEffect(() => {
    let on = true;
    // Ro'yxat kelmasa ham fan yoziladi va test saqlanadi
    api('GET', '/api/library/places').then((d: Places) => {
      if (!on) return;
      setPlaces(d);
      const last = remember && !touched.current && !latest.current.otmText && d.universities.find((u) => u.slug === d.last);
      if (last) onChange({ ...latest.current, otm: last.slug, otmText: shortName(last) });
    }).catch(() => {});
    return () => { on = false; };
  }, [api]);

  const universities = useMemo<Option[]>(() => (places?.universities ?? []).map((u) => ({ id: u.slug, text: shortName(u), note: u.short ? u.name : undefined, words: plain([u.name, u.short, u.aliases].filter(Boolean).join(' ')) })), [places]);
  const subjects = useMemo<Option[]>(() => (places?.subjects ?? []).map((s) => ({ id: s, text: s, words: plain(s) })), [places]);
  const change = (next: Partial<PlaceDraft>) => { touched.current = true; onChange({ ...latest.current, ...next }); };
  /** Nomini to'liq yozgan odam ro'yxatdan bosmasa ham tanlangan hisoblanadi */
  const byName = (text: string) => universities.find((u) => plain(u.text) === plain(text) || plain(u.note ?? '') === plain(text))?.id ?? null;

  return (
    <>
      <Suggest
        label={<>OTM <span className="font-normal text-ink-2">(ixtiyoriy)</span></>} placeholder="Masalan: TATU" maxLength={200} value={value.otmText} options={universities}
        onChange={(text) => change({ otmText: text, otm: text.trim() ? byName(text) : null })} onPick={(o) => change({ otm: o.id, otmText: o.text })}
        hint={places && value.otmText.trim() && !value.otm ? "Ro'yxatdan tanlang. Unda bo'lmasa, test OTMsiz saqlanadi." : undefined}
      />
      <Suggest
        label={<>Fan nomi <span className="font-normal text-ink-2">(ixtiyoriy)</span></>} placeholder="Masalan: Falsafa" maxLength={60} value={value.fan} options={subjects}
        onChange={(fan) => change({ fan })} onPick={(o) => change({ fan: o.text })}
      />
    </>
  );
}
