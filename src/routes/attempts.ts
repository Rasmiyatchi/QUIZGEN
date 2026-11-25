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
 */
import crypto from 'crypto';
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.ts';
import { validateBody } from '../lib/validate.ts';
import { canViewQuiz, isAdminActor } from '../lib/access.ts';
import { escapeHtml } from '../lib/security.ts';
import {
  getQuiz,
  getAttempt,
  getUserAttempts,
  createAttempt,
  getActiveAttempt,
  updateAttemptAnswers,
  finishAttempt,
  saveAttempt,
  updateUserGamification,
  abandonActiveAttempts,
  type AttemptRecord,
  type QuizRecord,
} from '../lib/db.ts';
import { sendTelegramMessage } from '../services/telegram-bot.ts';

/** Muddat tugagandan keyin ham oxirgi javoblarni qabul qilish uchun qo'shimcha vaqt */
export const FINISH_GRACE_MS = 30_000;

export interface GradeResult {
  score: number;
  total: number;
  percentage: number;
  wrong: any[];
  answers: number[];
}

/** Berilgan javoblarni serverdagi haqiqiy javoblar bilan solishtiradi. order[i] — i-savolning test ichidagi indeksi. */
export function gradeAnswers(quiz: QuizRecord, order: number[] | undefined, given: (number | null | undefined)[]): GradeResult {
  const questions = quiz.questions || [];
  const idxList = order && order.length ? order : questions.map((_, i) => i);
  let score = 0;
  const wrong: any[] = [];
  const answers: number[] = [];
  idxList.forEach((qi, i) => {
    const q = questions[qi];
    const raw = given[i];
    const choice = typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw < (q?.options.length ?? 0) ? raw : -1;
    answers.push(choice);
    if (!q) return;
    if (choice === q.correctAnswer) score++;
    else {
      wrong.push({
        index: qi,
        question: q.question,
        options: q.options,
        userAnswer: choice,
        correctAnswer: q.correctAnswer,
        explanation: q.explanation,
      });
    }
  });
  const total = idxList.length;
  return { score, total, percentage: total > 0 ? Math.round((score / total) * 100) : 0, wrong, answers };
}

function hideAnswers(q: any, i: number) {
  return { id: q.id, quiz_id: q.quiz_id, question: q.question, options: q.options, order_num: i };
}

const createSchema = z.object({
  quizId: z.string().min(1).max(100),
  mode: z.enum(['exam', 'study', 'retry_wrong']).optional(),
  retryWrongFromAttemptId: z.string().max(100).optional(),
  shuffle: z.boolean().optional(),
  // Eski format: offline fallback uchun to'liq javoblar bilan bir yo'la yakunlash
  answersGiven: z.array(z.number().int().min(-1).max(9).nullable()).max(2000).optional(),
  timeSpentSeconds: z.number().int().min(0).max(86400).optional(),
});

const answersSchema = z.object({
  answersGiven: z.array(z.number().int().min(-1).max(9).nullable()).max(2000),
  timeSpentSeconds: z.number().int().min(0).max(86400).optional(),
});

const answerSchema = z.object({
  questionIndex: z.number().int().min(0).max(1999),
  chosenOption: z.number().int().min(0).max(9),
});

