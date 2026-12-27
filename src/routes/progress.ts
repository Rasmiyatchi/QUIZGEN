/** v6/F4 — Katak daftar (/api/notebook) va muhrlar (/api/me/seals). Doim so'rayotgan odamning o'ziniki. */
import { Router } from 'express';
import { requireAuth } from '../middleware/auth.ts';
import { canViewQuiz } from '../lib/access.ts';
import { getQuizCard } from '../lib/db.ts';
import { awardSeals, getCell, getNotebook, listSeals, notebookIds } from '../lib/progress.ts';
import { MAX_TOGETHER } from '../../shared/exam.ts';

export function createProgressRouter(): Router {
  const router = Router();

  /** ?ids=<id> — testning varag'i, bo'lingan bo'lsa butun fayl. ?ids=<id>,<id> — shu testlar birga. null: javob yuborilgan */
  const sheet = (req: any, res: any): string[] | null => {
    const ids = [...new Set(String(req.query.ids || '').split(',').filter(Boolean))].slice(0, MAX_TOGETHER);
    const quizzes = ids.map((id) => getQuizCard(id));
    if (!ids.length || !quizzes.every(Boolean)) { res.status(404).json({ error: 'Test topilmadi.' }); return null; }
    if (!quizzes.every((q) => canViewQuiz(q!, req.user))) { res.status(403).json({ error: 'Bu test yopiq.' }); return null; }
    return ids.length === 1 ? notebookIds(req.user.uid, ids[0]) : ids;
  };

  router.get('/notebook', requireAuth, (req, res) => {
    const ids = sheet(req, res);
    if (ids) res.json({ success: true, ids, ...getNotebook(req.user!.uid, ids, String(req.query.attempt || '')) });
  });

  router.get('/notebook/cell', requireAuth, (req, res) => {
    const ids = sheet(req, res);
    if (!ids) return;
    const n = Number(req.query.n);
    const cell = Number.isInteger(n) && n > 0 ? getCell(req.user!.uid, ids, n) : null;
    if (!cell) return res.status(404).json({ error: 'Savol topilmadi.' });
    res.json({ success: true, cell });
  });

  // Fayl va xona muhrlari urinishsiz ham olinadi: profil ochilganda tekshiriladi
  router.get('/me/seals', requireAuth, (req, res) => {
    awardSeals(req.user!.uid);
    res.json({ success: true, seals: listSeals(req.user!.uid) });
  });

  return router;
}
