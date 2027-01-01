/**
 * v5/F7: bot xabarlarining matni va tugmalari (docs/TZ_V5.md, F7; docs/design/README.md, "Bot").
 *
 * Har biri tayyor ekran qaytaradi: u yangi xabar bo'lib ketadimi yoki eskisining o'rniga yoziladimi, chaqiruvchi hal qiladi.
 * Emoji yo'q. Narx tarif jadvalidan, limit entitlements.ts dan olinadi, matnga son yozilmaydi.
 */
import { canEditQuiz } from '../lib/access.ts';
import { getAbout } from '../lib/about.ts';
import { countUserQuizzes, getReviewCounts, type OrderRecord, type QuizRecord } from '../lib/db.ts';
import { env } from '../lib/env.ts';
import { getEffectiveEntitlements } from '../lib/entitlements.ts';
import { formatSom, PLAN_ENTITLEMENTS, PLAN_NAMES, PRICING_PLANS, type PlanEntitlements } from '../lib/plan-defaults.ts';
import { escapeHtml } from '../lib/security.ts';
import type { QuizPart, Visibility } from '../services/quiz-creation.service.ts';
import { refCode, referralOf } from '../lib/referrals.ts';
import type { Place, RoomRecord } from '../lib/rooms.ts';
import { isEmail, tgUrl, type About } from '../../shared/about.ts';
import { mediaLines } from '../../shared/draft.ts';
import { ASK_FROM, COUNT_CHOICES, examSize, minutesFor, type PickOrder } from '../../shared/exam.ts';
import { percentText } from '../../shared/percent.ts';
import { gateLeft, gateTitle, keptFiles, type GateAction, type GateChat } from '../../shared/gate.ts';
import { DAYS_LATER, daysQuestion, onlyFor, type PromoDays, type PromoDiscount } from '../../shared/promo.ts';
import { momentText } from '../../shared/tashkent.ts';
import { drillPath, planLine, TASK_TEXT, type Plan } from '../../shared/progress.ts';
import { temporaryText } from '../../shared/temporary.ts';
import { INVITE_TEXT } from '../../shared/start-param.ts';
import { groupButton, keyboardRows, miniAppButton, miniAppLink, roomInviteUrl, type ChatType } from './buttons.ts';
import { BOT_QUESTIONS, canAsk, QUIZ_COUNTS, QUIZ_SECONDS } from './poll.ts';
import { SAMPLE_ID } from './sample.ts';

export interface Screen {
  text: string;
  reply_markup?: { inline_keyboard: any[][] };
}
/** Ekran kimga va qayerda ko'rsatilyapti */
export interface View {
  uid: string;
  appUrl: string;
  chatType?: ChatType;
  botUsername?: string;
}

export const screen = (text: string, rows: any[][] = []): Screen => {
  const inline_keyboard = keyboardRows<any>(rows);
  return { text, ...(inline_keyboard.length ? { reply_markup: { inline_keyboard } } : {}) };
};
export const cb = (text: string, data: string) => ({ text, callback_data: data });
const app = (v: View, path: string, text: string) => miniAppButton(path, v.chatType, { text, appUrl: v.appUrl, botUsername: v.botUsername });
export const back = (data = 's:start') => cb('Orqaga', data);

export const FORMATS = '.docx, .pdf, .txt';
export const VISIBILITY_TEXT: Record<Visibility, string> = {
  private: 'Faqat siz ochasiz',
  unlisted: 'Havolasi bor odam ochadi',
  public: 'Kutubxonada, hamma topa oladi',
};
export const UNREADABLE = 'Bu fayldan savol topa olmadik. Savollar ++++ yoki 1., 2. bilan ajratilganini tekshiring.';
export const NOT_FOUND = 'Test topilmadi yoki yopiq.';
export const NO_TESTS = "Hali test yo'q. O'qituvchi bergan faylni yuklang.";

/** "412 savol, 330 daqiqa" */
export const sizeLine = (questions: number, minutes?: number) => `${questions} savol${minutes ? `, ${minutes} daqiqa` : ''}`;

// ---------- Boshlash va yordam ----------

export function startScreen(v: View, firstName: string): Screen {
  const mine = countUserQuizzes(v.uid);
  return screen(
    `<b>Salom, ${escapeHtml(firstName || 'talaba')}!</b>\n\nO'qituvchingiz bergan test faylini shu yerga yuboring, imtihonga aylantirib beraman.\n\nHEMIS formati bepul: ${FORMATS}`,
    [
      [app(v, '/', 'Ilovani ochish')],
      [cb('Namuna test', 's:sample'), cb('Qanday ishlaydi?', 's:how')],
      [mine > 0 && cb(`Mening testlarim (${mine})`, 'b:mine')],
    ],
  );
}

