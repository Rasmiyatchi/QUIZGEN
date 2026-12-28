/** v6/F3.1 — "Javob xato" belgilari ko'paysa, test egasiga bot xabari. Kimga va qachon: takeWrongNotices (src/lib/notes.ts). */
import { wrongAnswersScreen } from '../bot/cards.ts';
import { markBotBlocked } from '../lib/db.ts';
import { env } from '../lib/env.ts';
import { reportError } from '../lib/error-report.ts';
import { takeWrongNotices, WRONG_NOTICE_FROM } from '../lib/notes.ts';
import { sendTelegramMessage } from './telegram-bot.ts';

type Send = (chatId: string, screen: ReturnType<typeof wrongAnswersScreen>) => Promise<any>;

/** Qaytaradi: yuborilgan xabarlar soni. Belgi qo'yilganda va vaqti-vaqti bilan (kunlik chegara sabab kutib qolgani uchun) chaqiriladi. */
export async function tellWrongAnswers(botToken: string, now = Date.now(), send: Send = (id, s) => sendTelegramMessage(botToken, id, s.text, s.reply_markup)): Promise<number> {
  if (!botToken) return 0;
  let sent = 0;
  try {
    for (const n of takeWrongNotices(now)) {
      const reply = await send(n.userId, wrongAnswersScreen(n, WRONG_NOTICE_FROM, { uid: n.userId, appUrl: env.APP_URL, chatType: 'private' }));
      if (reply?.ok) sent++;
      if (reply?.error_code === 403) markBotBlocked(n.userId);
    }
  } catch (e: any) {
    reportError("Fon ishi: o'zgargan javoblar xabari", e);
  }
  return sent;
}
