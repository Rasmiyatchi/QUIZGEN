/** v5/F7: botdagi mashq savoli Telegram so'rovnomasiga (sendPoll) qanday tushadi. https://core.telegram.org/bots/api#sendpoll */

/** Botda bir mashqda beriladigan savollar soni */
export const BOT_QUESTIONS = 10;
const MAX_QUESTION = 300;
const MAX_OPTION = 100;
const MAX_OPTIONS = 12;
const MAX_EXPLANATION = 200;

interface PollSource { question: string; options: string[] }

/** Telegram qisqartirmasdan qabul qiladigan savol. Sig'maganining matni kesilmaydi, o'rniga boshqa savol olinadi. */
export function fitsPoll({ question, options }: PollSource): boolean {
  const o = options.map((x) => x.trim());
  return question.trim().length > 0 && question.trim().length <= MAX_QUESTION
    && o.length >= 2 && o.length <= MAX_OPTIONS && o.every((x) => x.length > 0 && x.length <= MAX_OPTION)
    // Bir xil ikki variantli so'rovnomani Telegram rad etadi
    && new Set(o).size === o.length;
}

/** Shu testdan botda beriladigan savollar soni. 0: tugma ko'rsatilmaydi. */
export const botQuestionCount = (quiz: { questions?: PollSource[] }) => Math.min(BOT_QUESTIONS, (quiz.questions || []).filter(fitsPoll).length);

export function buildPoll(q: PollSource & { correct: number; explanation?: string }, index: number, total: number) {
  const text = q.question.trim();
  const numbered = `${index + 1}/${total}. ${text}`;
  const explanation = q.explanation?.replace(/\s+/g, ' ').trim();
  return {
    question: numbered.length <= MAX_QUESTION ? numbered : text,
    options: q.options.map((o) => ({ text: o.trim() })),
    // Ro'yxat: `correct_option_id` eski Bot API'da edi
    correct_option_ids: [q.correct],
    ...(explanation ? { explanation: explanation.length > MAX_EXPLANATION ? `${explanation.slice(0, MAX_EXPLANATION - 1)}…` : explanation } : {}),
  };
}
