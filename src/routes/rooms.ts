/**
 * v5/F8.1 — Guruh xonasi. Xonani guruhda bot ochadi (/start quiz_<id>), bu yerda unga kiriladi va reyting ko'rinadi.
 * Xona raqami havolaning o'zida: kimda havola bo'lsa, o'sha kiradi. Guruh raqami va odamlarning Telegram ID si javobga chiqmaydi.
 *
 * v6/F5 — Muddat, tahlil, Excel va "Xatolardan yangi test" faqat xonani ochgan odamga (adminga ham emas). Kim nima deb javob bergani unga ham
 * ko'rinmaydi. Tahlil tarifdagi songacha yechilgan xonada ochiq (room_analysis_people), muddat hammaga bepul.
 */
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.ts';
import { canViewQuiz } from '../lib/access.ts';
import { getQuiz, getQuizCard } from '../lib/db.ts';
import { roomAnalysisLock } from '../lib/entitlements.ts';
import { track } from '../lib/events.ts';
import { runningExam } from '../lib/notes.ts';
import {
  firstExam, getRoom, hardestQuestion, isClosed, isMember, joinRoom, listRooms, roomPending, roomPlace, roomSetup, roomSheet, roomTop, roomTotals, setDeadline, type RoomRecord,
} from '../lib/rooms.ts';
import { hardestQuestions, MIN_OTHERS } from '../lib/room-analysis.ts';
import { getGroupGoal } from '../lib/progress.ts';
import { validateBody } from '../lib/validate.ts';
import { contentDisposition, fileBase, sheetXlsx, XLSX_TYPE } from '../services/export.ts';
import { QuizCreationService } from '../services/quiz-creation.service.ts';
import { refreshRooms } from '../services/room-board.ts';
import { sendTelegramFile } from '../services/telegram-bot.ts';
import { underOne } from '../../shared/percent.ts';
import { DAY_MS, momentText } from '../../shared/tashkent.ts';

/** Sahifada ko'rinadigan o'rinlar */
const PAGE_TOP = 50;
const NOT_FOUND = { error: 'Xona topilmadi.' };
const deadlineSchema = z.object({ closesAt: z.union([z.literal('now'), z.number().int(), z.null()]) });
const free: RequestHandler = (_req, _res, next) => next();

/** Natijalar jadvali: reyting, keyin kechikkan, tugatmagan va boshlamaganlar */
function sheetOf(room: RoomRecord): (string | number)[][] {
  const spent = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const pending = roomPending(room);
  return [
    ['№', 'Ism', 'Natija, %', "To'g'ri javob", 'Savollar', 'Sarflangan vaqt', 'Tugatgan payti', 'Holati'],
    ...roomSheet(room.id).map((r) => [r.place, r.name, r.percentage, r.score, r.total, spent(r.seconds), momentText(r.completed_at), 'Reytingda']),
    ...pending.filter((p) => p.late).map((p) => ['', p.name, p.late!.percentage, p.late!.score, p.total, spent(p.late!.seconds), momentText(p.late!.completed_at), 'Muddatdan keyin tugatgan']),
    ...pending.filter((p) => !p.late).map((p) => ['', p.name, '', '', p.total || '', '', '', p.started_at ? 'Tugatmagan' : 'Boshlamagan']),
  ];
}