const finishSchema = z.object({
  answersGiven: z.array(z.number().int().min(-1).max(9).nullable()).max(2000).optional(),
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
  const quiz = getQuiz(attempt.quiz_id);
  if (!quiz) return null;
  const g = gradeAnswers(quiz, attempt.question_order, answers);
  const completed = finishAttempt(attempt.id, {
    score: g.score,
    total: g.total,
    percentage: g.percentage,
    time_spent_seconds: timeSpent,
    answers_given: g.answers,
    wrong_questions: g.wrong,
    status,
  });

  let gamification = null;
  const uid = attempt.user_id;
  if (!uid.startsWith('demo_')) {
    const xp = 15 + g.score * 5 + (g.percentage >= 80 ? 15 : 0) + (g.percentage === 100 ? 30 : 0);
    gamification = updateUserGamification(uid, xp);
  }
  if (notify && botToken && !uid.startsWith('demo_')) {
    const mins = Math.floor(timeSpent / 60);
    const secs = timeSpent % 60;
    sendTelegramMessage(
      botToken,
      uid,
      `📊 <b>Test yakunlandi!</b>\n\n📖 <b>Test:</b> ${escapeHtml(quiz.title || 'Test')}\n` +
        `🎯 <b>Natija:</b> ${g.score} / ${g.total} (${g.percentage}%)\n⏱ <b>Vaqt:</b> ${mins}m ${secs}s\n\n` +
        `${g.percentage >= 60 ? '🎉 Ajoyib natija!' : "📚 Xatolar ustida ishlab, qayta urinib ko'ring."}`
    ).catch(() => {});
  }
  return { attempt: completed, wrong_questions: g.wrong, gamification, grade: g };
}

function shuffled<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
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

  // --- Faol urinish (davom ettirish) — '/:id' dan oldin ---
  router.get('/active/:quizId', (req, res) => {
    try {
      const active = getActiveAttempt(req.user!.uid, req.params.quizId);
      if (!active) return res.json({ success: true, hasActive: false });

      const quiz = getQuiz(active.quiz_id);
      if (!quiz) return res.json({ success: true, hasActive: false });

      // Muddat + grace o'tgan bo'lsa, oraliq javoblar bilan baholab yopamiz (javoblar yo'qolmaydi)
      if (active.deadline_at && Date.now() > new Date(active.deadline_at).getTime() + FINISH_GRACE_MS) {
        const result = settle(active, active.answers_given, active.time_spent_seconds, 'expired');
        return res.json({ success: true, hasActive: false, expiredAttempt: result?.attempt, message: 'Avvalgi urinish vaqti tugagan va saqlangan javoblar bilan baholandi.' });
      }

      const order = active.question_order && active.question_order.length ? active.question_order : (quiz.questions || []).map((_, i) => i);
      const questions = order.map((qi, i) => hideAnswers(quiz.questions![qi], i));
      res.json({ success: true, hasActive: true, attempt: active, questions });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // --- Yaratish ---
  router.post('/', validateBody(createSchema), (req, res) => {
    try {
      const body = req.body as z.infer<typeof createSchema>;
      const uid = req.user!.uid;
      const quiz = getQuiz(body.quizId);
      if (!quiz || !canViewQuiz(quiz, req.user)) {
        return res.status(quiz ? 403 : 404).json({ error: quiz ? "Bu test yopiq." : 'Test topilmadi.' });
      }
      const all = quiz.questions || [];
      if (all.length === 0) return res.status(400).json({ error: "Testda savollar mavjud emas." });

      // Eski format: darhol yakunlangan urinish sifatida saqlash (faqat egasi nomiga, server baholaydi)
      if (body.answersGiven) {
        const g = gradeAnswers(quiz, undefined, body.answersGiven);
        const attempt = saveAttempt({
          id: undefined as any,
          user_id: uid,
          quiz_id: quiz.id,
          mode: body.mode === 'study' ? 'study' : 'exam',
          status: 'completed',
          score: g.score,
          total: g.total,
          percentage: g.percentage,
          time_spent_seconds: body.timeSpentSeconds || 0,
          answers_given: g.answers,
          wrong_questions: g.wrong,
        });
        const xp = 15 + g.score * 5 + (g.percentage >= 80 ? 15 : 0) + (g.percentage === 100 ? 30 : 0);
        const gamification = uid.startsWith('demo_') ? null : updateUserGamification(uid, xp);
        return res.json({ success: true, attempt, gamification });
      }

      const mode = body.mode || 'exam';
      let order = all.map((_, i) => i);
      let title = quiz.title;

      if (mode === 'retry_wrong') {
        const prev = body.retryWrongFromAttemptId
          ? getAttempt(body.retryWrongFromAttemptId)
          : getUserAttempts(uid).find((a) => a.quiz_id === quiz.id && a.wrong_questions && a.wrong_questions.length > 0) || null;
        // Faqat o'z urinishi va shu test uchun
        if (prev && (prev.user_id !== uid || prev.quiz_id !== quiz.id)) {
          return res.status(403).json({ error: "Bu urinish sizga tegishli emas.", code: 'FORBIDDEN' });
        }
        const wrongIdx = (prev?.wrong_questions || []).map((w: any) => w.index).filter((i: any) => Number.isInteger(i) && i >= 0 && i < all.length);
        if (wrongIdx.length > 0) {
          order = wrongIdx;
          title = `${quiz.title} (Xatolar ustida ishlash)`;
        }
      }

      if (body.shuffle) {
        // Aralashtirish serverda: tugallanmagan urinish bekor qilinadi, savollar tartibi yangi tasodifiy
        abandonActiveAttempts(uid, quiz.id);
        order = shuffled(order);
      }

      const attempt = createAttempt({
        user_id: uid,
        quiz_id: quiz.id,
        mode,
        total: order.length,
        time_limit_minutes: quiz.time_limit_minutes || 0,
        question_order: order,
      });

      res.json({
        success: true,
        attempt: {
          id: attempt.id,
          quiz_id: attempt.quiz_id,
          mode: attempt.mode,
          status: attempt.status,
          started_at: attempt.started_at,
          deadline_at: attempt.deadline_at,
          total: attempt.total,
          time_limit_minutes: quiz.time_limit_minutes || 0,
          quiz_title: title,
        },
        questions: order.map((qi, i) => hideAnswers(all[qi], i)),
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

      const quiz = getQuiz(attempt.quiz_id);
      const { questionIndex, chosenOption } = req.body as z.infer<typeof answerSchema>;
      const order = attempt.question_order && attempt.question_order.length ? attempt.question_order : (quiz?.questions || []).map((_, i) => i);
      const q = quiz?.questions?.[order[questionIndex]];
      if (!quiz || !q || chosenOption >= q.options.length) return res.status(404).json({ error: 'Savol topilmadi.' });

      const updated = [...attempt.answers_given];
      updated[questionIndex] = chosenOption;
      updateAttemptAnswers(attempt.id, updated);

      const isCorrect = q.correctAnswer === chosenOption;
      res.json({
        success: true,
        isCorrect,
        correctAnswer: q.correctAnswer,
        explanation: q.explanation || (isCorrect ? "To'g'ri javob!" : "Noto'g'ri javob."),
      });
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
        return res.json({ success: true, attempt, wrong_questions: attempt.wrong_questions || [], gamification: null, alreadyFinished: true });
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
      const quiz = getQuiz(attempt.quiz_id);
      if (!quiz) return res.json({ success: true, attempt, quiz: null });

      // Tugamagan urinishda to'g'ri javob ko'rsatilmaydi (S10)
      if (attempt.status === 'in_progress') {
        const order = attempt.question_order && attempt.question_order.length ? attempt.question_order : (quiz.questions || []).map((_, i) => i);
        return res.json({
          success: true,
          attempt,
          quiz: { ...quiz, questions: order.map((qi, i) => hideAnswers(quiz.questions![qi], i)) },
        });
      }
      // Tugagan urinish: savollar urinishdagi tartibda (answers_given indekslariga mos)
      const order = attempt.question_order && attempt.question_order.length ? attempt.question_order : (quiz.questions || []).map((_, i) => i);
      res.json({ success: true, attempt, quiz: { ...quiz, questions: order.map((qi) => quiz.questions![qi]).filter(Boolean) } });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
}
