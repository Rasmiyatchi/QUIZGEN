/** v6/F9.2 — "Loyiha haqida": admin panelda to'ldiriladi, app_settings da turadi. Ko'rsatish o'chiq bo'lsa, hech qayerda chiqmaydi. */
import { z } from 'zod';
import { ABOUT_MAX, cleanLink, TG_CHANNEL, TG_USER, tgName, type About, type AboutForm } from '../../shared/about.ts';
import { knownImages, mediaPath } from './media.ts';
import { getSetting, setSetting } from './settings.ts';

const handle = (re: RegExp, message: string) => z.string().max(200).transform(tgName).refine((v) => !v || re.test(v), message);

export const aboutSchema = z.object({
  show: z.boolean(),
  name: z.string().trim().min(2, 'Ismni yozing.').max(ABOUT_MAX.name),
  bio: z.string().trim().min(1, 'Qisqa tanishtiruv yozing.').max(ABOUT_MAX.bio, `Tanishtiruv ${ABOUT_MAX.bio} belgidan oshmasin.`),
  photo: z.string().regex(/\.(?:png|jpg|webp)$/, "Rasm PNG, JPEG yoki WebP bo'lsin.").refine((f) => knownImages([f]).size === 1, 'Rasm topilmadi. Uni qayta yuklang.').nullable(),
  telegram: handle(TG_USER, "Telegram nomi @nom ko'rinishida bo'lsin."),
  channel: handle(TG_CHANNEL, "Kanal @nom yoki t.me havolasi ko'rinishida bo'lsin."),
  links: z.array(z.object({
    label: z.string().trim().min(1, 'Havola nomini yozing.').max(ABOUT_MAX.label),
    url: z.string().max(ABOUT_MAX.url).transform((v, ctx) => cleanLink(v) ?? (ctx.addIssue({ code: 'custom', message: 'Havola https:// yoki t.me/ bilan boshlansin. Pochta ham mumkin.' }), z.NEVER)),
  }).strict()).max(ABOUT_MAX.links),
}).strict();

const EMPTY: AboutForm = { show: false, name: '', bio: '', photo: null, telegram: '', channel: '', links: [] };

export function aboutForm(): AboutForm {
  const saved = getSetting('about');
  return saved ? { ...EMPTY, ...JSON.parse(saved) } : EMPTY;
}
export const saveAbout = (form: AboutForm, adminId: string) => setSetting('about', JSON.stringify(form), adminId);

/** Hammaga ko'rinadigani. null: o'chirgich o'chiq */
export function getAbout(): About | null {
  const { show, photo, ...rest } = aboutForm();
  // Zaxiradan tiklangan bazada rasmning fayli bo'lmasligi mumkin
  return show ? { ...rest, photo: (photo && mediaPath(photo) && knownImages([photo]).get(photo)) || null } : null;
}
