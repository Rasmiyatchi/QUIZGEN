/**
 * Mini App havolasidagi `startapp` qiymati va sayt sahifasi orasidagi moslik (bot va klient uchun umumiy).
 *
 *   <slug> yoki q_<slug> → /q/<slug>    quiz_<id> → /quiz/<id>    review_<id> → /create?review=<id>
 *   pay_<tarif> → /pricing?plan=<tarif>    promo_<KOD> → /pricing?promo=<KOD>    room_<id> → /room/<id>    ref_<kod> → /ref/<kod>
 *   Guruhdagi jonli quiz natijasidan: liveq_<id> → /quiz/<id>?from=live    livex_<id> → o'sha testdagi xatolar
 *
 * Telegram A-Z, a-z, 0-9, _ va - ga ruxsat beradi.
 */
/** Do'stga boradigan havola yonidagi gap: bot va sayt bir xil yozadi */
export const INVITE_TEXT = "HEMIS test faylini shu yerda imtihon ko'rinishida yechsa bo'ladi. Fayl yuklash va yechish bepul.";

const VALUE = '([A-Za-z0-9_-]{3,100})';
const RULES: { param: RegExp; path: RegExp; toPath: (v: string) => string; prefix: string }[] = [
  { prefix: 'quiz_', param: new RegExp(`^quiz_${VALUE}$`), path: new RegExp(`^/quiz/${VALUE}$`), toPath: (v) => `/quiz/${v}` },
  { prefix: 'review_', param: new RegExp(`^review_${VALUE}$`), path: new RegExp(`^/create\\?review=${VALUE}$`), toPath: (v) => `/create?review=${v}` },
  { prefix: 'pay_', param: new RegExp(`^pay_${VALUE}$`), path: new RegExp(`^/pricing\\?plan=${VALUE}$`), toPath: (v) => `/pricing?plan=${v}` },
  { prefix: 'promo_', param: new RegExp(`^promo_${VALUE}$`), path: new RegExp(`^/pricing\\?promo=${VALUE}$`), toPath: (v) => `/pricing?promo=${v}` },
  { prefix: 'room_', param: new RegExp(`^room_${VALUE}$`), path: new RegExp(`^/room/${VALUE}$`), toPath: (v) => `/room/${v}` },
  { prefix: 'ref_', param: new RegExp(`^ref_${VALUE}$`), path: new RegExp(`^/ref/${VALUE}$`), toPath: (v) => `/ref/${v}` },
  { prefix: 'liveq_', param: new RegExp(`^liveq_${VALUE}$`), path: new RegExp(`^/quiz/${VALUE}\\?from=live$`), toPath: (v) => `/quiz/${v}?from=live` },
  { prefix: 'livex_', param: new RegExp(`^livex_${VALUE}$`), path: new RegExp(`^/quiz/${VALUE}\\?mode=retry_wrong&from=live$`), toPath: (v) => `/quiz/${v}?mode=retry_wrong&from=live` },
  { prefix: 'q_', param: new RegExp(`^q_${VALUE}$`), path: new RegExp(`^/q/${VALUE}$`), toPath: (v) => `/q/${v}` },
];

/** Bosh sahifa uchun bo'sh satr; startapp bilan ochib bo'lmaydigan sahifa uchun null. `full`: slug ham q_ bilan yoziladi (botning /start buyrug'i uchun). */
export function pathToStartParam(path: string, full = false): string | null {
  if (path === '' || path === '/') return '';
  for (const r of RULES) {
    const m = r.path.exec(path);
    // Slug o'zi yoziladi; boshqa qoidaga o'xshab qolsagina q_ qo'shiladi
    if (m) return !full && r.prefix === 'q_' && !RULES.some((x) => m[1].startsWith(x.prefix)) ? m[1] : `${r.prefix}${m[1]}`;
  }
  return null;
}

/** Noto'g'ri qiymat bosh sahifani ochadi (null). */
export function startParamToPath(param: string | undefined | null): string | null {
  if (!param) return null;
  // "quiz_" kabi chala qiymat slug deb olinmaydi: bunday boshlanadigan slug doim q_ bilan yoziladi
  const rule = RULES.find((r) => param.startsWith(r.prefix));
  if (rule) {
    const m = rule.param.exec(param);
    return m ? rule.toPath(m[1]) : null;
  }
  return new RegExp(`^${VALUE}$`).test(param) ? `/q/${param}` : null;
}
