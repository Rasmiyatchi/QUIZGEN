/**
 * M3 — To'lov provayderi interfeysi va reyestri.
 *
 * Har provayder: sozlanganmi, checkout (havola yoki invoice) yaratishi mumkin.
 * MUHIM: provayder buyurtmani hech qachon o'zi "paid" qilmaydi — bu faqat server webhook / bot hodisasi
 * (Click Complete, Payme PerformTransaction, successful_payment) yoki admin tasdig'i orqali bo'ladi.
 */
import { env } from '../../lib/env.ts';
import type { OrderRecord } from '../../lib/db.ts';
import { MANUAL_PAYMENT_CONFIG } from './manual.ts';
import { generateClickPaymentUrl } from './click.ts';
import { generatePaymePaymentUrl } from './payme.ts';
import { isTelegramPaymentsConfigured } from './telegram.ts';
import { createStarsLink, starsPrices } from './stars.ts';

export type ProviderId = 'manual' | 'payme' | 'click' | 'telegram' | 'stars';

export interface CheckoutResult {
  kind: 'url' | 'manual' | 'invoice';
  url?: string;
  manual?: { cardNumber: string; cardHolder: string; bankName: string };
}

export interface PaymentProvider {
  id: ProviderId;
  title: string;
  isConfigured(): boolean;
  createCheckout(order: OrderRecord, returnUrl: string): CheckoutResult | Promise<CheckoutResult>;
}

export const PROVIDERS: PaymentProvider[] = [
  {
    id: 'manual',
    title: "Karta orqali o'tkazma (chek bilan)",
    isConfigured: () => Boolean(MANUAL_PAYMENT_CONFIG.cardNumber),
    createCheckout: () => ({
      kind: 'manual',
      manual: {
        cardNumber: MANUAL_PAYMENT_CONFIG.cardNumber,
        cardHolder: MANUAL_PAYMENT_CONFIG.cardHolder,
        bankName: MANUAL_PAYMENT_CONFIG.bankName,
      },
    }),
  },
  {
    id: 'payme',
    title: 'Payme',
    isConfigured: () => Boolean(env.PAYME_MERCHANT_ID && env.PAYME_KEY),
    createCheckout: (order, returnUrl) => ({
      kind: 'url',
      url: generatePaymePaymentUrl({ merchantId: env.PAYME_MERCHANT_ID!, orderId: order.id, amount: order.amount, callbackUrl: returnUrl }),
    }),
  },
  {
    id: 'click',
    title: 'Click',
    isConfigured: () => Boolean(env.CLICK_SERVICE_ID && env.CLICK_MERCHANT_ID && env.CLICK_SECRET_KEY),
    createCheckout: (order, returnUrl) => ({
      kind: 'url',
      url: generateClickPaymentUrl({ serviceId: env.CLICK_SERVICE_ID!, merchantId: env.CLICK_MERCHANT_ID!, amount: order.amount, orderId: order.id, returnUrl }),
    }),
  },
  {
    id: 'telegram',
    title: 'Telegram (bot ichida)',
    isConfigured: () => isTelegramPaymentsConfigured(),
    createCheckout: () => ({ kind: 'invoice' }),
  },
  {
    id: 'stars',
    title: 'Telegram Stars',
    isConfigured: () => starsPrices() !== null,
    createCheckout: async (order) => ({ kind: 'invoice', url: await createStarsLink(order) }),
  },
];

export function getProvider(id: string): PaymentProvider | undefined {
  return PROVIDERS.find((p) => p.id === id);
}

export function listConfiguredProviders(): { id: ProviderId; title: string }[] {
  return PROVIDERS.filter((p) => p.isConfigured()).map((p) => ({ id: p.id, title: p.title }));
}
