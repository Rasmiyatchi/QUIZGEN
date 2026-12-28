/** v6/F8.3 — Guruhdagi jonli quizning xabarlari va havolasi. O'yinning o'zi: live-game.ts. */
import type { QuizRecord } from '../lib/db.ts';
import { env } from '../lib/env.ts';
import type { Hardest, LiveEnd, LiveGame, LivePlace } from '../lib/live-games.ts';
import { escapeHtml } from '../lib/security.ts';
import { miniAppButton } from './buttons.ts';
import { back, cb, screen, type Screen, type View } from './cards.ts';
import { canAsk } from './poll.ts';

export const LIVE_COUNTS = [10, 20, 30];
/** Har savolga soniya. Vaqtsiz o'yin yo'q: guruh bitta odamni kutib qolmasin */
export const LIVE_SECONDS = [15, 30, 60];
const STANDARD_SECONDS = 30;
export const MIN_PLAYERS = 2;
/** Natijada ko'rinadigan o'rinlar va o'yin o'rtasidagi oraliq natija */
export const LIVE_TOP = 10;
export const BOARD_TOP = 3;

/** agreed — yopiq testning egasi savollar guruhga ko'rinishiga rozi bo'lgan */
export interface LiveSetup { count: number; seconds: number; agreed: boolean }
export function parseLiveSetup([count, seconds, agreed]: (string | undefined)[]): LiveSetup {
  return {
    count: LIVE_COUNTS.includes(Number(count)) ? Number(count) : LIVE_COUNTS[0],
    seconds: LIVE_SECONDS.includes(Number(seconds)) ? Number(seconds) : STANDARD_SECONDS,
    agreed: agreed === '1',
  };
}
const setupData = (kind: 's' | 're', quizId: string, s: LiveSetup) => `l:${kind}:${quizId}:${s.count}:${s.seconds}${s.agreed ? ':1' : ''}`;

/** Guruhga boradigan buyruq: /start@bot live_<test>__<savol>_<soniya>[_1]. Telegram 64 belgigacha oladi */
export const liveInviteUrl = (quizId: string, s: LiveSetup, botUsername = env.TELEGRAM_BOT_USERNAME) =>
  `https://t.me/${botUsername}?startgroup=live_${quizId}__${s.count}_${s.seconds}${s.agreed ? '_1' : ''}`;
export function parseLiveParam(param: string): ({ quizId: string } & LiveSetup) | null {
  const m = /^live_([\w-]+?)__(\d{1,3})_(\d{1,3})(?:_(1))?$/.exec(param);
  return m && { quizId: m[1], ...parseLiveSetup(m.slice(2)) };
}

export const LIVE_CLOSED = "Bu testni guruhda o'ynab bo'lmaydi: u yopiq, o'chirilgan yoki mos savoli yo'q.";
export const LIVE_BUSY = "Bu guruhda o'yin bor. U tugagach yangisini boshlang.";
export const LIVE_OVER = "Bu o'yin tugagan.";

/** Shaxsiy chatda: soni va vaqti tanlanadi, keyin Telegram guruhni so'raydi. Yopiq testda avval rozilik olinadi */
export function liveSetupScreen(quiz: QuizRecord, s: LiveSetup, v: View): Screen {
  const head = `<b>Guruhda o'ynash</b>\n${escapeHtml(quiz.title)}\n\n`;
  const leave = back(`b:q:${quiz.id}`);
  if (quiz.visibility === 'private' && !s.agreed) {
    return screen(`${head}Bu test yopiq, uni faqat siz ochasiz. O'yin boshlansa, savollar guruhga ko'rinadi.`, [[cb('Roziman', setupData('s', quiz.id, { ...s, agreed: true }))], [leave]]);
  }
  const size = quiz.questions!.filter(canAsk).length;
  const choice = (text: string, on: boolean, change: Partial<LiveSetup>) => cb(on ? `✓ ${text}` : text, setupData('s', quiz.id, { ...s, ...change }));
  const counts = LIVE_COUNTS.filter((n) => n <= size);
  const count = Math.min(s.count, size);
  return screen(
    `${head}Hamma bir vaqtda bir xil savolga javob beradi, oxirida o'rinlar chiqadi. ${count} savol, har biriga ${s.seconds} soniya.\n\nGuruhda kamida ${MIN_PLAYERS} kishi «Tayyorman» ni bosishi kerak.`,
    [
      counts.length > 1 ? counts.map((n) => choice(`${n} savol`, n === count, { count: n })) : [],
      LIVE_SECONDS.map((n) => choice(`${n} s`, n === s.seconds, { seconds: n })),
      [{ text: 'Guruhni tanlash', url: liveInviteUrl(quiz.id, s, v.botUsername) }],
      [leave],
    ],
  );
}

const TITLE = 'Guruh quizi';
const sizeOf = (g: LiveGame) => `${g.question_order.length} savol, har biriga ${g.seconds} soniya`;
const stopButton = (g: LiveGame) => cb("To'xtatish", `l:stop:${g.id}`);

