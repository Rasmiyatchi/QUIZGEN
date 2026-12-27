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
 *  - Aralash urinish (scope = 'mistakes'): savollar bir nechta testdan. Testni doim getAttemptQuiz() beradi.
 */
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.ts';
import { validateBody } from '../lib/validate.ts';
import { canViewQuiz, isAdminActor } from '../lib/access.ts';
import { escapeHtml } from '../lib/security.ts';
import { requireFeature, inTransaction } from '../lib/entitlements.ts';
import { MAX_QUESTIONS_CEILING } from '../lib/plan-defaults.ts';
import { openMistakes, resolveMistakes, listOpenMistakes, MISTAKES_PER_SESSION, type MistakeKey } from '../lib/mistakes.ts';
import { buildOrder, publicQuestion, resolveOrder, type QuestionOrder } from '../lib/question-order.ts';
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
  MISTAKES_TITLE,
  type AttemptRecord,
  type QuizRecord,
} from '../lib/db.ts';
import { track } from '../lib/events.ts';
import { recordRoomResult, roomOfQuiz } from '../lib/rooms.ts';
import { refreshRooms } from '../services/room-board.ts';
import { sendTelegramMessage } from '../services/telegram-bot.ts';
import { percentText } from '../../shared/percent.ts';

/** Muddat tugagandan keyin ham oxirgi javoblarni qabul qilish uchun qo'shimcha vaqt */
export const FINISH_GRACE_MS = 30_000;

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
  resolveOrder(quiz.questions || [], order).forEach(({ index, question, options, correct }, i) => {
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
  const open = new Set(listOpenMistakes(getDatabase(), attempt.user_id, { quizId: attempt.quiz_id }).map((m) => m.question_id));
  return asked.flatMap((a, i) => (a.question && open.has(String(a.question.id)) && !((attempt.answers_given[i] ?? -1) >= 0) ? [i] : []));
}

function feedbackFor(a: ReturnType<typeof resolveOrder>[number], chosen: number) {
  const isCorrect = a.correct === chosen;
  return { isCorrect, correctAnswer: a.correct, explanation: a.question?.explanation || (isCorrect ? "To'g'ri javob!" : "Noto'g'ri javob.") };
}

const createSchema = z.object({
  /** scope = 'mistakes' da kerak emas */
  quizId: z.string().min(1).max(100).optional(),
  scope: z.enum(['quiz', 'mistakes']).optional(),
  mode: z.enum(['exam', 'study', 'retry_wrong']).optional(),
  retryWrongFromAttemptId: z.string().max(100).optional(),
  /** scope = 'mistakes': kunlik eslatmadagi 10 ta savol kabi qisqa mashq */
  limit: z.number().int().min(1).max(MISTAKES_PER_SESSION).optional(),
  shuffle: z.boolean().optional(),
  /** Tugallanmagan urinish o'rniga yangisini boshlash (rejim almashtirilganda) */
  restart: z.boolean().optional(),
}).refine((b) => b.scope === 'mistakes' || b.quizId, { message: 'Test tanlanmagan.', path: ['quizId'] });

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
    const xp = 15 + g.score * 5 + (g.percentage >= 80 ? 15 : 0) + (g.percentage === 100 ? 30 : 0);
    return { completed, rooms: completed ? recordRoomResult(completed) : [], gamification: uid.startsWith('demo_') ? null : updateUserGamification(uid, xp) };
  });
  refreshRooms(botToken, rooms);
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

/** Yakunlangan urinishdan "Xatolarim" daftarini yangilaydi: xato javoblar ochiladi, xatolar mashqida to'g'ri topilgani yopiladi. */
function noteMistakes(attempt: AttemptRecord, quiz: QuizRecord, answers: number[]) {
  const wrong: MistakeKey[] = [];
  const right: MistakeKey[] = [];
  resolveOrder(quiz.questions || [], attempt.question_order).forEach(({ question, correct }, i) => {
    if (!question || answers[i] < 0) return;
    (answers[i] === correct ? right : wrong).push({ quiz_id: question.quiz_id!, question_id: String(question.id) });
  });
  openMistakes(getDatabase(), attempt.user_id, wrong, attempt.mode === 'study' ? attempt.started_at : null);
  if (attempt.mode === 'retry_wrong') resolveMistakes(getDatabase(), attempt.user_id, right);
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

  // --- Faol urinish (davom ettirish) — '/:id' dan oldin. quizId o'rnida 'mistakes' — aralash "Xatolarim" urinishi ---
  router.get('/active/:quizId', (req, res) => {
    try {
      const active = getActiveAttempt(req.user!.uid, req.params.quizId === 'mistakes' ? null : req.params.quizId);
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

  // --- Yaratish ---
  router.post('/', validateBody(createSchema), (req, res) => {
    try {
      const body = req.body as z.infer<typeof createSchema>;
      const uid = req.user!.uid;
      if (body.scope === 'mistakes') return startMistakes(req, res);
      const quiz = getQuiz(body.quizId!);
      if (!quiz || !canViewQuiz(quiz, req.user)) {
        return res.status(quiz ? 403 : 404).json({ error: quiz ? "Bu test yopiq." : 'Test topilmadi.' });
      }
      const all = quiz.questions || [];
      if (all.length === 0) return res.status(400).json({ error: "Testda savollar mavjud emas." });

      const mode = body.mode || 'exam';
      let selected = all;
      let title = quiz.title;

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

      // Aralashtirish serverda. Yangi tartib yoki rejim tanlansa, tugallanmagan urinish bekor bo'ladi.
      if (body.shuffle || body.restart) abandonActiveAttempts(uid, quiz.id);
      const order = buildOrder(selected, body.shuffle);

      const attempt = createAttempt({
        user_id: uid,
        quiz_id: quiz.id,
        mode,
        total: order.length,
        time_limit_minutes: quiz.time_limit_minutes || 0,
        question_order: order,
      });
      track('quiz_start', uid, { quiz: quiz.id, mode, scope: 'quiz' });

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
          time_limit_minutes: quiz.time_limit_minutes || 0,
          quiz_title: title,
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
      const { user_id: _author, ...quiz } = found;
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
        room: attempt.scope === 'quiz' && attempt.mode === 'exam' ? roomOfQuiz(attempt.user_id, attempt.quiz_id) : null,
        quiz: {
          ...quiz,
          // Birovning testida uning chipta raqami sizniki bilan chalkashadi
          ticket: attempt.scope !== 'mistakes' && _author === attempt.user_id ? found.ticket_no : null,
          questions: kept.map(({ a }) => ({ ...a.question, options: a.options, correctAnswer: a.correct, position: a.index + 1 })),
        },
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
}
