import type { ReactNode } from 'react';
import { goToQuestion } from './questions';

interface SaveBarProps {
  /** Holat matni yoki xato */
  children?: ReactNode;
  /** To'ldirilmagan savol: bosilsa shu savolga olib boradi */
  problem?: { key: string; text: string } | null;
  /** Oxirgi savol o'chirilgan bo'lsa, qaytarish */
  undo?: { at: number; onUndo: () => void } | null;
  /** Asosiy tugma */
  action: ReactNode;
}

/** Pastga yopishgan qator: yuzlab savol orasida ham saqlash tugmasi va holat ko'rinib turadi. */
export default function SaveBar({ children, problem, undo, action }: SaveBarProps) {
  return (
    <div className="sticky bottom-0 z-20 mt-8 border-t border-line bg-paper max-md:bottom-[calc(65px+var(--safe-bottom))] tma:bottom-[calc(65px+var(--safe-bottom))]">
      <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-x-6 gap-y-1 px-[clamp(16px,3vw,40px)] py-2.5">
        <div className="flex min-w-0 flex-[1_1_180px] flex-wrap items-center gap-x-5">
          <div role="status" className="min-w-0 text-ink-2">
            {problem ? <button type="button" onClick={() => goToQuestion(problem.key)} className="min-h-11 text-left font-bold text-red underline underline-offset-4">{problem.text}</button> : children}
          </div>
          {undo && <p className="flex items-center gap-2">{undo.at + 1}-savol o'chirildi.<button type="button" onClick={undo.onUndo} className="min-h-11 font-bold text-link">Qaytarish</button></p>}
        </div>
        {action}
      </div>
    </div>
  );
}