export function howScreen(): Screen {
  return screen(
    `<b>Qanday ishlaydi</b>\n\n` +
      `1. Test faylini yuborasiz: ${FORMATS}, ${env.MAX_UPLOAD_MB} MB gacha.\n` +
      `2. Savollarni ajrataman. To'g'ri javobi belgilanmaganini alohida ko'rsataman, uni o'zingiz belgilaysiz.\n` +
      `3. Imtihonni ilovada vaqt bilan yechasiz yoki shu yerda bir nechta savolga javob berasiz.\n` +
      `4. Xato qilgan savollaringiz bitta ro'yxatga yig'iladi.\n\n` +
      `Fayldagi savol shunday yoziladi, # belgisi to'g'ri javobni bildiradi:\n` +
      `<pre>++++\nPoytaxt qaysi shahar?\n====\n#Toshkent\n====\nBuxoro\n====\nXiva</pre>`,
    [[cb('Namuna test', 's:sample'), back()]],
  );
}

export function helpScreen(v: View): Screen {
  return screen(
    `<b>Yordam</b>\n\nTest faylini yuboring (${FORMATS}), imtihonga aylantirib beraman.\n\n` +
      `/testlarim: testlaringiz\n/tariflar: narxlar va imkoniyatlar\n/hisobim: tarifingiz va bugungi limit\n/promokod: promokodni ishlatish\n` +
      `/create: matndan, mavzudan yoki savolma-savol test tuzish\n/cancel: boshlangan ishni to'xtatish\n/stop: Telegram quizini to'xtatish\n/paysupport: to'lov bo'yicha yordam`,
    [
      [cb('Qanday ishlaydi?', 's:how'), app(v, '/contacts', "Bog'lanish")],
      // Javob beradigan odam bo'lmasa, savol so'ralmaydi
      [env.ADMIN_TELEGRAM_IDS.length > 0 && cb('Savol yozish', 'a:ask'), getAbout() && cb('Loyiha muallifi', 'a:me')],
    ],
  );
}

/** Loyiha muallifi (v6/F9.2). Rasmi bo'lsa, shu matn rasm ostida turadi. Pochta tugma bo'la olmaydi: Telegram uni matnda o'zi havola qiladi */
export function aboutScreen(a: About): Screen {
  const mails = a.links.filter((l) => isEmail(l.url));
  const links = a.links.filter((l) => !isEmail(l.url)).map((l) => ({ text: l.label, url: l.url }));
  return screen(
    `<b>${escapeHtml(a.name)}</b>\n\n${escapeHtml(a.bio)}${mails.length ? `\n\n${mails.map((m) => `${escapeHtml(m.label)}: ${escapeHtml(m.url)}`).join('\n')}` : ''}`,
    [
      [a.telegram && { text: 'Yozish', url: tgUrl(a.telegram) }, a.channel && { text: 'Kanal', url: tgUrl(a.channel) }],
      ...links.map((_, i) => (i % 2 ? [] : links.slice(i, i + 2))),
      [cb('Yordam', 'a:help')],
    ],
  );
}

/** Majburiy obuna (v6/F9.3). files: kutib turgan fayllar soni, again: "A'zo bo'ldim" bosildi, lekin hali a'zo emas */
export function gateScreen(chats: GateChat[], action: GateAction, { files = 0, again = false } = {}): Screen {
  return screen(
    `<b>${gateTitle(chats)}</b>\n\n${again ? `${gateLeft(chats.map((c) => escapeHtml(c.title)))}\n` : ''}A'zo bo'lgach, «A'zo bo'ldim» tugmasini bosing.${files ? ` ${keptFiles(files)}` : ''}`,
    [...chats.map((c) => [{ text: c.title, url: c.url }]), [cb("A'zo bo'ldim", `g:${action}`)]],
  );
}

/** Guruhda bot test yaratmaydi: u yerga tayyor test "Guruhga yuborish" bilan keladi */
export function groupScreen(botUsername: string): Screen {
  return screen(`Test yaratish va natijalar bot bilan shaxsiy chatda. Tayyor testni bu yerda birga yechsa bo'ladi: test kartasidagi «Guruhda o'ynash» yoki «Guruh xonasi ochish» tugmasi.`, [
    [{ text: 'Botni ochish', url: `https://t.me/${botUsername}` }],
  ]);
}

// ---------- Guruh xonasi ----------

type RoomSize = Partial<Pick<RoomRecord, 'count' | 'minutes' | 'closes_at'>>;
/** Xonaning muddati (v6/F5). O'tgan bo'lsa, natija reytingga kirmasligi ko'rinib tursin */
const deadlineLine = ({ closes_at: at }: RoomSize) => (!at ? '' : at > Date.now() ? `\nMuddat: ${momentText(at)} gacha` : `\n<b>Yopilgan</b>, muddat ${momentText(at)} da tugagan`);
/** Savollar har kimda har xil tushadigan xona: buni guruhdagilar oldindan bilsin */
const mixedLine = (total: number, { count }: RoomSize) => (count && count < total ? "\nSavollar har kimda har xil tushadi, soni bir xil." : '');

