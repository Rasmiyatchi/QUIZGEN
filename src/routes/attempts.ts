/**
 * M0/M6 — Server nazoratidagi urinishlar (attempts).
 *
 * Qoidalar:
 *  - Barcha marshrutlar sessiya talab qiladi; urinish faqat egasiga tegishli (begona ID -> 403).
 *  - Yechish paytida to'g'ri javob klientga YUBORILMAYDI. Faqat o'rganish (study) rejimida har savoldan keyin
 *    server javob qaytaradi; imtihon (exam) rejimida /answer taqiqlangan.
 *  - Ball faqat serverda hisoblanadi. Urinish bir marta yakunlanadi (qayta yakunlash XP bermaydi).
 *  - Taymer tugaganda javoblar yo'qolmaydi: grace davrida kelgan oxirgi javoblar ham hisobga olinadi,
 *    undan keyin esa serverda oraliq saqlangan javoblar bilan baholanadi.
 *  - Aralash urinish (scope = 'mistakes', 'bundle'): savollar bir nechta testdan. Testni doim getAttemptQuiz() beradi.
 *  - Imtihon sozlamasi (count, minutes, from, to, pick) ixtiyoriy. Berilmasa, testning hammasi o'z tartibida tushadi.
 *  - Mashq (drill) kunlik rejadan yoki katak daftardan ochiladi. Testning o'z urinishini davom ettirmaydi va o'chirmaydi.
 */
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.ts';
import { validateBody } from '../lib/validate.ts';
import { canViewQuiz, isAdminActor } from '../lib/access.ts';
import { escapeHtml } from '../lib/security.ts';
import { getEffectiveEntitlements, requireFeature, inTransaction } from '../lib/entitlements.ts';
import { MAX_QUESTIONS_CEILING } from '../lib/plan-defaults.ts';
import { openMistakes, resolveMistakes, listOpenMistakes, MISTAKES_PER_SESSION, type MistakeKey } from '../lib/mistakes.ts';
import { FINISH_GRACE_MS, inRange, pickQuestions, seenCounts } from '../lib/exam-setup.ts';
import { awardSeals, filledIn, pickToday, recordAttempt, sealsOf } from '../lib/progress.ts';
import { buildOrder, publicQuestion, resolveOrder, shownImages, type QuestionOrder } from '../lib/question-order.ts';
import {
  getDatabase,
  getQuiz,
  getAttemptQuiz,
  getAttempt,
  createAttempt,
  getActiveAttempt,
  updateAttemptAnswers,
  finishAttempt,
  updateUserGamification,
  abandonActiveAttempts,
  abandonMistakeAttempts,
  abandonBundleAttempts,
  dropEmptyDrills,
  getActiveBundle,
  getQuizCard,
  fileParts,
  listQuestionIds,
  MISTAKES_TITLE,
  type AttemptRecord,
  type QuizRecord,
} from '../lib/db.ts';
import { track } from '../lib/events.ts';
import { getRoom, recordRoomResult, roomOfAttempt, roomSetup } from '../lib/rooms.ts';
import { friendFinished } from '../services/referral.ts';
import { refreshRooms } from '../services/room-board.ts';
import { sendTelegramMessage } from '../services/telegram-bot.ts';
import { ASK_FROM, MAX_MINUTES, MAX_TOGETHER, minutesFor, withoutRange, type ExamSetup } from '../../shared/exam.ts';
import { toDrill } from '../../shared/progress.ts';
import { percentText } from '../../shared/percent.ts';

export interface GradeResult {
  score: number;
  total: number;
  percentage: number;
  wrong: any[];
  answers: number[];
}

/** Berilgan javoblarni baholaydi. given[i] — talaba ko'rgan i-savol va variant (resolveOrder tartibi). */
export function gradeAnswers(quiz: QuizRecord, order: QuestionOrder | undefined, given: (number | null | undefined)[]): GradeResult {
  let score = 0;
  let total = 0;
  const wrong: any[] = [];
  const answers: number[] = [];
  resolveOrder(quiz.questions || [], order).forEach(({ index, question, options, correct, ...shown }, i) => {
    const raw = given[i];
    const choice = typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw < options.length ? raw : -1;
    answers.push(choice);
    if (!question) return; // urinish paytida o'chirilgan savol talabaga xato hisoblanmaydi
    total++;
    if (choice === correct) score++;
    else {
      wrong.push({
        index,
        question_id: question.id,
        question: question.question,
        options,
        userAnswer: choice,
        correctAnswer: correct,
        explanation: question.explanation,
        ...shownImages(shown),
      });
    }
  });
  return { score, total, percentage: total > 0 ? Math.round((score / total) * 100) : 0, wrong, answers };
}

