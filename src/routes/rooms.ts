/**
 * v5/F8.1 — Guruh xonasi. Xonani guruhda bot ochadi (/start quiz_<id>), bu yerda unga kiriladi va reyting ko'rinadi.
 * Xona raqami havolaning o'zida: kimda havola bo'lsa, o'sha kiradi. Guruh raqami va odamlarning Telegram ID si javobga chiqmaydi.
 */
import { Router } from 'express';
import { requireAuth } from '../middleware/auth.ts';
import { canViewQuiz } from '../lib/access.ts';
import { getQuizCard } from '../lib/db.ts';
import { track } from '../lib/events.ts';
import { firstExam, getRoom, hardestQuestion, joinRoom, listRooms, roomPlace, roomSetup, roomTop, type RoomRecord } from '../lib/rooms.ts';
import { getGroupGoal } from '../lib/progress.ts';
import { refreshRooms } from '../services/room-board.ts';
import { underOne } from '../../shared/percent.ts';

/** Sahifada ko'rinadigan o'rinlar */
const PAGE_TOP = 50;

export function createRoomsRouter({ botToken }: { botToken: string }): Router {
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
    if (!room) return res.status(404).json({ error: 'Xona topilmadi.' });
    res.json({ success: true, room: view(room, req.user!.uid) });
  });

  router.post('/:id/join', (req, res) => {
    const uid = req.user!.uid;
    const room = getRoom(req.params.id);
    if (!room) return res.status(404).json({ error: 'Xona topilmadi.' });
    const quiz = getQuizCard(room.quiz_id);
    if (!quiz || !canViewQuiz(quiz, req.user)) return res.status(403).json({ error: "Test yopilgan, xonaga kirib bo'lmaydi.", code: 'FORBIDDEN' });
    const { joined, counted } = joinRoom(room, uid);
    if (joined) track('room_join', uid, { room: room.id });
    if (counted) refreshRooms(botToken, [room.id]);
    res.json({ success: true, room: view(room, uid) });
  });

  return router;
}