export function createRoomsRouter({ botToken, analysisLimiter = free }: { botToken: string; analysisLimiter?: RequestHandler }): Router {
  const router = Router();
  router.use(requireAuth);

  const view = (room: RoomRecord, uid: string) => {
    const quiz = getQuizCard(room.quiz_id);
    const { top, people } = roomTop(room.id, PAGE_TOP);
    const earlier = firstExam(uid, room);
    const all = quiz?.total_questions ?? 0;
    return {
      id: room.id,
      quizId: room.quiz_id,
      title: quiz?.title ?? "O'chirilgan test",
      total: Math.min(room.count ?? all, all),
      /** Faqat o'z sozlamasi bilan ochilgan xonada: savollar shuncha savoldan tasodifiy tushadi */
      ...(room.count && room.count < all && { outOf: all }),
      /** Reytingga faqat shu xonada boshlangan imtihon kiradi */
      own: Boolean(roomSetup(room)),
      minutes: room.minutes ?? quiz?.time_limit_minutes ?? 0,
      /** Xonani so'rovchi ochgan */
      owner: room.created_by === uid,
      /** Natijani ko'radigan egasi bor. Guruhning yashirin admini ochgan xonada u yo'q */
      watched: Boolean(room.created_by && room.created_by !== uid),
      closesAt: room.closes_at,
      closed: isClosed(room),
      /** Xonaga kirgan, natijasi hali yo'q bo'lsa ham */
      member: isMember(room.id, uid),
      open: Boolean(quiz && canViewQuiz(quiz, { uid }) && quiz.total_questions),
      people,
      top: top.map(({ userId, ...p }) => ({ ...p, isMe: userId === uid })),
      me: roomPlace(room.id, uid),
      hardest: hardestQuestion(room),
      /** Umumiy maqsad: xonadagi hamma to'ldirgan kataklar */
      goal: getGroupGoal(room.id, uid),
      /** Xonaga kirmagan odamning avvalgi birinchi natijasi: kirsa shu yoziladi */
      earlier: earlier?.percentage ?? null,
      ...(earlier && underOne(earlier.percentage, earlier.score).underOne && { earlierUnderOne: true }),
    };
  };

  router.get('/', (req, res) => res.json({ success: true, rooms: listRooms(req.user!.uid) }));

  router.get('/:id', (req, res) => {
    const room = getRoom(req.params.id);
    if (!room) return res.status(404).json(NOT_FOUND);
    res.json({ success: true, room: view(room, req.user!.uid) });
  });

  router.post('/:id/join', (req, res) => {
    const uid = req.user!.uid;
    const room = getRoom(req.params.id);
    if (!room) return res.status(404).json(NOT_FOUND);
    const quiz = getQuizCard(room.quiz_id);
    if (!quiz || !canViewQuiz(quiz, req.user)) return res.status(403).json({ error: "Test yopilgan, xonaga kirib bo'lmaydi.", code: 'FORBIDDEN' });
    if (isClosed(room) && !isMember(room.id, uid)) return res.status(409).json({ error: "Xona yopilgan, reytingga yangi natija qo'shilmaydi.", code: 'ROOM_CLOSED' });
    const { joined, counted } = joinRoom(room, uid);
    if (joined) track('room_join', uid, { room: room.id });
    if (counted) refreshRooms(botToken, [room.id]);
    res.json({ success: true, room: view(room, uid) });
  });

  // ---------- Xonani ochgan odam uchun (v6/F5) ----------

  const ownRoom = (req: any, res: any): RoomRecord | null => {
    const room = getRoom(req.params.id);
    if (!room) res.status(404).json(NOT_FOUND);
    else if (room.created_by !== req.user.uid) res.status(403).json({ error: 'Buni faqat xonani ochgan odam qila oladi.', code: 'FORBIDDEN' });
    else return room;
    return null;
  };
  /** O'z xonasi va tarifi yetadi */
  const analysed = (req: any, res: any) => {
    const room = ownRoom(req, res);
    if (!room) return null;
    const totals = roomTotals(room);
    const lock = roomAnalysisLock(req.user.uid, totals.solved);
    if (lock) return void res.status(402).json(lock);
    return { room, totals };
  };
  /** Savollar tahlili yopiq bo'lsa sababi: javoblar oshkor bo'lib qolmasin */
  const hiddenFor = (req: any, quiz: ReturnType<typeof getQuiz>, others: number): 'closed' | 'running' | 'few' | null => {
    if (!quiz || !canViewQuiz(quiz, req.user)) return 'closed';
    const running = runningExam(req.user.uid);
    if (quiz.questions!.some(running)) return 'running';
    return others < MIN_OTHERS ? 'few' : null;
  };

  /** closesAt: millisekund, 'now' — hozir yopiladi, null — muddat olib tashlanadi */
  router.put('/:id/deadline', validateBody(deadlineSchema), (req, res) => {
    const room = ownRoom(req, res);
    if (!room) return;
    const now = Date.now();
    const { closesAt } = req.body as z.infer<typeof deadlineSchema>;
    const at = closesAt === 'now' ? now : closesAt;
    if (at !== null && at < now) return res.status(400).json({ error: "Muddat hozirgi vaqtdan keyin bo'lsin." });
    if (at !== null && at > now + 366 * DAY_MS) return res.status(400).json({ error: 'Muddat bir yildan uzoq bo\'lmasin.' });
    const saved = setDeadline(room.id, at);
    refreshRooms(botToken, [room.id]);
    res.json({ success: true, room: view(saved, req.user!.uid) });
  });

  router.get('/:id/analysis', analysisLimiter, async (req, res) => {
    try {
      const own = analysed(req, res);
      if (!own) return;
      const { room, totals } = own;
      const quiz = getQuiz(room.quiz_id);
      const hidden = hiddenFor(req, quiz, totals.others);
      const pending = roomPending(room);
      res.json({
        success: true,
        analysis: {
          people: totals.people, solved: totals.solved, average: totals.average,
          unfinished: pending.filter((p) => p.started_at && !p.late).map((p) => ({ name: p.name, startedAt: p.started_at, answered: p.answered, total: p.total })),
          late: pending.filter((p) => p.late).map((p) => ({ name: p.name, percentage: p.late!.percentage, finishedAt: p.late!.completed_at })),
          notStarted: pending.filter((p) => !p.started_at).length,
          questions: hidden ? [] : (await hardestQuestions(room, quiz!.questions!)).map(({ source: _own, ...q }) => q),
          ...(hidden && { hidden, needed: MIN_OTHERS }),
        },
      });
    } catch (err: any) {
      console.error('[Xona tahlili]', err);
      res.status(500).json({ error: "Tahlilni tuzib bo'lmadi. Birozdan keyin qayta urinib ko'ring." });
    }
  });

  const workbook = async (room: RoomRecord) => {
    const title = getQuizCard(room.quiz_id)?.title ?? 'Xona';
    return { title, name: `${title}, natijalar`, body: await sheetXlsx('Natijalar', sheetOf(room)) };
  };
  router.get('/:id/results.xlsx', analysisLimiter, async (req, res) => {
    try {
      const own = analysed(req, res);
      if (!own) return;
      const { name, body } = await workbook(own.room);
      res.setHeader('Content-Type', XLSX_TYPE);
      res.setHeader('Content-Disposition', contentDisposition(name, 'xlsx'));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(body);
    } catch (err: any) {
      console.error('[Xona Excel]', err);
      res.status(500).json({ error: "Faylni tayyorlab bo'lmadi. Birozdan keyin qayta urinib ko'ring." });
    }
  });
  /** Telegram ichida fayl yuklab olish hamma telefonda ham ishlamaydi: o'sha fayl bot bilan shaxsiy chatga boradi */
  router.post('/:id/results.xlsx', analysisLimiter, async (req, res) => {
    try {
      const own = analysed(req, res);
      if (!own) return;
      const { title, name, body } = await workbook(own.room);
      const sent = await sendTelegramFile(botToken, req.user!.uid, { name: `${fileBase(name)}.xlsx`, body, type: XLSX_TYPE }, `${title}: xona natijalari`.slice(0, 1000));
      if (!sent) return res.status(502).json({ error: "Bot sizga fayl yubora olmadi. Botni oching, /start bosing va qayta urinib ko'ring.", code: 'BOT_BLOCKED' });
      res.json({ success: true });
    } catch (err: any) {
      console.error('[Xona Excel]', err);
      res.status(500).json({ error: "Faylni tayyorlab bo'lmadi. Birozdan keyin qayta urinib ko'ring." });
    }
  });

  /** Eng qiyin savollardan yangi test: havola bilan ochiladi, egasi — xonani ochgan odam */
  router.post('/:id/hardest-quiz', analysisLimiter, async (req, res) => {
    try {
      const own = analysed(req, res);
      if (!own) return;
      const { room, totals } = own;
      const quiz = getQuiz(room.quiz_id);
      const hidden = hiddenFor(req, quiz, totals.others);
      const hard = hidden ? [] : await hardestQuestions(room, quiz!.questions!);
      if (hidden || !hard.length) {
        const why = { closed: "Test yopilgan yoki o'chirilgan.", running: 'Avval shu testdan boshlagan imtihoningizni yakunlang.', few: `O'zingizdan boshqa kamida ${MIN_OTHERS} kishi yechgan bo'lsin.` };
        return res.status(hidden === 'running' ? 403 : 409).json({ error: hidden ? why[hidden] : 'Xato qilingan savol yo\'q.', code: hidden === 'running' ? 'EXAM_RUNNING' : 'NO_QUESTIONS' });
      }
      const made = QuizCreationService.publish({
        userId: req.user!.uid,
        title: `${quiz!.title.slice(0, 160)}: eng qiyin ${hard.length} savol`,
        category: quiz!.category,
        timeLimitMinutes: 'auto',
        visibility: 'unlisted',
        sourceType: 'manual',
        questions: hard.map(({ source: q }) => ({ question: q.question, options: q.options, correctAnswer: q.correctAnswer, explanation: q.explanation, images: q.images, optionImages: q.optionImages })),
      });
      if (!made.success) return res.status(made.quizLimit ? 402 : 400).json({ error: made.message, ...(made.quizLimit && { code: 'QUIZ_LIMIT_EXCEEDED', paywall: true }) });
      res.json({ success: true, quiz: { id: made.quiz!.id, title: made.quiz!.title, total: made.quiz!.total_questions } });
    } catch (err: any) {
      console.error('[Xonadan yangi test]', err);
      res.status(500).json({ error: "Testni tuzib bo'lmadi. Birozdan keyin qayta urinib ko'ring." });
    }
  });

  return router;
}
