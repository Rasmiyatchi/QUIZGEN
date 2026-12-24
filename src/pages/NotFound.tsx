import { Button } from '../components/ui/Button';
import { Marked } from '../components/ui/Marked';

export default function NotFound() {
  return (
    <div className="min-h-[calc(100dvh-65px)] bg-paper bg-grid-paper">
      <div className="mx-auto max-w-[760px] px-[clamp(16px,3vw,40px)] pt-[clamp(48px,12vh,140px)] pb-16">
        <p className="font-mono text-[clamp(72px,16vw,132px)] leading-none font-bold"><Marked>404</Marked></p>
        <h1 className="mt-7 text-[clamp(30px,4.4vw,46px)] leading-[1.08] font-extrabold tracking-[-0.028em] text-balance">Bunday sahifa yo'q</h1>
        <p className="mt-3 max-w-[520px] text-lg text-ink-2">Havola eskirgan yoki manzilda xato bor. Test qidirayotgan bo'lsangiz, kutubxonadan boshlang.</p>
        <div className="mt-7 flex flex-wrap gap-3">
          <Button to="/library">Kutubxonani ochish</Button>
          <Button to="/" variant="outline">Bosh sahifa</Button>
        </div>
      </div>
    </div>
  );
}
