/** Test serveri Telegram'ga chiqmaydi: Bot API so'rovlariga shu yerda javob beriladi. */
const real = globalThis.fetch;
globalThis.fetch = (url, init) => {
  if (!String(url).startsWith('https://api.telegram.org/')) return real(url, init);
  const result = String(url).endsWith('/savePreparedInlineMessage') ? { id: 'tayyor-xabar', expiration_date: 0 } : true;
  return Promise.resolve(Response.json({ ok: true, result }));
};