/** question_order klientga chiqmaydi: perm asl variant tartibini, ko'p fayllarda esa u to'g'ri javobni oshkor qiladi. */
export function publicAttempt(attempt: AttemptRecord): Omit<AttemptRecord, 'question_order'> & { time_left_seconds: number | null } {
  const { question_order: _hidden, ...rest } = attempt;
  return { ...rest, time_left_seconds: timeLeft(attempt) };
}

/** Qolgan vaqt server soati bo'yicha: telefon soati noto'g'ri bo'lsa ham taymer to'g'ri yuradi. null — chegara yo'q */
function timeLeft({ deadline_at }: AttemptRecord): number | null {
  return deadline_at ? Math.max(0, Math.round((new Date(deadline_at).getTime() - Date.now()) / 1000)) : null;
}

/** O'rganish rejimida javob berilgan savollar natijasi (sahifa yangilansa ham ko'rinib turishi uchun). */
function studyFeedback(attempt: AttemptRecord, quiz: QuizRecord) {
  if (attempt.mode !== 'study') return undefined;
  const out: Record<number, ReturnType<typeof feedbackFor>> = {};
  resolveOrder(quiz.questions || [], attempt.question_order).forEach((a, i) => {
    const given = attempt.answers_given[i];
    if (a.question && typeof given === 'number' && given >= 0) out[i] = feedbackFor(a, given);
  });
  return out;
}

/** O'rganish rejimi: "avval adashgansiz" belgisi turadigan, hali javob berilmagan savollar o'rni. To'g'ri javobni bildirmaydi. */
function mistakenAt(attempt: AttemptRecord, asked: ReturnType<typeof resolveOrder>): number[] | undefined {
  if (attempt.mode !== 'study') return undefined;
  const quizId = attempt.scope === 'bundle' ? undefined : attempt.quiz_id;
  const open = new Set(listOpenMistakes(getDatabase(), attempt.user_id, { quizId }).map((m) => m.question_id));
  return asked.flatMap((a, i) => (a.question && open.has(String(a.question.id)) && !((attempt.answers_given[i] ?? -1) >= 0) ? [i] : []));
}

function feedbackFor(a: ReturnType<typeof resolveOrder>[number], chosen: number) {
  const isCorrect = a.correct === chosen;
  return { isCorrect, correctAnswer: a.correct, explanation: a.question?.explanation || (isCorrect ? "To'g'ri javob!" : "Noto'g'ri javob.") };
}

const createSchema = z.object({
  /** scope = 'mistakes' va 'bundle' da kerak emas */
  quizId: z.string().min(1).max(100).optional(),
  scope: z.enum(['quiz', 'mistakes', 'bundle']).optional(),
  /** scope = 'bundle': birga yechiladigan testlar (bitta faylning qismlari yoki o'zi tanlaganlari) */
  quizIds: z.array(z.string().min(1).max(100)).min(1).max(MAX_TOGETHER).optional(),
  mode: z.enum(['exam', 'study', 'retry_wrong']).optional(),
  retryWrongFromAttemptId: z.string().max(100).optional(),
  /** scope = 'mistakes': kunlik eslatmadagi 10 ta savol kabi qisqa mashq */
  limit: z.number().int().min(1).max(MISTAKES_PER_SESSION).optional(),
  shuffle: z.boolean().optional(),
  /** Tugallanmagan urinish o'rniga yangisini boshlash (rejim almashtirilganda) */
  restart: z.boolean().optional(),
  /** Nechta savol tushadi. Testdagidan ko'p bo'lsa, hammasi olinadi */
  count: z.number().int().min(1).optional(),
  /** Vaqt, testdagi o'rniga. 0: chegara yo'q */
  minutes: z.number().int().min(0).max(MAX_MINUTES).optional(),
  /** Savollar oralig'i, 1 dan */
  from: z.number().int().min(1).optional(),
  to: z.number().int().min(1).optional(),
  pick: z.enum(['random', 'unseen', 'weak']).optional(),
  /** Kunlik reja yoki daftardan ochilgan mashq. 'today' va 'exam' da savollarni server o'zi tanlaydi */
  drill: z.enum(['today', 'cells', 'exam']).optional(),
  /** Guruh xonasi imtihoni: savol soni va vaqtini xona belgilaydi */
  roomId: z.string().min(1).max(100).optional(),
}).refine((b) => b.scope === 'mistakes' || (b.scope === 'bundle' ? b.quizIds || b.retryWrongFromAttemptId : b.quizId), { message: 'Test tanlanmagan.', path: ['quizId'] })
  .refine((b) => !b.from || !b.to || b.from <= b.to, { message: "Oraliqning boshi oxiridan katta bo'lmasin.", path: ['from'] });