/** Kichik testda tanlaydigan narsa yo'q: tugma darhol guruhni so'raydi. Kattasida avval savol soni tanlanadi. */
const roomButton = (quiz: QuizRecord, v: View) => ((quiz.total_questions || 0) > ASK_FROM
  ? cb('Guruh xonasi ochish', `q:room:${quiz.id}`)
  : { text: 'Guruh xonasi ochish', url: roomInviteUrl(quiz.id, v.botUsername) });

/** Guruhda jonli quiz (live-cards.ts). kind n: bosilgan xabar joyida qoladi, sozlash yangi xabarda ochiladi */
const playButton = (quizId: string, kind: 's' | 'n' = 's') => cb("Guruhda o'ynash", `l:${kind}:${quizId}`);

/** Xona sozlamasi: har tugma guruhni so'raydi va tanlangan son shu xonadagi hammaga bir xil bo'ladi */
export function roomSetupScreen(quiz: QuizRecord, v: View): Screen {
  const total = quiz.total_questions || 0;
  const choice = (text: string, setup?: { count: number; minutes?: number }) => [{ text, url: roomInviteUrl(quiz.id, v.botUsername, setup) }];
  return screen(
    `<b>Guruh xonasi</b>\n${escapeHtml(quiz.title)}\n${sizeLine(total, quiz.time_limit_minutes)}\n\n` +
      "Har kimga nechta savol tushsin? Hammasini tanlamasangiz, savollar tasodifiy olinadi: soni bir xil, o'zi har kimda har xil.",
    [
      ...COUNT_CHOICES.filter((n) => n < total).map((count) => {
        const minutes = minutesFor(quiz.time_limit_minutes || 0, total, count) || undefined;
        return choice(sizeLine(count, minutes), { count, minutes });
      }),
      choice(`Hammasi: ${sizeLine(total, quiz.time_limit_minutes)}`),
      [back(`b:q:${quiz.id}`)],
    ],
  );
}

/** Guruhdagi xona xabari (docs/design, 03). Ismlar odamlarning o'zi yozgani, shuning uchun escapeHtml. */
export function roomScreen(
  quiz: Pick<QuizRecord, 'title' | 'total_questions'>,
  room: { id: string; top: Place[]; people: number; hardest: number | null } & RoomSize,
  v: Pick<View, 'appUrl' | 'botUsername'>,
): Screen {
  const rest = room.people - room.top.length;
  const closed = Boolean(room.closes_at && room.closes_at <= Date.now());
  const last = [rest > 0 && `Yana ${rest} kishi`, room.hardest && `Eng ko'p xato: ${room.hardest}-savol`].filter(Boolean).join('. ');
  return screen(
    `<b>Guruh xonasi</b>\n${escapeHtml(quiz.title)}\n${examSize(quiz.total_questions || 0, room.count, room.minutes)}, ${room.people ? `${room.people} kishi yechdi` : 'hali hech kim yechmadi'}${mixedLine(quiz.total_questions || 0, room)}${deadlineLine(room)}\n\n` +
      (room.people
        ? `${room.top.map((p) => `${p.place}. ${escapeHtml(p.name)}: <b>${escapeHtml(percentText(p.percentage, p.underOne))}%</b>`).join('\n')}${last && `\n\n${last}`}`
        : closed ? 'Reytingga hech kim kirmadi.' : 'Reytingga har kimning birinchi imtihoni kiradi.'),
    [[miniAppButton(`/room/${room.id}`, 'group', { text: closed ? "Reytingni ko'rish" : 'Xonaga kirish', appUrl: v.appUrl, botUsername: v.botUsername })]],
  );
}

/** Mini App havolasi ishlamaydigan joyda guruhdagi tugma shu shaxsiy chatga olib keladi */
export function roomDoorScreen(quiz: Pick<QuizRecord, 'title' | 'total_questions'>, room: { id: string } & RoomSize, v: View): Screen {
  const total = quiz.total_questions || 0;
  return screen(`<b>Guruh xonasi</b>\n${escapeHtml(quiz.title)}\n${examSize(total, room.count, room.minutes)}${mixedLine(total, room)}${deadlineLine(room)}${room.closes_at && room.closes_at <= Date.now() ? '' : '\n\nReytingga birinchi imtihoningiz kiradi.'}`, [[app(v, `/room/${room.id}`, 'Xonaga kirish')]]);
}

/** Guruhga ochib bo'lmaydigan test: nomi guruhga chiqmaydi */
export const ROOM_CLOSED = "Bu testdan xona ochib bo'lmaydi: u yopiq, o'chirilgan yoki tayyor savoli yo'q.";

// ---------- Kunlik eslatma ----------

const reminderOff = cb("Eslatmani o'chirish", 'r:off');

