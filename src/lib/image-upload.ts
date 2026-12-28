/** Muharrirdagi savolga rasm: tanlash, telefonning o'zida kichraytirish, yuborish. */
import { MAX_IMAGE_BYTES, type Img } from '../../shared/media';
import type { Api } from './api';

const MAX_SIDE = 1600;
const TYPES = 'image/png,image/jpeg,image/gif,image/webp';

/** Fayl tanlash oynasi. Bekor qilinsa hech narsa bo'lmaydi */
export function pickImage(onPick: (file: File) => void): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = TYPES;
  input.hidden = true;
  input.onchange = () => { input.remove(); if (input.files?.[0]) onPick(input.files[0]); };
  input.oncancel = () => input.remove();
  // Sahifada turmagan maydonni iOS yo'qotib qo'yishi mumkin
  document.body.append(input);
  input.click();
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) => new Promise<Blob | null>((done) => canvas.toBlob(done, type, quality));

/**
 * Serverga sig'adigan rasm. Telefon surati bir necha megabayt va ichida suratga olingan joy yozilgan bo'ladi:
 * u kichrayadi va qayta yoziladi. Sig'adigan PNG (sxema, skrinshot) va GIF o'zgarmaydi.
 */
async function prepare(file: File): Promise<Blob> {
  const small = file.size <= MAX_IMAGE_BYTES;
  if (small && file.type === 'image/gif') return file;
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((done, fail) => { img.onload = done; img.onerror = () => fail(new Error("Bu rasm ochilmadi. PNG yoki JPEG rasm tanlang.")); img.src = url; });
    let scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    if (small && scale === 1 && file.type === 'image/png') return file;
    for (let i = 0; i < 6; i++, scale *= 0.75) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const pen = canvas.getContext('2d')!;
      if (file.type !== 'image/jpeg') {
        pen.drawImage(img, 0, 0, canvas.width, canvas.height);
        const png = await toBlob(canvas, 'image/png');
        if (png && png.size <= MAX_IMAGE_BYTES) return png;
      }
      // JPEG'da shaffof joy bo'lmaydi: qoraymasin
      pen.globalCompositeOperation = 'destination-over';
      pen.fillStyle = 'white';
      pen.fillRect(0, 0, canvas.width, canvas.height);
      pen.globalCompositeOperation = 'source-over';
      if (file.type === 'image/jpeg') pen.drawImage(img, 0, 0, canvas.width, canvas.height);
      const jpeg = await toBlob(canvas, 'image/jpeg', 0.85);
      if (jpeg && jpeg.size <= MAX_IMAGE_BYTES) return jpeg;
    }
    throw new Error("Rasm juda katta. Kichikroq rasm tanlang.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function uploadImage(api: Api, file: File): Promise<Img> {
  const form = new FormData();
  form.append('file', await prepare(file), 'rasm');
  return (await api('POST', '/api/media', form)).image;
}