/** Guruhdagi kutish xabari. O'yin boshlansa yoki bekor bo'lsa, shu xabarning o'zi yangilanadi */
export function lobbyScreen(g: LiveGame, ready: number): Screen {
  const head = `<b>${TITLE}</b>\n${escapeHtml(g.title)}\n${sizeOf(g)}\n\n`;
  if (g.status === 'cancelled') return screen(head + (g.ended === 'expired' ? "10 daqiqada boshlanmagani uchun o'yin bekor bo'ldi." : "O'yin bekor qilindi."));
  if (g.status === 'queued') return screen(`${head}Hozir o'yinlar ko'p, siz navbatdasiz. Navbat kelishi bilan o'zi boshlanadi.`, [[cb(`Tayyorman (${ready})`, `l:in:${g.id}`)], [cb('Bekor qilish', `l:x:${g.id}`)]]);
  if (g.status === 'running') return screen(`${head}O'yin boshlandi. Kechikkanlar ham qo'shilsa bo'ladi: savolga javob berish kifoya.\nTo'xtatish: /stop`, [[stopButton(g)]]);
  if (g.status !== 'waiting') return screen(`${head}O'yin tugadi, natijasi pastda.`);
  return screen(
    `${head}Qatnashish uchun «Tayyorman» ni bosing. Kamida ${MIN_PLAYERS} kishi yig'ilgach, ${g.starter_name ? escapeHtml(g.starter_name) : 'guruh admini'} «Boshlash» ni bosadi.\n\nJavobingizni guruhdagilar ko'rishi mumkin.`,
    [[cb(`Tayyorman (${ready})`, `l:in:${g.id}`)], [cb('Boshlash', `l:go:${g.id}`), cb('Bekor qilish', `l:x:${g.id}`)]],
  );
}

/** Teng ball bo'lsa vaqt hal qiladi, shuning uchun u ham ko'rinadi */
const placeLines = (places: LivePlace[]) => places.map((p, i) => `${i + 1}. ${escapeHtml(p.name)}: <b>${p.score} ta</b>${p.score ? `, ${Math.max(1, Math.round(p.ms / 1000))} soniya` : ''}`).join('\n');

export const boardScreen = (g: LiveGame, asked: number, places: LivePlace[]): Screen =>
  screen(`<b>${asked} savoldan keyin</b>\n${places.length ? placeLines(places.slice(0, BOARD_TOP)) : "Hali hech kim javob bermadi."}`, [[stopButton(g)]]);

const WHY: Partial<Record<LiveEnd, string>> = {
  stop: "To'xtatildi",
  empty: "Ketma-ket 3 savolga hech kim javob bermagani uchun to'xtadi",
  refused: "Telegram savolni qabul qilmadi. Guruhda so'rovnoma va rasm yuborishga ruxsat borligini tekshiring. O'yin to'xtadi",
  late: "Server uzoq o'chiq turgani uchun o'yin to'xtadi",
};

/** Yakuniy yagona xabar. open: testni guruhdagilar ham ocha oladi */
export function liveResultScreen(g: LiveGame, r: { asked: number; places: LivePlace[]; hardest: Hardest | null; open: boolean; gone: boolean }, v: Pick<View, 'appUrl' | 'botUsername'>): Screen {
  const why = g.ended && WHY[g.ended];
  const { hardest: h } = r;
  const rest = r.places.length - LIVE_TOP;
  const notes = [
    h && `Eng qiyin savol: ${h.number}-savol, ${h.people} kishidan ${h.right ? `${h.right} tasi topdi` : 'hech biri topmadi'}`,
    g.app_only > 0 && `${g.app_only} ta savol faqat ilovada`,
  ].filter(Boolean);
  const link = (path: string, text: string) => miniAppButton(path, 'group', { text, appUrl: v.appUrl, botUsername: v.botUsername });
  return screen(
    `<b>${TITLE} tugadi</b>\n${escapeHtml(g.title)}\n${why ? `${why}: ${r.asked}/${g.question_order.length}` : `${r.asked} savol`}${r.places.length ? `, ${r.places.length} kishi o'ynadi` : ''}\n\n` +
      (r.places.length ? placeLines(r.places.slice(0, LIVE_TOP)) + (rest > 0 ? `\nYana ${rest} kishi` : '') : "Javob berilmagani uchun natija yo'q.") +
      (notes.length ? `\n\n${notes.join('\n')}` : ''),
    r.gone ? [] : [
      [cb("Yana o'ynash", setupData('re', g.quiz_id, { count: LIVE_COUNTS.find((n) => n >= g.question_order.length) ?? LIVE_COUNTS.at(-1)!, seconds: g.seconds, agreed: false }))],
      [r.open && r.places.length > 0 && link(`/quiz/${g.quiz_id}?mode=retry_wrong&from=live`, 'Xatolarimni yechish')],
      [r.open && link(`/quiz/${g.quiz_id}?from=live`, 'Testni ochish')],
    ],
  );
}
