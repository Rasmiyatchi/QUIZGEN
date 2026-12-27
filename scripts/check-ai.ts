/**
 * v6/F0.6 — GEMINI_API_KEY va GEMINI_MODEL ishlayotganini bitta kichik so'rov bilan tekshiradi (narxi 0.001 dollardan kam).
 * Kalit ekranga chiqarilmaydi. Model topilmasa (404), ADMIN_TELEGRAM_IDS dagilarga bot ham yozadi.
 *   npx tsx scripts/check-ai.ts        kompyuterda
 *   node dist/check-ai.js              serverda (to'liq buyruq: docs/RUNBOOK.md)
 */
import 'dotenv/config';
import path from 'node:path';
import { env } from '../src/lib/env.ts';
import { isKnownModel, modelMissingText, pingAi } from '../src/services/ai.service.ts';

const plain = (html: string) => html.replace(/<[^>]+>/g, '');

export interface CheckOptions { apiKey?: string; model: string; botToken?: string; adminIds?: string[] }

async function tellAdmins({ botToken, adminIds = [] }: CheckOptions, text: string) {
  if (!botToken) return;
  for (const id of adminIds) {
    await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: id, text, parse_mode: 'HTML' }),
      signal: AbortSignal.timeout(15_000),
    }).catch(() => console.warn(`Admin ${id} ga xabar bormadi.`));
  }
}

export async function checkAi(o: CheckOptions): Promise<{ ok: boolean; message: string }> {
  if (!o.apiKey) return { ok: false, message: "GEMINI_API_KEY bo'sh: AI o'chiq. HEMIS fayl o'qish ishlayveradi." };
  try {
    const r = await pingAi(o.apiKey, o.model);
    const lines = [
      `AI ishlayapti. Model: ${o.model}${r.model === o.model ? '' : ` (javob bergani: ${r.model})`}.`,
      `Javob: "${r.text.slice(0, 60)}". Bu so'rov narxi: $${r.costUsd.toFixed(6)}.`,
    ];
    if (!isKnownModel(o.model)) lines.push("Diqqat: bu modelning narxi jadvalda yo'q, xarajat eng qimmat model narxida hisoblanadi.");
    return { ok: true, message: lines.join('\n') };
  } catch (e: any) {
    if (e?.status === 404) {
      const text = modelMissingText(o.model);
      await tellAdmins(o, text);
      return { ok: false, message: plain(text) };
    }
    const why = e?.status === 429 ? "Google so'rovlar chegarasiga yetgan yoki hisobda mablag' yo'q (429)."
      : [400, 401, 403].includes(e?.status) ? `Google kalit yoki so'rovni qabul qilmadi (${e.status}). Kalitni aistudio.google.com/app/apikey da tekshiring.`
      : `Google javob bermadi${e?.status ? ` (${e.status})` : ''}.`;
    return { ok: false, message: `${why}\n${String(e?.message || e).replaceAll(o.apiKey, '<kalit>').slice(0, 300)}` };
  }
}

if (/^check-ai\.(js|ts)$/.test(path.basename(process.argv[1] || ''))) {
  checkAi({ apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL, botToken: env.TELEGRAM_BOT_TOKEN, adminIds: env.ADMIN_TELEGRAM_IDS }).then((r) => {
    console.log(r.message);
    process.exitCode = r.ok ? 0 : 1;
  });
}
