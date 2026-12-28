/**
 * v5/F8.1 — Guruhdagi xona xabari. Natija kelganda yangi xabar emas, o'sha xabar tahrirlanadi, har xonada 30 soniyada bir martadan ko'p emas.
 *
 * Kutayotgan yangilanish xotirada (taymer), oxirgi yangilangan vaqt bazada: server qayta yonsa, resumeRooms() qolganini davom ettiradi.
 */
import { getQuizCard } from '../lib/db.ts';
import { env } from '../lib/env.ts';
import { getRoom, hardestQuestion, justClosed, moveRooms, roomTop, setRoomMessage, staleRooms, type RoomRecord } from '../lib/rooms.ts';
import { roomScreen, type Screen } from '../bot/cards.ts';

export const ROOM_EDIT_MS = 30_000;
/** Guruh xabarida ko'rinadigan o'rinlar */
export const ROOM_TOP = 5;

const waiting = new Map<string, NodeJS.Timeout>();

/** Xona xabari. null — test o'chirilgan. */
export function buildRoom(room: RoomRecord, opts: { appUrl?: string; botUsername?: string } = {}): Screen | null {
  const quiz = getQuizCard(room.quiz_id);
  return quiz && roomScreen(quiz, { id: room.id, ...roomTop(room.id, ROOM_TOP), hardest: hardestQuestion(room), count: room.count, minutes: room.minutes, closes_at: room.closes_at }, { appUrl: env.APP_URL, ...opts });
}

export function refreshRooms(botToken: string, ids: string[]): void {
  if (!botToken) return;
  for (const id of ids) {
    const room = waiting.has(id) ? null : getRoom(id);
    if (!room || room.message_id === 0) continue;
    schedule(botToken, id, room.shown_at + ROOM_EDIT_MS - Date.now());
  }
}

function schedule(botToken: string, id: string, ms: number) {
  const timer = setTimeout(() => {
    waiting.delete(id);
    // Telegram javob bermadi: keyingi natijani kutmasdan yana bir urinib ko'riladi
    update(botToken, id).catch((e) => {
      console.warn(`[Xona] ${id}:`, e?.message || e);
      if (!waiting.has(id)) schedule(botToken, id, ROOM_EDIT_MS);
    });
  }, Math.max(0, ms));
  timer.unref();
  waiting.set(id, timer);
}

async function update(botToken: string, id: string): Promise<void> {
  const room = getRoom(id);
  const screen = room && buildRoom(room);
  if (!room || !screen || room.message_id === 0) return;
  // Vaqt so'rovdan oldin yoziladi: javob kutilayotganda kelgan natija ham 30 soniya kutadi
  setRoomMessage(id, room.message_id);
  const { text, reply_markup } = screen;
  const body = { chat_id: room.chat_id, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, reply_markup };
  const res = await fetch(`https://api.telegram.org/bot${botToken}/${room.message_id ? 'editMessageText' : 'sendMessage'}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(room.message_id ? { ...body, message_id: room.message_id } : { ...body, disable_notification: true }),
    signal: AbortSignal.timeout(10_000),
  });
  const data: any = await res.json();
  if (data.ok) {
    if (!room.message_id) setRoomMessage(id, data.result.message_id);
    return;
  }
  if (/not modified/i.test(data.description || '')) return;
  if (data.error_code === 429 || data.error_code >= 500) return schedule(botToken, id, Math.max(ROOM_EDIT_MS, (data.parameters?.retry_after ?? 0) * 1000));
  const movedTo = data.parameters?.migrate_to_chat_id;
  if (movedTo) return refreshRooms(botToken, moveRooms(room.chat_id, movedTo));
  // Xabar o'chirilgan yoki bot guruhdan chiqarilgan: odamlar istamagan xabar qayta yuborilmaydi. Xona havolasi ishlayveradi.
  if (data.error_code === 400 || data.error_code === 403) setRoomMessage(id, 0);
  console.warn(`[Xona] ${id}: ${data.error_code} ${data.description}`);
}

/** Server yonganda: oldingi ishga tushishda yangilanmay qolgan xabarlar */
export function resumeRooms(botToken: string): void {
  refreshRooms(botToken, staleRooms());
}

/** Har daqiqada: muddati o'tgan xonaning xabariga "Yopilgan" yoziladi */
export function closeRooms(botToken: string): void {
  if (botToken) refreshRooms(botToken, justClosed());
}

export function stopRooms(): void {
  waiting.forEach((t) => clearTimeout(t));
  waiting.clear();
}