export function reminderOnScreen(time: string): Screen {
  return screen(`<b>Eslatma yoqildi</b>\nHar kuni ${time} da yozaman. Taqvimda imtihoningiz va unga bog'langan test bo'lsa, bugungi rejani, bo'lmasa ochiq xatolaringizni yuboraman. Qiladigan ish qolmasa, yozmayman.`, [[reminderOff]]);
}
export function reminderOffScreen(): Screen {
  return screen("<b>Eslatma o'chirildi.</b>\nQayta yoqish: ilovada Profil, Kunlik eslatma.");
}

const short = (s: string, max = 140) => { const line = s.replace(/\s+/g, ' ').trim(); return line.length > max ? `${line.slice(0, max - 1)}…` : line; };

/** Savollar javobsiz keladi: avval eslab ko'rish uchun */
export function reminderScreen(r: { questions: string[]; total: number; path: string; quizTitle: string }, v: View): Screen {
  const mistakes = r.path.startsWith('/mistakes');
  return screen(
    `<b>Bugun takrorlash uchun ${r.questions.length} ta xato</b>${r.total > r.questions.length ? `\nHammasi: ${r.total} ta` : ''}\n\n` +
      r.questions.map((q, i) => `${i + 1}. ${escapeHtml(short(q))}`).join('\n') +
      (mistakes ? '' : `\n\nEng ko'pi «${escapeHtml(short(r.quizTitle, 80))}» testidan.`),
    [[app(v, r.path, mistakes ? 'Shu xatolarni yechish' : 'Testni qayta yechish')], [reminderOff]],
  );
}

/** Imtihongacha reja (v6/F4.1): nima qilingani va bugun nima qilish kerakligi. Natija va'da qilinmaydi */
export function planScreen(p: Plan, v: View): Screen {
  const left = p.tasks.filter((t) => t.done < t.goal);
  return screen(
    `<b>${escapeHtml(short(p.title, 80))}</b>\n${planLine(p)}\n\nBugungi vazifalar:\n${left.map((t) => `• ${TASK_TEXT[t.kind](t.goal - t.done)}`).join('\n')}`,
    [[app(v, drillPath(p.quizId, p.whole, left[0].kind === 'exam' ? 'exam' : 'today'), left[0].kind === 'exam' ? 'Qisqa imtihon' : 'Bugungi mashq')], [reminderOff]],
  );
}

/** Yechganlar javobini xato degan savollar (v6/F3.1). from: shuncha odam bir savolni belgilagan */
export function wrongAnswersScreen(r: { quizId: string; title: string; questions: number }, from: number, v: View): Screen {
  return screen(
    `<b>${r.questions} ta savolda javob xato bo'lishi mumkin</b>\n${escapeHtml(short(r.title, 80))}\n\nKamida ${from} kishi boshqa variantni to'g'ri deb belgiladi. Javob o'zi o'zgarmaydi: ko'rib chiqing va kerak bo'lsa tuzating.`,
    [[app(v, `/create?review=${r.quizId}`, 'Tekshirish')]],
  );
}

// ---------- To'lov bo'yicha yordam ----------

export const orderPrice = (o: OrderRecord) => (o.payment_method === 'stars' ? `${o.stars_amount} Stars` : formatSom(o.amount));

/** Telegram talabi: raqamli xizmat sotadigan bot /paysupport ga javob beradi. https://core.telegram.org/bots/payments-stars */
export function paySupportScreen(v: View, canWrite: boolean): Screen {
  return screen(
    `<b>To'lov bo'yicha yordam</b>\n\n` +
      (canWrite
        ? `Muammoni shu buyruqdan keyin bitta xabarda yozing, masalan:\n<code>/paysupport pul yechildi, tarif ochilmadi</code>\n\nJavob shu chatga keladi.`
        : `Pulni qaytarish tartibi va aloqa quyidagi sahifalarda.`) +
      ` To'lov QUIZGEN'ga qilinadi, shuning uchun Telegram yordam xizmati bu masalani hal qila olmaydi.`,
    [[app(v, '/refund', 'Pulni qaytarish'), app(v, '/oferta', 'Oferta')]],
  );
}

// ---------- Testlar ----------

/** Test kartasidagi asosiy tugmalar: yechish, Telegram quizi, guruhga yuborish */
function solveRows(quiz: QuizRecord, v: View, share = true): any[][] {
  const ready = Boolean(quiz.total_questions);
  const inBot = ready && (v.chatType ?? 'private') === 'private' && quiz.questions?.some(canAsk);
  return [
    [ready && app(v, `/quiz/${quiz.id}`, 'Imtihonni boshlash')],
    [
      inBot && cb('Telegram quizi', `t:s:${quiz.id}`),
      // Yopiq testni guruhdagilar ocholmaydi
      share && ready && quiz.visibility !== 'private' && groupButton(quiz, v.botUsername),
    ],
  ];
}
const fixButton = (quiz: QuizRecord, v: View) => Boolean(quiz.review_count) && app(v, `/create?review=${quiz.id}`, `${quiz.review_count} savolni tuzatish`);

