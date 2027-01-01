/** Alohida jarayondagi test serveri: Bot API so'rovlari testning o'zidagi soxta Telegram'ga (SOXTA_TELEGRAM) boradi, internetga chiqmaydi. */
const real = globalThis.fetch;
globalThis.fetch = (url, init) => real(String(url).replace(/^https:\/\/api\.telegram\.org/, process.env.SOXTA_TELEGRAM), init);
