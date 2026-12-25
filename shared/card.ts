/** To'lov kartasi raqami: server va admin panel uchun umumiy. */

/** "8600 1234 5678 9012" */
export const cardText = (number: string) => number.replace(/\D/g, '').replace(/(\d{4})(?=\d)/g, '$1 ');
export const cardLast4 = (number: string) => number.replace(/\D/g, '').slice(-4);

/** Oxirgi raqam nazorat raqami (Luhn). Bitta raqam xato yozilsa mos kelmaydi. */
export function cardLooksRight(number: string): boolean {
  const digits = number.replace(/\D/g, '');
  if (digits.length !== 16) return false;
  const sum = [...digits].reverse().reduce((total, ch, i) => {
    const n = Number(ch) * (i % 2 ? 2 : 1);
    return total + (n > 9 ? n - 9 : n);
  }, 0);
  return sum % 10 === 0;
}
