/**
 * v6/F3 — savol ostidagi yordam: "Javob xato", talaba izohi va AI izohi.
 *
 * Har yo'l avval openQuestion() dan o'tadi: imtihon tugamagan bo'lsa 403, hech narsa o'qilmaydi va AI chaqirilmaydi.
 * Variant raqami klientga ham, klientdan ham talaba ko'rgan tartibda yuradi (urinishdagi aralashtirish).
 */
import { Router, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.ts';
import { validateBody } from '../lib/validate.ts';
import { getAttempt, getAttemptQuiz, type AttemptRecord } from '../lib/db.ts';
import { deleteNote, getNote, marksOf, markWrong, notesOf, notesOfOne, openQuestion, ownsQuestion, quizFlags, reportNote, runningExam, saveNote, unmarkWrong, voteNote, type Locked } from '../lib/notes.ts';
import { optionPerm } from '../lib/question-order.ts';
import { isExplainEnabled } from '../lib/settings.ts';
import { serverError } from '../lib/error-report.ts';
import { canExplain, explainQuestion } from '../services/explain.ts';
import { tellWrongAnswers } from '../services/wrong-answers.ts';
import { cleanNote, NOTE_REASONS, noteProblem, type NoteReason } from '../../shared/notes.ts';

const LOCKED: Record<Locked, [number, string, string]> = {
  not_found: [404, 'NOT_FOUND', 'Savol topilmadi.'],
  running: [403, 'EXAM_RUNNING', "Bu savol siz hali yakunlamagan imtihonda bor. Izohlar imtihon yakunlangach ochiladi."],
  closed: [403, 'NOT_SOLVED', "Izohlar savolni yechib bo'lgach ochiladi."],
};
const locked = (res: Response, why: Locked) => { const [status, code, error] = LOCKED[why]; res.status(status).json({ error, code }); };

const noteSchema = z.object({ text: z.string().max(2000) });
const voteSchema = z.object({ useful: z.boolean() });
const complaintSchema = z.object({ reason: z.enum(NOTE_REASONS.map(([id]) => id) as [NoteReason, ...NoteReason[]]) });
/** option: talaba ko'rgan tartibda; null — to'g'ri javob variantlar orasida yo'q */
const wrongSchema = z.object({ attemptId: z.string().min(1).max(100), option: z.number().int().min(0).max(5).nullable() });

export function createNotesRouter(opts: { botToken: string; writeLimiter: RequestHandler; explainLimiter: RequestHandler }): Router {
  const router = Router();
  router.use(requireAuth);
  const uidOf = (req: any): string => req.user.uid;

  /** O'zining yakunlangan urinishi. Tugamaganida 403: savollar javobi hali yopiq. */
  const ownResult = (req: any, res: Response, id: string): AttemptRecord | null => {
    const attempt = getAttempt(id);
    if (!attempt) { res.status(404).json({ error: 'Urinish topilmadi.' }); return null; }
    if (attempt.user_id !== uidOf(req)) { res.status(403).json({ error: 'Bu urinish sizga tegishli emas.', code: 'FORBIDDEN' }); return null; }
    if (attempt.status === 'in_progress') { locked(res, 'running'); return null; }
    return attempt;
  };

  /** Natija sahifasi uchun: har savolda eng foydali bitta izoh, o'z izohi va o'z belgisi. Hech narsasi yo'q savol javobga kirmaydi. */
  router.get('/notes', (req, res) => {
    const attempt = ownResult(req, res, String(req.query.attempt || ''));
    if (!attempt) return;
    const uid = uidOf(req);
    const all = getAttemptQuiz(attempt)?.questions || [];
    const asked = new Set((attempt.question_order || []).map((o) => (typeof o === 'number' ? '' : o.id)));
    const mine = [...asked].some(Boolean) ? all.filter((q) => asked.has(String(q.id))) : all;
    const running = runningExam(uid);
    const open = mine.filter((q) => !running(q));
    const ids = open.map((q) => String(q.id));
    const notes = notesOf(uid, ids, 1);
    const marks = marksOf(uid, ids);
    const questions: Record<string, object> = {};
    for (const q of open) {
      const id = String(q.id);
      const n = notes.get(id);
      const mark = marks.get(id);
      if (!n && !mark) continue;
      const perm = optionPerm(attempt.question_order, id, q.options.length);
      questions[id] = { notes: n?.notes ?? [], total: n?.total ?? 0, ...(mark && mark.status !== 'fixed' && { mark: { ...mark, option: mark.option === null ? null : perm.indexOf(mark.option) } }) };
    }
    res.json({ success: true, questions, ai: isExplainEnabled(), waiting: mine.length - open.length, ...quizFlags(uid, [...new Set(open.map((q) => q.quiz_id!))]) });
  });

  /** Bitta savol: o'rganish rejimi, kartochka va "yana izohlar" uchun */
  router.get('/:id/notes', (req, res) => {
    const open = openQuestion(req.user!, req.params.id);
    if (typeof open === 'string') return locked(res, open);
    res.json({ success: true, notes: notesOfOne(uidOf(req), req.params.id), canWrite: open.canWrite, ai: canExplain(open.q) });
  });

  router.put('/:id/note', opts.writeLimiter, validateBody(noteSchema), (req, res) => {
    const open = openQuestion(req.user!, req.params.id);
    if (typeof open === 'string') return locked(res, open);
    if (!open.canWrite) return res.status(403).json({ error: 'Izohni testni yakunlagan odam yozadi.', code: 'NOT_SOLVED' });
    const text = cleanNote(req.body.text);
    const problem = noteProblem(text);
    if (problem) return res.status(400).json({ error: problem, code: 'BAD_NOTE' });
    if (saveNote(uidOf(req), req.params.id, text) === 'removed') return res.status(403).json({ error: "Bu savolga yozgan izohingizni administrator olib tashlagan.", code: 'NOTE_REMOVED' });
    res.json({ success: true, notes: notesOfOne(uidOf(req), req.params.id) });
  });

  router.delete('/:id/note', (req, res) => {
    const open = openQuestion(req.user!, req.params.id);
    if (typeof open === 'string') return locked(res, open);
    if (!deleteNote(uidOf(req), req.params.id)) return res.status(404).json({ error: 'Izoh topilmadi.' });
    res.json({ success: true, notes: notesOfOne(uidOf(req), req.params.id) });
  });

  /** Izoh ustidagi amal: izoh ko'rinib turibdi, savoli shu odamga ochiq va izoh o'ziniki emas */
  const othersNote = (req: any, res: Response, own: string) => {
    const note = getNote(req.params.noteId);
    if (!note) { res.status(404).json({ error: 'Izoh topilmadi.' }); return null; }
    const open = openQuestion(req.user, note.question_id);
    if (typeof open === 'string') { locked(res, open); return null; }
    if (note.user_id === uidOf(req)) { res.status(400).json({ error: own, code: 'OWN_NOTE' }); return null; }
    return note;
  };
  router.put('/notes/:noteId/useful', opts.writeLimiter, validateBody(voteSchema), (req, res) => {
    const note = othersNote(req, res, "O'z izohingizga «Foydali» bosib bo'lmaydi.");
    if (note) res.json({ success: true, voted: req.body.useful, votes: voteNote(uidOf(req), note.id, req.body.useful) });
  });
  router.post('/notes/:noteId/report', opts.writeLimiter, validateBody(complaintSchema), (req, res) => {
    const note = othersNote(req, res, "O'z izohingizdan shikoyat qilib bo'lmaydi. Uni o'chirsangiz bo'ladi.");
    if (!note) return;
    const { hidden, duplicate } = reportNote(uidOf(req), note.id, req.body.reason);
    res.json({ success: true, hidden, duplicate, message: duplicate ? 'Bu izohdan allaqachon shikoyat qilgansiz.' : hidden ? "Shikoyat qabul qilindi. Izoh administrator ko'rguncha yashirildi." : 'Shikoyat administratorga yuborildi.' });
  });

  /** "Javob xato": yakunlangan urinishdan. Javob ham, ball ham o'zgarmaydi. */
  router.put('/:id/wrong-answer', opts.writeLimiter, validateBody(wrongSchema), (req, res) => {
    const attempt = ownResult(req, res, req.body.attemptId);
    if (!attempt) return;
    const open = openQuestion(req.user!, req.params.id);
    if (typeof open === 'string') return locked(res, open);
    const { q } = open;
    if (!(getAttemptQuiz(attempt)?.questions || []).some((x) => x.id === q.id)) return locked(res, 'not_found');
    if (q.quiz_status === 'deleted') return res.status(410).json({ error: "Bu test o'chirilgan, javobini tuzatadigan odam yo'q.", code: 'QUIZ_DELETED' });
    const shown: number | null = req.body.option;
    const option = shown === null ? null : optionPerm(attempt.question_order, String(q.id), q.options.length)[shown];
    if (option === undefined) return res.status(400).json({ error: "Bunday variant yo'q." });
    if (option === q.correctAnswer) return res.status(400).json({ error: "Bu variant hozir ham to'g'ri deb turibdi. Boshqasini tanlang." });
    if (markWrong(uidOf(req), q, option) === 'kept') return res.status(409).json({ error: "Test egasi bu savolni ko'rib chiqib, javobini o'zgartirmagan.", code: 'KEPT' });
    const own = ownsQuestion(q, req.user!);
    if (!own) tellWrongAnswers(opts.botToken);
    res.json({ success: true, own, mark: { option: shown, status: 'open' } });
  });
  router.delete('/:id/wrong-answer', opts.writeLimiter, (req, res) => {
    if (!unmarkWrong(uidOf(req), req.params.id)) return res.status(404).json({ error: 'Belgi topilmadi.' });
    res.json({ success: true });
  });

  router.post('/:id/explain', opts.explainLimiter, async (req, res) => {
    try {
      const open = openQuestion(req.user!, req.params.id);
      if (typeof open === 'string') return locked(res, open);
      const r = await explainQuestion(uidOf(req), open.q);
      if (r.ok === false) return res.status(r.status).json({ error: r.message, code: r.code, ...r.extra });
      res.json({ success: true, explanation: r.explanation });
    } catch (err: any) {
      serverError(res, err);
    }
  });

  return router;
}