/** Egasini kutayotgan savollar, har sababga bitta qator: javobi noaniq, rasmi bor, formulasi o'qilmagan */
function reviewLines(quizzes: QuizRecord[], hint = ''): string {
  if (!quizzes.some((q) => q.review_count)) return '';
  const counts = getReviewCounts(quizzes.map((q) => q.id));
  return [counts.answer ? `${counts.answer} ta savolda to'g'ri javob belgilanmagan.${hint}` : '', ...mediaLines(counts)].filter(Boolean).map((l) => `\n${l}`).join('');
}
/** Limit to'lganda tuzilgan test: qachon o'chishi va uni saqlab qolish yo'li. Faqat egasiga ko'rsatiladigan ekranlarda. */
const temporaryLine = (quiz: QuizRecord) => (quiz.expires_at ? `\n\n${temporaryText(quiz.expires_at)}` : '');
const temporaryRow = (quiz: QuizRecord, v?: View) => (quiz.expires_at ? [v && app(v, '/library?tab=mine', "Eskisini o'chirish"), cb("Tarifni ko'rish", 'view_plans')] : []);
const NO_GUESS = " Taxmin qilmadik, o'zingiz belgilaysiz.";

/** Bitta testga sig'magan fayl: har qismga bitta tugma, u shu testning kartasini ochadi. Juda ko'p qismning qolgani "Mening testlarim" da. */
export function partsScreen(parts: QuizPart[], title: string, notice: string, v?: View): Screen {
  const buttons = parts.slice(0, 60).map((p) => cb(p.label, `b:q:${p.id}`));
  return screen(
    `<b>${parts.length} ta test tayyor</b>\n${escapeHtml(title)}\n\n${escapeHtml(notice)}${reviewLines(parts, NO_GUESS)}${temporaryLine(parts[0])}`,
    [...Array.from({ length: Math.ceil(buttons.length / 3) }, (_, i) => buttons.slice(i * 3, i * 3 + 3)), temporaryRow(parts[0], v), [cb('Mening testlarim', 'b:mine')]],
  );
}

/** Fayl (yoki matn, AI, so'rovnoma) testga aylandi. Faqat egasiga ko'rsatiladi. */
export function readyScreen(quiz: QuizRecord, v: View, notice?: string): Screen {
  const unclear = quiz.review_count || 0;
  const all = (quiz.total_questions || 0) + unclear;
  const title = escapeHtml(quiz.title);
  const limit = (notice ? `\n${escapeHtml(notice)}` : '') + temporaryLine(quiz);
  const keep = temporaryRow(quiz, v);
  if (!quiz.total_questions && getReviewCounts([quiz.id]).answer < all) {
    return screen(`<b>Savollarni tekshiring</b>\n${title}\n\n${all} ta savol topildi.${reviewLines([quiz], NO_GUESS)}${limit}`, [[fixButton(quiz, v)], keep]);
  }
  if (!quiz.total_questions) {
    return screen(`<b>Javoblarni belgilang</b>\n${title}\n\n${all} ta savol topildi, birortasida ham to'g'ri javob belgilanmagan. Taxmin qilmadik, o'zingiz belgilaysiz.${limit}`, [[fixButton(quiz, v)], keep]);
  }
  return screen(
    `<b>Test tayyor</b>\n${title}\n\n${sizeLine(all, quiz.time_limit_minutes)}` +
      reviewLines([quiz], NO_GUESS) + limit,
    [...solveRows(quiz, v), [fixButton(quiz, v)], keep],
  );
}

/** Test kartasi: ro'yxatdan yoki havoladan ochilganda */
export function quizScreen(quiz: QuizRecord, v: View, o: { note?: string; back?: string } = {}): Screen {
  const own = canEditQuiz(quiz, { uid: v.uid });
  const unclear = own ? quiz.review_count || 0 : 0;
  const visibility = (quiz.visibility || 'public') as Visibility;
  // Dasturchi kompyuteri: localhost manziliga tugma qo'yib bo'lmaydi, havola matnda turadi
  const local = !app(v, '/', '') ? `\n${v.appUrl}/quiz/${quiz.id}` : '';
  // Yopiq testga guruhdagilar kira olmaydi
  const room = Boolean(quiz.total_questions) && visibility !== 'private' && (v.chatType ?? 'private') === 'private';
  return screen(
    (o.note ? `${o.note}\n\n` : '') +
      `<b>${escapeHtml(quiz.title)}</b>\n${sizeLine((quiz.total_questions || 0) + unclear, quiz.time_limit_minutes)}` +
      (own ? `\n${VISIBILITY_TEXT[visibility]}` : '') +
      (own ? reviewLines([quiz]) + temporaryLine(quiz) : '') +
      local,
    [
      ...solveRows(quiz, v),
      [room && roomButton(quiz, v)],
      [(v.chatType ?? 'private') === 'private' && Boolean(quiz.questions?.some(canAsk)) && playButton(quiz.id)],
      [own && fixButton(quiz, v)],
      own ? temporaryRow(quiz, v) : [],
      [cb('Havola', `q:share:${quiz.id}`), own && Boolean(quiz.total_questions) && (visibility === 'public' ? cb('Kutubxonadan olish', `q:hide:${quiz.id}`) : cb("Kutubxonaga qo'shish", `q:pub:${quiz.id}`))],
      [own && app(v, `/editor/${quiz.id}`, 'Tahrirlash'), o.back && back(o.back)],
    ],
  );
}