type CreateBody = z.infer<typeof createSchema>;

/** So'rovdagi sozlama. Hech biri berilmagan bo'lsa undefined: urinish avvalgidek boshlanadi */
function setupOf({ count, minutes, from, to, pick, drill }: CreateBody): ExamSetup | undefined {
  const setup = Object.fromEntries(Object.entries({ count, minutes, from, to, pick, drill }).filter(([, v]) => v !== undefined)) as ExamSetup;
  return Object.keys(setup).length ? setup : undefined;
}

/** Sozlama bo'yicha savollar. Tanlangan savollar bitta urinishga sig'adigan songacha */
function choose<T extends { id?: string }>(userId: string, all: T[], setup: ExamSetup, quizIds: string[]): T[] {
  if (setup.drill === 'today') return pickToday(userId, all, quizIds);
  if (setup.drill === 'exam') return pickQuestions(all, { count: ASK_FROM });
  const pool = inRange(all, setup);
  return pickQuestions(pool, { ...setup, count: Math.min(setup.count ?? pool.length, MAX_QUESTIONS_CEILING) }, {
    seen: setup.pick === 'unseen' ? seenCounts(getDatabase(), userId, quizIds) : undefined,
    wrong: setup.pick === 'weak' ? listOpenMistakes(getDatabase(), userId).map((m) => m.question_id) : undefined,
  });
}
/** Tasodifiy tanlangan savollar aralash tushadi, variantlari ham: haqiqiy imtihonda shunday */
const isDrawn = (setup?: ExamSetup) => setup?.count !== undefined || setup?.pick !== undefined || setup?.drill === 'today' || setup?.drill === 'exam';
/** Vaqt: o'zi tanlagani, bo'lmasa testniki. Qisqa imtihonda savollar soniga mutanosib */
const minutesOf = (setup: ExamSetup | undefined, limit: number, total: number, count: number) => setup?.minutes ?? (setup?.drill === 'exam' ? minutesFor(limit, total, count) : limit);

/** Birga yechilayotgan testlarning umumiy nomi: bitta faylning qismlari bo'lsa, fayl nomi */
function togetherTitle(quizzes: QuizRecord[]): string {
  const [first, ...rest] = quizzes;
  if (!rest.length) return first.title;
  const name = withoutRange(first.title);
  return first.bundle_id && rest.every((q) => q.bundle_id === first.bundle_id) ? name : `${name} va yana ${rest.length} ta test`;
}
/** Hammasida vaqt chegarasi bo'lsa, yig'indisi. Bittasi vaqtsiz bo'lsa, umumiysi ham vaqtsiz */
const togetherMinutes = (quizzes: QuizRecord[]) => (quizzes.every((q) => q.time_limit_minutes) ? quizzes.reduce((s, q) => s + q.time_limit_minutes!, 0) : 0);

const answersSchema = z.object({
  answersGiven: z.array(z.number().int().min(-1).max(9).nullable()).max(MAX_QUESTIONS_CEILING),
  timeSpentSeconds: z.number().int().min(0).max(86400).optional(),
});

const answerSchema = z.object({
  questionIndex: z.number().int().min(0).max(MAX_QUESTIONS_CEILING - 1),
  chosenOption: z.number().int().min(0).max(9),
});

const finishSchema = z.object({
  answersGiven: z.array(z.number().int().min(-1).max(9).nullable()).max(MAX_QUESTIONS_CEILING).optional(),
  timeSpentSeconds: z.number().int().min(0).max(86400).optional(),
});

/**
 * Urinishni hisoblaydi va yakunlaydi (web, bot va chatdagi poll yechish uchun YAGONA joy).
 * `notify=false` bo'lsa Telegram xabari yuborilmaydi (chat ichida natija allaqachon ko'rsatiladi).
 */
