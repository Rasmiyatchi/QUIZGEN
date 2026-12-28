/**
 * Manzil uchun nom: "Oliy matematika" → "oliy-matematika". Kirillcha yozilgani ham, tutuq belgisi boshqachasi ham o'sha manzilga
 * tushadi: "Фалсафа" va "falsafa" bitta fan bo'ladi.
 */
const CYRILLIC: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'x', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya', ў: 'o', қ: 'q', ғ: 'g', ҳ: 'h',
};

export const slugOf = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[а-яёўқғҳ]/g, (c) => CYRILLIC[c] ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f'`´ʻʼ‘’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/, '');