export function sampleScreen(quiz: QuizRecord, v: View): Screen {
  return screen(`<b>${escapeHtml(quiz.title)}</b>\n${sizeLine(quiz.total_questions || 0, quiz.time_limit_minutes)}\n\nO'zingizning faylingiz ham shunday testga aylanadi.`, [
    ...solveRows(quiz, v, false),
    [back()],
  ]);
}

export function shareScreen(quiz: QuizRecord, v: View): Screen {
  const slug = quiz.slug || quiz.id;
  const mini = miniAppLink(`/q/${slug}`, v.botUsername);
  return screen(
    `<b>${escapeHtml(quiz.title)}</b>\n\n` +
      (quiz.visibility === 'private' ? "Test yopiq: havola faqat sizda ochiladi. Boshqalar ham ochishi uchun uni kutubxonaga qo'shing yoki ilovada «Havola orqali» ni tanlang.\n\n" : '') +
      `Sayt: ${v.appUrl}/q/${slug}\nBot: https://t.me/${v.botUsername}?start=q_${slug}${mini ? `\nMini App: ${mini}` : ''}`,
    [
      ...(quiz.visibility !== 'private' && quiz.total_questions ? [[groupButton(quiz, v.botUsername)], [roomButton(quiz, v)]] : []),
      [back(`b:q:${quiz.id}`)],
    ],
  );
}

// ---------- Telegram quizi (v6/F8.2) ----------

/** count 0: hammasi, seconds 0: vaqtsiz */
export interface QuizSetup { count: number; seconds: number; pick: PickOrder }
/** Har tanlovga nechta savol tushadi. active: boshlangan, hali tugamagan quiz */
export interface QuizChoices { random: number; unseen: number; weak: number; weakOpen: boolean; active: { id: string; title: string; at: string } | null }

const PICKS: Record<PickOrder, string> = { random: 'Aralash', unseen: 'Yangilari', weak: 'Xatolarim' };
/** Tanlovda birorta savol yo'q */
export const NO_PICK: Record<PickOrder, string> = {
  random: "Bu testda savol yo'q.",
  unseen: 'Yangi savol qolmadi: hammasi sizga bir martadan tushgan.',
  weak: "Bu testda ochiq xatoyingiz yo'q.",
};
export const weakClosedText = () => `Xatolar ustida ishlash ${planWith((e) => e.wrong_only)}. Ko'rish: /tariflar`;

/** Tanlov tugmaning o'zida turadi: eski xabardagi tugma ham, server qayta yongandan keyin ham ishlaydi */
const setupData = (kind: 's' | 'go' | 're', quizId: string, s: QuizSetup) => `t:${kind}:${quizId}:${s.count}:${s.seconds}:${s.pick[0]}`;
export function parseSetup([count, seconds, pick]: string[]): QuizSetup {
  const known = <T,>(list: T[], value: T, standard: T) => (list.includes(value) ? value : standard);
  return {
    count: known([0, ...QUIZ_COUNTS], count ? Number(count) : BOT_QUESTIONS, BOT_QUESTIONS),
    seconds: known(QUIZ_SECONDS, Number(seconds), 0),
    pick: (Object.keys(PICKS) as PickOrder[]).find((p) => p[0] === pick) ?? 'random',
  };
}

