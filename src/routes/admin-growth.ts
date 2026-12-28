/** v6/F6 — Admin: do'st takliflari, OTM va fanlar ro'yxati. Faqat admin (admin.ts tekshiradi), har o'zgarish jurnalga yoziladi. */
import { Router } from 'express';
import { z } from 'zod';
import { validateBody } from '../lib/validate.ts';
import { addAuditLog } from '../lib/db.ts';
import { REFERRAL } from '../lib/plan-defaults.ts';
import { friendsOf, listReferrers, setCancelled } from '../lib/referrals.ts';
import { addUniversity, FAN_MAX, placesForAdmin, updatePlace } from '../lib/places.ts';

const name = (max: number) => z.string().trim().min(2).max(max);
const extra = (max: number) => z.string().trim().max(max).nullable();
const universitySchema = z.object({ name: name(200), short: extra(30).optional(), aliases: extra(200).optional() }).strict();
const universityPatch = universitySchema.partial().extend({ isActive: z.boolean().optional() }).strict();
const subjectPatch = z.object({ name: name(FAN_MAX).optional(), isActive: z.boolean().optional() }).strict();
const cancelSchema = z.object({ cancelled: z.boolean(), friendId: z.string().min(1).max(64).optional() }).strict();

export function createAdminGrowthRouter(): Router {
  const router = Router();
  const actor = (req: any) => String(req.user.uid);

  router.get('/referrals', (req, res) => {
    const { friends, days, max } = REFERRAL;
    res.json({
      success: true, rules: { friends, days, max },
      ...listReferrers({ q: String(req.query.q ?? '').slice(0, 100), limit: Number(req.query.limit) || 30, offset: Number(req.query.offset) || 0 }),
    });
  });
  router.get('/referrals/:id', (req, res) => {
    const friends = friendsOf(req.params.id);
    if (!friends.length) return res.status(404).json({ error: 'Bu odam hech kimni taklif qilmagan.' });
    res.json({ success: true, friends });
  });
  // friendId bo'lmasa, shu odam taklif qilganlarning hammasi
  router.post('/referrals/:id/cancel', validateBody(cancelSchema), (req, res) => {
    const { cancelled, friendId } = req.body as z.infer<typeof cancelSchema>;
    const { changed, settled } = setCancelled(req.params.id, cancelled, actor(req), friendId);
    if (!changed) return res.status(404).json({ error: cancelled ? 'Hisobdan chiqariladigan do\'st topilmadi.' : 'Qaytariladigan do\'st topilmadi.' });
    addAuditLog(actor(req), cancelled ? 'referral_cancelled' : 'referral_restored', 'user', req.params.id, { friendId, changed, given: settled.given, takenBack: settled.takenBack.map((t) => t.days) });
    res.json({ success: true, changed, ...settled });
  });

  router.get('/places', (_req, res) => { res.json({ success: true, ...placesForAdmin() }); });
  router.post('/universities', validateBody(universitySchema), (req, res) => {
    const slug = addUniversity(req.body);
    if (!slug) return res.status(409).json({ error: "Bunday nomli OTM ro'yxatda bor. Qisqa nomini boshqacha yozing.", code: 'EXISTS' });
    addAuditLog(actor(req), 'university_added', 'university', slug, req.body);
    res.json({ success: true, slug });
  });
  const patch = (kind: 'universities' | 'subjects') => (req: any, res: any) => {
    if (!updatePlace(kind, req.params.slug, req.body)) return res.status(404).json({ error: 'Topilmadi.' });
    addAuditLog(actor(req), 'place_updated', kind === 'subjects' ? 'subject' : 'university', req.params.slug, req.body);
    res.json({ success: true });
  };
  router.patch('/universities/:slug', validateBody(universityPatch), patch('universities'));
  router.patch('/subjects/:slug', validateBody(subjectPatch), patch('subjects'));
  return router;
}