export function finalizeAttempt(
  botToken: string,
  attempt: AttemptRecord,
  answers: (number | null)[],
  timeSpent: number,
  status: 'completed' | 'expired',
  notify = true
) {
  const quiz = getAttemptQuiz(attempt);
  if (!quiz) return null;
  const g = gradeAnswers(quiz, attempt.question_order, answers);
  const uid = attempt.user_id;
  const { completed, gamification, rooms } = inTransaction(() => {
    const completed = finishAttempt(attempt.id, {
      score: g.score,
      total: g.total,
      percentage: g.percentage,
      time_spent_seconds: timeSpent,
      answers_given: g.answers,
      wrong_questions: g.wrong,
      status,
    });
    noteMistakes(attempt, quiz, g.answers);
    const rooms = completed ? recordRoomResult(completed) : [];
    if (!completed || uid.startsWith('demo_')) return { completed, rooms, gamification: null };
    const { xp, counts } = recordAttempt(completed);
    const gamification = updateUserGamification(uid, xp, { counts });
    awardSeals(uid, completed);
    return { completed, rooms, gamification };
  });
  refreshRooms(botToken, rooms);
  if (completed) friendFinished(botToken, uid, { id: attempt.id, answered: g.answers.filter((a) => a >= 0).length, total: g.total });
  track('quiz_finish', uid, { quiz: attempt.quiz_id, mode: attempt.mode || 'exam', scope: attempt.scope || 'quiz', percentage: g.percentage });
  if (notify && botToken && !uid.startsWith('demo_')) {
    const mins = Math.floor(timeSpent / 60);
    const secs = timeSpent % 60;
    sendTelegramMessage(
      botToken,
      uid,
      `<b>Test yakunlandi</b>\n${escapeHtml(quiz.title || 'Test')}\n\n${g.total} tadan ${g.score} tasi to'g'ri, ${escapeHtml(percentText(g.percentage, g.score))} foiz\nVaqt: ${mins ? `${mins} daqiqa ` : ''}${secs} soniya`
    ).catch(() => {});
  }
  return { attempt: completed && publicAttempt(completed), wrong_questions: g.wrong, gamification, grade: g };
}

/** Yakunlangan urinishdan "Xatolarim" daftarini yangilaydi: xato javoblar ochiladi, xatolar yoki reja mashqida to'g'ri topilgani yopiladi. */
function noteMistakes(attempt: AttemptRecord, quiz: QuizRecord, answers: number[]) {
  const wrong: MistakeKey[] = [];
  const right: MistakeKey[] = [];
  resolveOrder(quiz.questions || [], attempt.question_order).forEach(({ question, correct }, i) => {
    if (!question || answers[i] < 0) return;
    (answers[i] === correct ? right : wrong).push({ quiz_id: question.quiz_id!, question_id: String(question.id) });
  });
  openMistakes(getDatabase(), attempt.user_id, wrong, attempt.mode === 'study' ? attempt.started_at : null);
  if (attempt.mode === 'retry_wrong' || attempt.setup?.drill === 'today' || attempt.setup?.drill === 'cells') resolveMistakes(getDatabase(), attempt.user_id, right);
}

