import { isTma, openUrl } from '../tma/sdk';

interface Toaster { success: (message: string) => void; error: (message: string) => void }

/** Oddiy matn va havola: Telegram ichida uning oynasi, saytda tizimniki, u ham bo'lmasa nusxalash */
export async function shareText({ text, url }: { text: string; url: string }, toast: Toaster, copied = 'Matn nusxalandi.') {
  if (isTma()) return openUrl(`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`);
  if (navigator.share) { navigator.share({ text, url }).catch(() => {}); return; }
  try {
    await navigator.clipboard.writeText(`${text}\n${url}`);
    toast.success(copied);
  } catch {
    toast.error("Nusxalab bo'lmadi.");
  }
}
