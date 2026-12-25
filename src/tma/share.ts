import type { Api } from '../lib/api';
import { openUrl, sharePrepared, supports } from './sdk';

/**
 * Telegram'da yuborish. 8.0 dan boshlab bot xabarni tugmasi bilan tayyorlab beradi (server: routes/share.ts).
 * Eski Telegram'da yoki xabar tayyorlanmasa, oddiy t.me/share oynasi ochiladi.
 */
export async function shareInTelegram(api: Api, what: { kind: 'quiz' | 'attempt'; id: string }, link: { url: string; text: string }) {
  if (supports('8.0')) {
    const message = await api('POST', '/api/share', what).catch(() => null);
    if (message && sharePrepared(message.id)) return;
  }
  openUrl(`https://t.me/share/url?url=${encodeURIComponent(link.url)}&text=${encodeURIComponent(link.text)}`);
}