export function createAttemptsRouter(opts: { botToken: string }): Router {
  const router = Router();
  router.use(requireAuth);

  /** Urinishni yuklaydi va egalikni tekshiradi; muvaffaqiyatsiz bo'lsa javob yuborib null qaytaradi. */
  function loadOwn(req: any, res: any, allowAdmin = false): AttemptRecord | null {
    const attempt = getAttempt(req.params.id);
    if (!attempt) {
      res.status(404).json({ error: 'Urinish topilmadi.' });
      return null;
    }
    const isOwner = attempt.user_id === req.user.uid;
    if (!isOwner && !(allowAdmin && isAdminActor(req.user))) {
      res.status(403).json({ error: "Bu urinish sizga tegishli emas.", code: 'FORBIDDEN' });
      return null;
    }
    return attempt;
  }

  const settle = (attempt: AttemptRecord, answers: (number | null)[], timeSpent: number, status: 'completed' | 'expired') =>
    finalizeAttempt(opts.botToken, attempt, answers, timeSpent, status, true);

  const idsOf = (req: any) => [...new Set(String(req.query.ids || '').split(',').filter(Boolean))].slice(0, MAX_TOGETHER);

  // --- Boshlash oynasi: nechta savol bor, nechtasi hali tushmagan. '/:id' dan oldin ---
  router.get('/setup', (req, res) => {
    try {
      const uid = req.user!.uid;
      const ids = idsOf(req);
      const quizzes = ids.map((id) => getQuizCard(id)).filter((q): q is QuizRecord => Boolean(q));
      if (!ids.length || quizzes.length < ids.length) return res.status(404).json({ error: 'Test topilmadi.' });
      if (!quizzes.every((q) => canViewQuiz(q, req.user))) return res.status(403).json({ error: 'Bu test yopiq.' });

      const pool = listQuestionIds(quizzes.map((q) => q.id));
      const seen = seenCounts(getDatabase(), uid, ids);
      const open = new Set(listOpenMistakes(getDatabase(), uid).map((m) => m.question_id));
      const [first] = quizzes;
      const parts = quizzes.length === 1 && first.user_id === uid && first.bundle_id ? fileParts(first).filter((p) => p.total_questions).slice(0, MAX_TOGETHER) : [];
      res.json({
        success: true,
        title: togetherTitle(quizzes),
        total: pool.length,
        minutes: togetherMinutes(quizzes),
        unseen: pool.filter((q) => !seen.has(q.id)).length,
        mistakes: pool.filter((q) => open.has(q.id)).length,
        /** Tarifda "xatolar oldin" ochiqmi */
        weakOpen: getEffectiveEntitlements(uid).entitlements.wrong_only,
        /** Shu test katta faylning bir qismi: butun fayldan ham imtihon tuzsa bo'ladi */
        file: parts.length > 1 ? { ids: parts.map((p) => p.id), title: togetherTitle(parts), total: parts.reduce((s, p) => s + p.total_questions!, 0) } : null,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // --- Faol urinish (davom ettirish) — '/:id' dan oldin. quizId o'rnida 'mistakes' — aralash "Xatolarim" urinishi, 'bundle' — ?ids= dagi testlar birga ---
  router.get('/active/:quizId', (req, res) => {
    try {
      const { quizId } = req.params;
      // ?drill=today: testning o'z urinishi emas, shu turdagi tugallanmagan mashq
      const drill = toDrill(req.query.drill);
      const active = quizId === 'bundle' ? getActiveBundle(req.user!.uid, idsOf(req), drill) : getActiveAttempt(req.user!.uid, quizId === 'mistakes' ? null : quizId, drill);
      if (!active) return res.json({ success: true, hasActive: false });

      const quiz = getAttemptQuiz(active);
      if (!quiz) return res.json({ success: true, hasActive: false });

      // Muddat + grace o'tgan bo'lsa, oraliq javoblar bilan baholab yopamiz (javoblar yo'qolmaydi)
      if (active.deadline_at && Date.now() > new Date(active.deadline_at).getTime() + FINISH_GRACE_MS) {
        const result = settle(active, active.answers_given, active.time_spent_seconds, 'expired');
        return res.json({ success: true, hasActive: false, expiredAttempt: result?.attempt, message: 'Avvalgi urinish vaqti tugagan va saqlangan javoblar bilan baholandi.' });
      }

      const asked = resolveOrder(quiz.questions || [], active.question_order);
      res.json({ success: true, hasActive: true, attempt: publicAttempt(active), questions: asked.map(publicQuestion), feedback: studyFeedback(active, quiz), mistaken: mistakenAt(active, asked) });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  /** Tarif huquqi: bepul foydalanuvchiga 402 (paywall) javobini requireFeature o'zi yuboradi. */
  function mayRetryWrong(req: any, res: any): boolean {
    let entitled = false;
    requireFeature('wrong_only')(req, res, () => { entitled = true; });
    return entitled;
  }

  /** Barcha testlardagi yopilmagan xatolarni birga yechish. */
  function startMistakes(req: any, res: any) {
    if (!mayRetryWrong(req, res)) return;
    const uid = req.user.uid;
    const open = listOpenMistakes(getDatabase(), uid, { limit: req.body.limit ?? MISTAKES_PER_SESSION });
    if (!open.length) return res.status(400).json({ error: "Takrorlanadigan xato qolmadi.", code: 'NO_WRONG_QUESTIONS' });
    const ids = open.map((m) => ({ id: m.question_id, perm: [] }));
    const all = getAttemptQuiz({ quiz_id: open[0].quiz_id, user_id: uid, scope: 'mistakes', question_order: ids })!.questions!;
    const byId = new Map(all.map((q) => [String(q.id), q]));
    const order = buildOrder(open.map((m) => byId.get(m.question_id)!).filter(Boolean), true);
    abandonMistakeAttempts(uid);
    const attempt = createAttempt({ user_id: uid, quiz_id: open[0].quiz_id, mode: 'retry_wrong', scope: 'mistakes', total: order.length, question_order: order });
    track('quiz_start', uid, { mode: 'retry_wrong', scope: 'mistakes' });
    res.json({
      success: true,
      attempt: { ...publicAttempt(attempt), time_limit_minutes: 0, quiz_title: MISTAKES_TITLE },
      questions: resolveOrder(all, order).map(publicQuestion),
    });
  }

  /** Bir nechta testdan bitta imtihon, yoki shunday imtihondagi xatolarni qayta yechish. */
  function startBundle(req: any, res: any) {
    const uid: string = req.user.uid;
    const body = req.body as CreateBody;
    const mode = body.mode || 'exam';
    const prev = mode === 'retry_wrong' ? getAttempt(body.retryWrongFromAttemptId || '') : null;
    if (mode === 'retry_wrong' && (prev?.user_id !== uid || prev.scope !== 'bundle')) {
      return res.status(403).json({ error: "Bu urinish sizga tegishli emas.", code: 'FORBIDDEN' });
    }
    const asked: string[] = prev?.setup?.quizIds ?? [...new Set(body.quizIds)];
    const quizzes = asked.map((id) => getQuizCard(id)).filter((q): q is QuizRecord => Boolean(q && canViewQuiz(q, req.user)));
    // Yangi imtihonda hammasi ochiq bo'lishi kerak. Xatolarni qaytarishda o'chirilgan test savollari shunchaki tushmaydi
    if (!quizzes.length || (!prev && quizzes.length < asked.length)) return res.status(404).json({ error: 'Tanlangan testlardan biri topilmadi yoki yopiq.' });
    const setup = setupOf(body) ?? {};
    if ((prev || setup.pick === 'weak') && !mayRetryWrong(req, res)) return;

    const quizIds = prev ? asked : quizzes.map((q) => q.id);
    let pool = listQuestionIds(quizzes.map((q) => q.id));
    if (prev) {
      const wrong = new Set((prev.wrong_questions || []).map((w) => String(w.question_id)));
      pool = pool.filter((q) => wrong.has(q.id));
    }
    if (!inRange(pool, setup).length) {
      return res.status(400).json(prev ? { error: "Takrorlanadigan xato qolmadi.", code: 'NO_WRONG_QUESTIONS' } : { error: "Bu oraliqda savol yo'q.", code: 'NO_QUESTIONS' });
    }

    if (setup.drill) dropEmptyDrills(uid);
    else if (body.restart || body.shuffle) abandonBundleAttempts(uid, quizIds);
    const title = prev?.setup?.title ?? togetherTitle(quizzes);
    const ids = choose(uid, pool, setup, quizIds).map((q) => ({ id: q.id, perm: [] }));
    const all = getAttemptQuiz({ quiz_id: quizIds[0], user_id: uid, scope: 'bundle', question_order: ids })!.questions!;
    const byId = new Map(all.map((q) => [String(q.id), q]));
    const order = buildOrder(ids.map(({ id }) => byId.get(id)!), body.shuffle ?? isDrawn(setup));
    const minutes = minutesOf(setup, togetherMinutes(quizzes), pool.length, order.length);
    const attempt = createAttempt({
      user_id: uid, quiz_id: quizIds[0], mode, scope: 'bundle', total: order.length, time_limit_minutes: minutes, question_order: order, setup: { ...setup, quizIds, title },
    });
    track('quiz_start', uid, { mode, scope: 'bundle', quizzes: quizIds.length, count: order.length });
    const shown = resolveOrder(all, order);
    res.json({
      success: true,
      attempt: { ...publicAttempt(attempt), time_limit_minutes: minutes, quiz_title: mode === 'retry_wrong' ? `${title} (Xatolar ustida ishlash)` : title },
      questions: shown.map(publicQuestion),
      mistaken: mistakenAt(attempt, shown),
    });
  }

  // --- Yaratish ---
  router.post('/', validateBody(createSchema), (req, res) => {
    try {
      const body = req.body as CreateBody;
      const uid = req.user!.uid;
      if (body.scope === 'mistakes') return startMistakes(req, res);
      if (body.scope === 'bundle') return startBundle(req, res);
      const quiz = getQuiz(body.quizId!);
      if (!quiz || !canViewQuiz(quiz, req.user)) {
        return res.status(quiz ? 403 : 404).json({ error: quiz ? "Bu test yopiq." : 'Test topilmadi.' });
      }
      const all = quiz.questions || [];
      if (all.length === 0) return res.status(400).json({ error: "Testda savollar mavjud emas." });

      const mode = body.mode || 'exam';
      let selected = all;
      let title = quiz.title;
      const room = body.roomId && mode === 'exam' ? getRoom(body.roomId) : null;
      if (body.roomId && mode === 'exam' && room?.quiz_id !== quiz.id) return res.status(404).json({ error: 'Xona topilmadi.' });
      // Xonada hammaga bir xil sozlama: odamning o'zi tanlagani hisobga olinmaydi
      const setup: ExamSetup | undefined = room ? roomSetup(room) : setupOf(body);
      if (setup?.pick === 'weak' && mode !== 'retry_wrong' && !mayRetryWrong(req, res)) return;

      if (mode === 'retry_wrong') {
        // Urinish ko'rsatilsa — o'shaning xatolari (javobsizlari bilan), aks holda daftardagi yopilmaganlari
        const prev = body.retryWrongFromAttemptId ? getAttempt(body.retryWrongFromAttemptId) : null;
        // Faqat o'z urinishi va shu test uchun
        if (prev && (prev.user_id !== uid || prev.quiz_id !== quiz.id)) {
          return res.status(403).json({ error: "Bu urinish sizga tegishli emas.", code: 'FORBIDDEN' });
        }
        if (!mayRetryWrong(req, res)) return;

        // Eski urinishlarda question_id yo'q, faqat testdagi indeks bor
        const wrong: any[] = prev ? prev.wrong_questions || [] : listOpenMistakes(getDatabase(), uid, { quizId: quiz.id });
        const chosen = new Set(wrong.map((w) => (w.question_id ? all.find((q) => q.id === w.question_id) : all[w.index])));
        selected = prev ? [...chosen].filter((q): q is (typeof all)[number] => Boolean(q)) : all.filter((q) => chosen.has(q));
        if (selected.length === 0) {
          return res.status(400).json({ error: "Bu test bo'yicha xato javobingiz yo'q.", code: 'NO_WRONG_QUESTIONS' });
        }
        title = `${quiz.title} (Xatolar ustida ishlash)`;
      }

      if (setup && !inRange(selected, setup).length) {
        return res.status(400).json({ error: `Bu oraliqda savol yo'q: testda ${selected.length} ta savol bor.`, code: 'NO_QUESTIONS' });
      }

      // Aralashtirish serverda. Yangi tartib yoki rejim tanlansa, tugallanmagan urinish bekor bo'ladi.
      if (setup?.drill) dropEmptyDrills(uid);
      else if (body.shuffle || body.restart) abandonActiveAttempts(uid, quiz.id);
      if (setup) selected = choose(uid, selected, setup, [quiz.id]);
      const order = buildOrder(selected, body.shuffle ?? isDrawn(setup));
      const limit = quiz.time_limit_minutes || 0;
      const minutes = minutesOf(setup, limit, all.length, order.length);
      // Reytingga faqat to'liq imtihon kiradi: hamma savol, testdagidan ko'p bo'lmagan vaqt
      const partial = Boolean(setup) && (order.length < all.length || (limit > 0 && (!minutes || minutes > limit)));

      const attempt = createAttempt({
        user_id: uid,
        quiz_id: quiz.id,
        mode,
        total: order.length,
        time_limit_minutes: minutes,
        question_order: order,
        partial,
        setup,
        room_id: room?.id,
      });
      track('quiz_start', uid, { quiz: quiz.id, mode, scope: 'quiz', ...(setup && { count: order.length, pick: setup.pick }) });

      const asked = resolveOrder(all, order);
      res.json({
        success: true,
        attempt: {
          id: attempt.id,
          quiz_id: attempt.quiz_id,
          mode: attempt.mode,
          status: attempt.status,
          started_at: attempt.started_at,
          deadline_at: attempt.deadline_at,
          time_left_seconds: timeLeft(attempt),
          total: attempt.total,
          time_limit_minutes: minutes,
          quiz_title: title,
          partial: attempt.partial,
          setup: attempt.setup,
          room_id: attempt.room_id,
        },
        questions: asked.map(publicQuestion),
        mistaken: mistakenAt(attempt, asked),
      });
    } catch (err: any) {
      console.error('Create attempt error:', err);
      res.status(500).json({ error: err.message || 'Urinish yaratishda xatolik' });
    }
  });

  // --- Oraliq saqlash ---
  router.put('/:id/answers', validateBody(answersSchema), (req, res) => {
    try {
      const attempt = loadOwn(req, res);
      if (!attempt) return;
      if (attempt.status !== 'in_progress') return res.status(409).json({ error: 'Urinish allaqachon yakunlangan.', code: 'ALREADY_FINISHED' });
      if (attempt.deadline_at && Date.now() > new Date(attempt.deadline_at).getTime() + FINISH_GRACE_MS) {
        return res.status(409).json({ error: 'Vaqt tugagan.', code: 'EXPIRED' });
      }
      const { answersGiven, timeSpentSeconds } = req.body as z.infer<typeof answersSchema>;
      if (answersGiven.length !== attempt.total) return res.status(400).json({ error: 'Javoblar soni savollar soniga teng bo\'lishi kerak.' });
      updateAttemptAnswers(attempt.id, answersGiven, timeSpentSeconds);
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // --- O'rganish rejimida darhol javob (imtihon rejimida TAQIQLANGAN) ---
  router.post('/:id/answer', validateBody(answerSchema), (req, res) => {
    try {
      const attempt = loadOwn(req, res);
      if (!attempt) return;
      if (attempt.mode !== 'study') {
        return res.status(403).json({ error: "Bu rejimda javob darhol ko'rsatilmaydi.", code: 'FEEDBACK_NOT_ALLOWED' });
      }
      if (attempt.status !== 'in_progress') return res.status(409).json({ error: 'Urinish allaqachon yakunlangan.', code: 'ALREADY_FINISHED' });

      const quiz = getAttemptQuiz(attempt);
      const { questionIndex, chosenOption } = req.body as z.infer<typeof answerSchema>;
      const asked = resolveOrder(quiz?.questions || [], attempt.question_order)[questionIndex];
      if (!asked?.question || chosenOption >= asked.options.length) return res.status(404).json({ error: 'Savol topilmadi.' });

      const updated = [...attempt.answers_given];
      updated[questionIndex] = chosenOption;
      updateAttemptAnswers(attempt.id, updated);
      if (chosenOption !== asked.correct) {
        openMistakes(getDatabase(), attempt.user_id, [{ quiz_id: asked.question.quiz_id!, question_id: String(asked.question.id) }], attempt.started_at);
      }

      res.json({ success: true, ...feedbackFor(asked, chosenOption) });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // --- Yakunlash (idempotent) ---
  router.post('/:id/finish', validateBody(finishSchema), (req, res) => {
    try {
      const attempt = loadOwn(req, res);
      if (!attempt) return;

      // Allaqachon yakunlangan bo'lsa — saqlangan natijani qaytaramiz (XP qayta berilmaydi)
      if (attempt.status !== 'in_progress') {
        return res.json({ success: true, attempt: publicAttempt(attempt), wrong_questions: attempt.wrong_questions || [], gamification: null, alreadyFinished: true });
      }

      const { answersGiven, timeSpentSeconds } = req.body as z.infer<typeof finishSchema>;
      const lateBeyondGrace = Boolean(attempt.deadline_at && Date.now() > new Date(attempt.deadline_at).getTime() + FINISH_GRACE_MS);
      // Grace dan keyin yangi javoblar qabul qilinmaydi — serverda saqlanganlari bilan baholanadi
      const finalAnswers = !lateBeyondGrace && answersGiven && answersGiven.length === attempt.total ? answersGiven : attempt.answers_given;
      const finalTime = typeof timeSpentSeconds === 'number' ? timeSpentSeconds : attempt.time_spent_seconds;

      const result = settle(attempt, finalAnswers, finalTime, lateBeyondGrace ? 'expired' : 'completed');
      if (!result) return res.status(404).json({ error: 'Test savollari topilmadi.' });
      res.json({ success: true, ...result });
    } catch (err: any) {
      console.error('Finish attempt error:', err);
      res.status(500).json({ error: err.message || 'Urinishni yakunlashda xatolik' });
    }
  });

  // --- Natija ---
  router.get('/:id', (req, res) => {
    try {
      const attempt = loadOwn(req, res, true);
      if (!attempt) return;
      const found = getAttemptQuiz(attempt);
      if (!found) return res.json({ success: true, attempt: publicAttempt(attempt), quiz: null });
      const { user_id: _author, bundle_id: _file, expires_at, ...quiz } = found;
      const asked = resolveOrder(quiz.questions || [], attempt.question_order);

      // Tugamagan urinishda to'g'ri javob ko'rsatilmaydi (S10)
      if (attempt.status === 'in_progress') {
        return res.json({
          success: true,
          attempt: publicAttempt(attempt),
          quiz: { ...quiz, questions: asked.map(publicQuestion) },
          feedback: studyFeedback(attempt, found),
          mistaken: mistakenAt(attempt, asked),
        });
      }
      // Tugagan urinish: savol va variantlar talaba ko'rgan tartibda. Keyin o'chirilgan savol javobi bilan birga tushib qoladi.
      const kept = asked.map((a, i) => ({ a, answer: attempt.answers_given[i] ?? -1 })).filter((x) => x.a.question);
      res.json({
        success: true,
        attempt: { ...publicAttempt(attempt), answers_given: kept.map((x) => x.answer) },
        room: roomOfAttempt(attempt),
        /** Shu urinishda to'lgan kataklar va olingan muhrlar */
        filled: filledIn(attempt.user_id, attempt.id),
        seals: sealsOf(attempt.id, attempt.user_id),
        quiz: {
          ...quiz,
          // Birovning testida uning chipta raqami sizniki bilan chalkashadi
          ticket: attempt.scope !== 'mistakes' && _author === attempt.user_id ? found.ticket_no ?? null : null,
          // Saqlashga joy yetmagan testni egasiga eslatamiz
          ...(expires_at && _author === attempt.user_id && found.status !== 'deleted' && { expires_at }),
          questions: kept.map(({ a }) => ({ ...a.question, options: a.options, correctAnswer: a.correct, position: a.index + 1, ...shownImages(a) })),
        },
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
}
