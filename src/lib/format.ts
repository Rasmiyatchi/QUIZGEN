/** Sana va vaqtni o'zbekcha yozish. SQLite vaqti UTC, lekin oxirida "Z" yo'q: shuni qo'shib o'qiymiz. */
const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];

export const parseTime = (value: string) => new Date(/^\d{4}-\d\d-\d\d \d\d:\d\d/.test(value) ? `${value.replace(' ', 'T')}Z` : value);

/** "24-dekabr", boshqa yil bo'lsa "24-dekabr 2025" */
export function dayText(value?: string | null, now = new Date()): string {
  if (!value) return '';
  const d = parseTime(value);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getDate()}-${MONTHS[d.getMonth()]}${d.getFullYear() === now.getFullYear() ? '' : ` ${d.getFullYear()}`}`;
}

/** "24-dekabr, 14:05" */
export function timeText(value?: string | null): string {
  const day = dayText(value);
  if (!day) return '';
  const d = parseTime(value!);
  return `${day}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
