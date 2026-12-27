import { cn } from '../lib/utils';
import { drillPath, planLine, TASK_TEXT, type Plan } from '../../shared/progress';
import Notebook, { CellIcon } from './Notebook';
import { Button } from './ui/Button';

/** Imtihongacha reja (v6/F4.1, F4.4): nima qilingani va bugungi vazifalar. Faqat imtihoniga test bog'langan odamda. */
export default function PlanCard({ plan, compact }: { plan: Plan; /** Mini App */ compact?: boolean }) {
  const { tasks, sealed } = plan;
  const open = tasks.filter((t) => t.done < t.goal);
  const onlyExam = open.length > 0 && open.every((t) => t.kind === 'exam');
  const today = drillPath(plan.quizId, plan.whole, 'today');
  const exam = drillPath(plan.quizId, plan.whole, 'exam');
  const size = compact ? 'sm' : 'md';
  return (
    <section aria-labelledby="reja" className={cn('border border-line bg-paper', compact ? 'rounded-[18px] p-4' : 'rounded-card p-6')}>
      <h2 id="reja" className={cn('font-extrabold tracking-[-0.01em] break-words', compact ? 'text-[17px]' : 'text-[21px]')}>{plan.title}: bugungi reja</h2>
      <p className="mt-1.5 text-ink-2">{planLine(plan)}</p>
      {tasks.length > 0 && (
        <ul className="mt-3.5">
          {tasks.map((t) => {
            const done = t.done >= t.goal;
            return (
              <li key={t.kind} className="flex min-h-11 items-center gap-3 border-t border-line py-2">
                <CellIcon state={done ? 'full' : t.done ? 'half' : 'empty'} className="size-5" />
                <span className={cn('min-w-0 flex-1 leading-snug font-semibold', done && 'text-ink-3')}>{TASK_TEXT[t.kind](t.goal)}</span>
                <span className={cn('shrink-0 font-mono font-bold', done && 'text-ink-3')}>{done ? 'bajarildi' : `${t.done} / ${t.goal}`}</span>
              </li>
            );
          })}
        </ul>
      )}
      {sealed && <p className="mt-2 border-t border-line pt-3 font-semibold">Bugungi vazifalar bajarildi, kun taqvimda muhrlandi.</p>}
      <div className="mt-4 flex flex-wrap gap-2.5">
        <Button size={size} to={onlyExam ? exam : today}>{onlyExam ? 'Qisqa imtihon' : sealed ? 'Yana mashq' : 'Bugungi mashq'}</Button>
        {onlyExam ? <Button size={size} variant="outline" to={today}>Yana mashq</Button>
          : open.some((t) => t.kind === 'exam') && <Button size={size} variant="outline" to={exam}>Qisqa imtihon</Button>}
      </div>
      <Notebook ids={[plan.quizId]} className="mt-5 border-t border-line pt-4.5" maxHeight={compact ? 360 : 300} />
    </section>
  );
}