/** Sozlash: bitta xabar, tugma bosilsa shu joyda yangilanadi */
export function quizSetupScreen(quiz: Pick<QuizRecord, 'id' | 'title'>, s: QuizSetup, c: QuizChoices): Screen {
  const size = c[s.pick];
  // Tanlangani belgi bilan ko'rinadi. Son shu tanlovda bori bilan solishtiriladi, tanlovning o'zi esa saqlanib qoladi
  const all = !s.count || s.count >= size;
  const choice = (text: string, on: boolean, change: Partial<QuizSetup>) => cb(on ? `✓ ${text}` : text, setupData('s', quiz.id, { ...s, ...change }));
  return screen(
    `<b>Telegram quizi</b>\n${escapeHtml(quiz.title)}\n${c.random} savol. Hali tushmagani ${c.unseen} ta, xatolaringiz ${c.weak} ta.\n\n` +
      `Savollar shu chatga bittadan keladi, javobi darrov ko'rinadi. To'xtatish: /stop` +
      (c.active ? `\n\nTugamagan quizingiz bor: «${escapeHtml(short(c.active.title, 60))}», ${c.active.at}. Yangisini boshlasangiz, u shu joyida yakunlanadi, javoblari saqlanadi.` : ''),
    [
      size > QUIZ_COUNTS[0] ? [...QUIZ_COUNTS.filter((n) => n < size).map((n) => choice(String(n), s.count === n, { count: n })), choice(`Hammasi (${size})`, all, { count: 0 })] : [],
      QUIZ_SECONDS.map((n) => choice(n ? `${n} s` : 'Vaqtsiz', s.seconds === n, { seconds: n })),
      (Object.keys(PICKS) as PickOrder[]).map((p) => choice(PICKS[p], s.pick === p, { pick: p })),
      [cb('Boshlash', setupData('go', quiz.id, s))],
      [c.active && cb(`Davom etish: ${c.active.at}`, `t:on:${c.active.id}`), quiz.id === SAMPLE_ID ? back('s:sample') : back(`b:q:${quiz.id}`)],
    ],
  );
}

/** Boshlandi: sozlash xabari shunga aylanadi, savollar ostidan keladi */
export function quizBegunScreen(title: string, total: number, seconds: number): Screen {
  return screen(`<b>Telegram quizi</b>\n${escapeHtml(title)}\n${total} savol, ${seconds ? `har biriga ${seconds} soniya` : 'vaqtsiz'}\n\nTo'xtatish: /stop`);
}

export function quizPausedScreen(r: { id: string; why: string; at: string; title: string }): Screen {
  return screen(`<b>${r.why} ${r.at}.</b>\n${escapeHtml(r.title)}`, [[cb('Davom etish', `t:on:${r.id}`), cb('Yakunlash', `t:end:${r.id}`)]]);
}

interface QuizResult {
  quizId: string; title: string; score: number; total: number;
  /** Vaqtida javob berilmagan */
  blank: number;
  wrong: number;
  /** "18/50": erta to'xtagan */
  stopped: string | null;
  appOnly: number;
  again: QuizSetup | null;
}
/** Quizdan keyingi yagona xulosa */
export function quizResultScreen(r: QuizResult, appUrl: string): Screen {
  const notes = [
    r.stopped && `To'xtatildi: ${r.stopped}`,
    r.total > 0 && r.blank > 0 && `Javobsiz: ${r.blank}`,
    r.appOnly > 0 && `${r.appOnly} ta savol faqat ilovada`,
  ].filter(Boolean);
  return screen(
    `<b>${r.total ? `${r.total} tadan ${r.score} tasi to'g'ri` : "Javob berilmagani uchun natija yo'q"}</b>\n${escapeHtml(r.title)}${notes.map((n) => `\n${n}`).join('')}`,
    [
      [r.again && r.wrong > 0 && miniAppButton(`/quiz/${r.quizId}?mode=retry_wrong`, 'private', { text: 'Xatolarni yechish', appUrl })],
      [r.again && cb('Yana boshlash', setupData('re', r.quizId, r.again)), r.again && playButton(r.quizId, 'n')],
    ],
  );
}

const PAGE = 8;
type ListItem = Pick<QuizRecord, 'id' | 'title' | 'total_questions' | 'review_count'>;

/** Bosiladigan testlar ro'yxati */
export function listScreen(title: string, quizzes: ListItem[], v: View, o: { empty?: string; more?: string; rows?: any[][] } = {}): Screen {
  const rest = quizzes.length - PAGE;
  return screen(
    `<b>${escapeHtml(title)}</b>${quizzes.length ? '' : `\n\n${o.empty || "Hozircha bo'sh."}`}`,
    [
      ...quizzes.slice(0, PAGE).map((q) => [cb(`${q.title.slice(0, 40)} (${(q.total_questions || 0) + (q.review_count || 0)})`, `b:q:${q.id}`)]),
      [rest > 0 && o.more && app(v, o.more, `Yana ${rest} tasi ilovada`)],
      ...(o.rows || []),
    ],
  );
}

// ---------- Tariflar va hisob ----------

