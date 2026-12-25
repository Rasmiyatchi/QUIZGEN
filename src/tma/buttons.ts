/**
 * Telegram'ning uchta tugmasi (BackButton, MainButton, SecondaryButton) butun ilovada bittadan, ularni esa har ekran
 * o'zicha ishlatadi. Shuning uchun har tugmaning navbati bor: eng yuqori qatlamdagi oxirgi ekranniki ko'rinadi, u yopilsa
 * oldingisi qaytadi. Telegram'ga bitta ishlovchi ulanadi va tugma kerak bo'lmay qolganda albatta uziladi.
 */
import { supports, webApp, type BottomButton, type NativeButton } from './sdk';

/** Qobiq (umumiy "orqaga"), sahifa, oyna: oyna ochiq turganda sahifaning tugmalari ishlamaydi */
export enum Layer { Shell, Page, Dialog }

export interface Press { onClick: () => void; visible?: boolean }
export interface BottomParams extends Press {
  text: string;
  disabled?: boolean;
  loading?: boolean;
  /** Faqat ikkinchi tugmada: "Yana ko'rsat" kabi qizil yozuv */
  danger?: boolean;
}
export interface Entry<P> { layer: Layer; params: P }

export class ButtonStack<B extends NativeButton, P extends Press> {
  private entries: Entry<P>[] = [];
  private bound: B | null = null;
  private waiting = false;

  constructor(private find: () => B | undefined, private draw: (button: B, params: P) => void) {}

  /** Shu Telegram'da tugma bor. Bo'lmasa, sahifa o'z tugmasini chizadi. */
  get available() { return Boolean(this.find()); }

  add(entry: Entry<P>) { this.entries.push(entry); this.update(); }
  remove(entry: Entry<P>) { this.entries = this.entries.filter((e) => e !== entry); this.update(); }

  /** Bir ekran yopilib, ikkinchisi ochilganda tugma miltillamasin: hamma o'zgarish birga chiziladi */
  update() {
    if (this.waiting) return;
    this.waiting = true;
    queueMicrotask(() => { this.waiting = false; this.apply(); });
  }

  private get top(): Entry<P> | undefined {
    return this.entries.reduce<Entry<P> | undefined>((best, e) => (best && best.layer > e.layer ? best : e), undefined);
  }
  private press = () => this.top?.params.onClick();

  private apply() {
    const button = this.bound ?? this.find();
    if (!button) return;
    const params = this.top?.params;
    try {
      if (params && params.visible !== false) {
        if (!this.bound) { button.onClick(this.press); this.bound = button; }
        this.draw(button, params);
      } else if (this.bound) {
        button.offClick(this.press);
        this.bound = null;
        button.hide();
      }
    } catch (e) {
      console.warn('[tma]', e);
    }
  }
}

const color = (token: string) => getComputedStyle(document.documentElement).getPropertyValue(`--qg-${token}`).trim();

function drawBottom(secondary: boolean) {
  return (button: BottomButton, { text, disabled = false, loading = false, danger }: BottomParams) => {
    // hideProgress tugmani o'zi yoqib yuboradi, shuning uchun faqat aylanib turgan bo'lsa chaqiriladi
    if (loading && !button.isProgressVisible) button.showProgress();
    if (!loading && button.isProgressVisible) button.hideProgress();
    // O'chiq tugma rangi o'zgarmaydi, uni o'zimiz kulrang qilamiz
    const [back, front] = disabled ? ['line', 'ink-3'] : secondary ? ['paper', danger ? 'red' : 'ink'] : ['pen', 'on-pen'];
    button.setParams({
      text, color: color(back), text_color: color(front), is_active: !disabled && !loading, is_visible: true,
      ...(secondary ? { position: 'left' as const } : {}),
    });
  };
}

export const backButton = new ButtonStack<NativeButton, Press>(() => (supports('6.1') ? webApp()?.BackButton : undefined), (b) => b.show());
export const mainButton = new ButtonStack<BottomButton, BottomParams>(() => webApp()?.MainButton, drawBottom(false));
export const secondaryButton = new ButtonStack<BottomButton, BottomParams>(() => (supports('7.10') ? webApp()?.SecondaryButton : undefined), drawBottom(true));

/** Mavzu almashdi: tugma ranglari ham yangilanadi */
export function repaintButtons() {
  mainButton.update();
  secondaryButton.update();
}
