import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { som, usePlanData, type PlanLimits } from '../lib/plans';
import { Button } from './ui/Button';

interface PaywallProps {
  /** Tarif limitlaridagi nomi: qaysi tarifda ochilishi shundan aniqlanadi */
  feature: keyof Pick<PlanLimits, 'flashcards' | 'editor' | 'wrongOnly'>;
  title: string;
  children: ReactNode;
  back: { to: string; label: string };
}

/** Pullik imkoniyat o'rnida chiqadigan sahifa: nima ekani, qaysi tarifda ochilishi, narxi. */
export default function Paywall({ feature, title, children, back }: PaywallProps) {
  const { plans, limits } = usePlanData();
  const plan = plans.find((p) => limits[p.id]?.[feature]);
  return (
    <div className="mx-auto max-w-[760px] px-[clamp(16px,3vw,40px)] pt-[clamp(28px,8vh,88px)] pb-14">
      <div className="rounded-[22px] bg-block px-[clamp(22px,4vw,44px)] py-[clamp(28px,5vw,44px)] text-on-block">
        <h1 className="text-[clamp(28px,4vw,42px)] leading-[1.1] font-extrabold tracking-[-0.025em] text-balance">{title}</h1>
        <p className="mt-3 max-w-[540px] text-lg text-on-block-2">{children}</p>
        <p className="mt-5 min-h-7 text-lg">{plan && <><b>{plan.name}</b> tarifida ochiladi: {plan.durationDays} kun, {som(plan.price)}.</>}</p>
        <Link to="/pricing" className="mt-5 inline-flex min-h-14 items-center rounded-[15px] bg-marker px-7 text-lg font-bold text-on-marker hover:bg-marker/90 focus-visible:outline-on-block">Tariflarni ko'rish</Link>
      </div>
      <Button variant="quiet" size="sm" className="mt-3" to={back.to}>{back.label}</Button>
    </div>
  );
}