/** promo: chegirma kodi kiritilgan. Eski narx ustidan chiziladi, kod tegishli bo'lmagan tarifda sababi yoziladi */
export function plansScreen(promo?: PromoDiscount): Screen {
  const plans = Object.values(PRICING_PLANS).filter((p) => p.isActive);
  const account = [promo ? cb('Promokodsiz', 'view_plans') : cb('Promokodim bor', 'p:ask'), cb('Hisobim', 'view_status')];
  if (!plans.length) return screen("Hozircha sotuvda tarif yo'q.", [account]);
  const reduced = (p: (typeof plans)[number]) => promo?.prices[p.id];
  return screen(
    `<b>Tariflar</b>\n\n` +
      (promo ? `Promokod <b>${escapeHtml(promo.code)}</b>: ${promo.text}\n\n` : '') +
      plans.map((p) => `<b>${escapeHtml(p.name)}</b>: ${reduced(p) ? wasNow(p.price, reduced(p)!) : p.priceFormatted}, ${p.durationDays} kun\n` +
        (promo && !reduced(p) ? `${escapeHtml(onlyFor(promo))}\n` : '') +
        p.features.map((f) => `• ${escapeHtml(f)}`).join('\n')).join('\n\n') +
      `\n\nHEMIS faylini yuklash va test yechish bepul.`,
    [...plans.map((p) => [reduced(p) ? cb(`${p.name}: ${formatSom(reduced(p)!)}`, `buy_plan_${p.id}:${promo!.code}`) : cb(`${p.name}: ${p.priceFormatted}`, `buy_plan_${p.id}`)]), account],
  );
}
/** Chegirma: eski narx ustidan chizilgan, yangisi yonida */
export const wasNow = (was: number, now: number) => (now < was ? `<s>${formatSom(was)}</s> ${formatSom(now)}` : formatSom(was));

/** Bepul kun: havola bosilishi kodni sarflamaydi, tarif shu tugmadan keyin ochiladi */
export function promoDaysScreen(o: PromoDays): Screen {
  return screen(`Promokod <b>${escapeHtml(o.code)}</b>\n\n${escapeHtml(daysQuestion(o))}${o.later ? `\n${DAYS_LATER}` : ''}`, [
    [cb('Ha, ochish', `p:use:${o.code}`), cb('Hozir emas', 's:start')],
  ]);
}

/** Imkoniyat qaysi tarifdan ochiladi: "«Start» tarifida" */
function planWith(has: (e: PlanEntitlements) => boolean): string {
  const id = (['start', 'pro', 'master'] as const).find((k) => has(PLAN_ENTITLEMENTS[k]));
  return id ? `«${PLAN_NAMES[id]}» tarifida` : 'yopiq';
}

export function accountScreen(uid: string, firstName?: string): Screen {
  const effective = getEffectiveEntitlements(uid);
  const ent = effective.entitlements;
  const access = (has: (e: PlanEntitlements) => boolean) => (has(ent) ? 'ochiq' : escapeHtml(planWith(has)));
  const mine = countUserQuizzes(uid);
  return screen(
    `<b>${escapeHtml(firstName || 'Hisobim')}</b>\n\n` +
      `Tarif: <b>${escapeHtml(PLAN_NAMES[effective.plan] || effective.plan)}</b>${effective.is_active ? `, ${effective.days_left} kun qoldi` : ''}\n` +
      `Bugungi AI testlar: ${effective.ai_today} / ${ent.ai_daily_limit}\n` +
      `Xatolar ustida ishlash: ${access((e) => e.wrong_only)}\n` +
      `Kartochkalar: ${access((e) => e.flashcards)}\n` +
      `Test muharriri: ${access((e) => e.editor)}\n` +
      `HEMIS faylini yuklash: bepul\n\n` +
      `Telegram ID: <code>${escapeHtml(uid)}</code>`,
    [[cb('Tariflar', 'view_plans'), mine > 0 && cb(`Mening testlarim (${mine})`, 'b:mine')], [cb('Promokodim bor', 'p:ask'), cb("Do'st taklif qilish", 'b:invite')]],
  );
}

/** v6/F6: taklif havolasi va nechta do'st hisoblangani */
export function inviteScreen(v: View): Screen {
  const code = refCode(v.uid);
  const link = code && miniAppLink(`/ref/${code}`, v.botUsername);
  const r = referralOf(v.uid);
  if (!link) return screen("Taklif havolasi hozircha tayyor emas. Keyinroq qayta urinib ko'ring.", [[back('view_status')]]);
  return screen(
    `<b>Do'st taklif qilish</b>\n\n` +
      `${r.friends} ta do'stingiz shu havola bilan birinchi marta kirib, bittadan test yechsa, sizga ${r.days} kunlik «${escapeHtml(r.planName)}» beriladi. Mukofot ko'pi bilan ${r.max} marta beriladi. Oldin kirgan hisob va deyarli javobsiz topshirilgan test sanalmaydi.\n\n` +
      `Test yechgan do'stlar: ${r.counted}\n${r.waiting ? `Kirgan, hali yechmagan: ${r.waiting}\n` : ''}Olingan mukofot: ${r.rewards}\n\n${escapeHtml(link)}`,
    [[{ text: "Do'stga yuborish", url: `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(INVITE_TEXT)}` }], [back('view_status')]],
  );
}
