/** Kirgan odamning brauzeri: haqiqiy kirishdan keyingidek ikkita httpOnly cookie va "kirgan" degan belgi. Token sahifaga berilmaydi (v6/F7.5). */
import type { BrowserContext } from '@playwright/test';
import jwt from 'jsonwebtoken';

export interface Who { uid: string; name?: string; role?: string; plan?: string }

export const marker = (u: Who) => JSON.stringify({ uid: u.uid, displayName: u.name ?? 'Aziza', authType: 'widget', role: u.role ?? 'student' });

export async function sessionCookies(context: BrowserContext, u: Who): Promise<void> {
  const access = jwt.sign({ uid: u.uid, role: u.role ?? 'student', plan: u.plan ?? 'free' }, process.env.E2E_JWT_SECRET!, { expiresIn: '15m' });
  const refresh = jwt.sign({ uid: u.uid }, process.env.E2E_JWT_REFRESH_SECRET!, { expiresIn: '30d' });
  const base = { domain: 'localhost', httpOnly: true, sameSite: 'Strict' as const };
  await context.addCookies([{ ...base, name: 'access_token', value: access, path: '/' }, { ...base, name: 'refresh_token', value: refresh, path: '/api/auth' }]);
}

export async function openSession(context: BrowserContext, u: Who): Promise<void> {
  await sessionCookies(context, u);
  await context.addInitScript((user) => localStorage.setItem('quizgen_user', user), marker(u));
}
