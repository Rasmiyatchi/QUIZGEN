import crypto from 'crypto';

export interface TelegramUserData {
  id: number | string;
  first_name: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
  auth_date?: number | string;
  hash?: string;
}

/**
 * Telegram Login Widget ma'lumotlarini tekshirish
 * https://core.telegram.org/widgets/login#checking-authorization
 */
export function verifyTelegramWidgetAuth(data: Record<string, any>, botToken: string): boolean {
  if (!botToken || !data.hash) return false;

  const { hash, ...userData } = data;

  // Replay himoyasi: auth_date majburiy va 24 soatdan eski bo'lmasligi kerak
  const authDate = Number(userData.auth_date);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(authDate) || nowSec - authDate > 86400 || authDate - nowSec > 300) return false;

  const checkString = Object.keys(userData)
    .sort()
    .map(key => `${key}=${userData[key]}`)
    .join('\n');

  // SHA256(bot_token)
  const secretKey = crypto.createHash('sha256').update(botToken).digest();

  // HMAC-SHA256(check_string, secret_key)
  const hmac = crypto.createHmac('sha256', secretKey).update(checkString).digest('hex');

  return safeEqualHex(hmac, String(hash));
}

function safeEqualHex(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

/**
 * Telegram Mini App (TMA) initData ma'lumotlarini tekshirish
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */
export function verifyTelegramWebAppData(initData: string, botToken: string): { valid: boolean; user?: TelegramUserData; startParam?: string } {
  if (!botToken || !initData) return { valid: false };

  try {
    const urlParams = new URLSearchParams(initData);
    const hash = urlParams.get('hash');
    if (!hash) return { valid: false };

    urlParams.delete('hash');

    const pairs: string[] = [];
    urlParams.forEach((val, key) => {
      pairs.push(`${key}=${val}`);
    });
    pairs.sort();
    const dataCheckString = pairs.join('\n');

    // HMAC-SHA256("WebAppData", botToken)
    const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();

    // HMAC-SHA256(dataCheckString, secretKey)
    const calculatedHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

    if (!safeEqualHex(calculatedHash, hash)) {
      return { valid: false };
    }

    // S8: auth_date MAJBURIY va <= 24 soat (replay himoyasi); kelajakdagi sana ham rad etiladi
    const authDate = Number(urlParams.get('auth_date'));
    const nowSec = Math.floor(Date.now() / 1000);
    if (!Number.isFinite(authDate) || authDate <= 0 || nowSec - authDate > 86400 || authDate - nowSec > 300) {
      return { valid: false };
    }

    const userRaw = urlParams.get('user');
    const user = userRaw ? JSON.parse(userRaw) : undefined;

    // Ilova qaysi havola bilan ochilgani ham imzo ichida: uni ilovadagi kod o'zgartira olmaydi
    return { valid: true, user, startParam: urlParams.get('start_param') || undefined };
  } catch (err) {
    console.error('verifyTelegramWebAppData error:', err);
    return { valid: false };
  }
}

