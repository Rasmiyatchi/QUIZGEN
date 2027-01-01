/** v6/F9.3 — Admin: majburiy obuna. Faqat admin (admin.ts tekshiradi), har o'zgarish jurnalga yoziladi. */
import { Router } from 'express';
import { z } from 'zod';
import { validateBody } from '../lib/validate.ts';
import { addAuditLog } from '../lib/db.ts';
import { findChat, gateForAdmin, patchChat, removeChat, saveChat, savedChat, saveGate } from '../services/gate.ts';
import { GATE_MAX } from '../../shared/gate.ts';
import { isDay, tashkentDay } from '../../shared/tashkent.ts';

const endsOn = z.string().refine((v) => isDay(v) && v >= tashkentDay(), "Tugash sanasi bugun yoki undan keyin bo'lsin.").nullable();
const chatSchema = z.object({ chat: z.string().trim().min(1, 'Kanal nomini yoki raqamini yozing.').max(200), link: z.string().trim().max(200).optional() });
const addSchema = chatSchema.extend({ endsOn: endsOn.optional() }).strict();
const patchSchema = z.object({ enabled: z.boolean().optional(), endsOn: endsOn.optional() }).strict();
const settingsSchema = z.object({ enabled: z.boolean().optional(), when: z.enum(['second', 'first', 'start']).optional() }).strict();

export function createAdminGateRouter(): Router {
  const router = Router();
  const actor = (req: any) => String(req.user.uid);
  const all = () => ({ success: true, ...gateForAdmin() });

  router.get('/', (_req, res) => { res.json(all()); });
  router.put('/', validateBody(settingsSchema), (req, res) => {
    saveGate(req.body, actor(req));
    addAuditLog(actor(req), 'gate_settings', 'settings', 'gate', req.body);
    res.json(all());
  });
  // Faqat ko'rsatadi, saqlamaydi
  router.post('/check', validateBody(chatSchema.strict()), async (req, res) => {
    const r = await findChat(req.body.chat, req.body.link);
    if (r.ok === false) return res.status(400).json({ error: r.message });
    res.json({ success: true, chat: r.chat });
  });
  // Saqlash oldidan yana tekshiriladi: bot admin bo'lmagan kanal hech qaysi yo'l bilan yozilmaydi
  router.post('/channels', validateBody(addSchema), async (req, res) => {
    const r = await findChat(req.body.chat, req.body.link);
    if (r.ok === false) return res.status(400).json({ error: r.message });
    if (!saveChat(r.chat, req.body.endsOn ?? null)) return res.status(409).json({ error: `Ko'pi bilan ${GATE_MAX} ta kanal qo'shiladi. Avval bittasini olib tashlang.`, code: 'FULL' });
    addAuditLog(actor(req), 'gate_channel_add', 'channel', r.chat.chatId, { title: r.chat.title, endsOn: req.body.endsOn ?? undefined });
    res.json(all());
  });
  /** Ro'yxatdagi kanalni qayta tekshirish: nomi va havolasi ham yangilanadi */
  router.post('/channels/:id/check', async (req, res) => {
    const c = savedChat(req.params.id);
    if (!c) return res.status(404).json({ error: 'Kanal topilmadi.' });
    // Admin yozgan taklif havolasi o'z joyida qoladi
    const r = await findChat(c.chat_id, /\/(?:\+|joinchat\/)/.test(c.url) ? c.url : '');
    if (r.ok === false) return res.status(400).json({ error: r.message });
    saveChat(r.chat, c.ends_on);
    res.json(all());
  });
  router.patch('/channels/:id', validateBody(patchSchema), (req, res) => {
    const c = savedChat(req.params.id);
    if (!c) return res.status(404).json({ error: 'Kanal topilmadi.' });
    patchChat(c.chat_id, req.body);
    addAuditLog(actor(req), 'gate_channel_update', 'channel', c.chat_id, { title: c.title, ...req.body });
    res.json(all());
  });
  router.delete('/channels/:id', (req, res) => {
    const c = savedChat(req.params.id);
    if (!c || !removeChat(c.chat_id)) return res.status(404).json({ error: 'Kanal topilmadi.' });
    addAuditLog(actor(req), 'gate_channel_delete', 'channel', c.chat_id, { title: c.title });
    res.json(all());
  });
  return router;
}
