/**
 * Кастомный фон приложения: пресеты (AMOLED / градиенты / полярная ночь),
 * своя картинка с устройства, размытие, затемнение (scrim) и прозрачность карточек.
 * Состояние применяется CSS-переменными на :root:
 *   --bg-layer (картинка/градиент для body::before), --bg-blur, --bg-zoom,
 *   --bg-scrim (черный слой поверх фона), --card-alpha (множитель для --glass).
 */

export type BgPresetId = 'none' | 'amoled' | 'aurora' | 'sunset' | 'ocean' | 'mist';

export interface BgCustomState {
  preset: BgPresetId;
  blur: number;       // px, 0..40
  scrim: number;      // 0..0.85 — затемнение поверх фона
  cardAlpha: number;  // 0.3..1 — множитель непрозрачности стеклянных карточек
}

export const BG_DEFAULTS: BgCustomState = { preset: 'none', blur: 0, scrim: 0.45, cardAlpha: 1 };

export const BG_PRESETS: { id: BgPresetId; label: string; css: string }[] = [
  { id: 'none', label: 'Полярная ночь', css: "url('/art/polar-night.jpg') center 30%/cover no-repeat" },
  { id: 'amoled', label: 'AMOLED', css: 'linear-gradient(#000,#000) center/cover no-repeat' },
  { id: 'aurora', label: 'Сияние', css: 'linear-gradient(160deg,#06281c 0%,#0b3b2e 34%,#123a5e 68%,#2a1650 100%) center/cover no-repeat' },
  { id: 'sunset', label: 'Закат', css: 'linear-gradient(180deg,#1b1035 0%,#5b2a6e 38%,#c94f6d 68%,#ff9e5e 100%) center/cover no-repeat' },
  { id: 'ocean', label: 'Океан', css: 'linear-gradient(180deg,#02182b 0%,#064268 48%,#0a7d8c 100%) center/cover no-repeat' },
  { id: 'mist', label: 'Туман', css: 'linear-gradient(180deg,#1c2733 0%,#33475e 55%,#5b7a99 100%) center/cover no-repeat' },
];

const K_STATE = 'hopify:bgcust';
const K_IMG = 'hopify:bgcust-img';

export function loadBgCustom(): BgCustomState {
  try {
    const raw = JSON.parse(localStorage.getItem(K_STATE) || '{}');
    return { ...BG_DEFAULTS, ...raw };
  } catch { return { ...BG_DEFAULTS }; }
}

export function saveBgCustom(s: BgCustomState) {
  try { localStorage.setItem(K_STATE, JSON.stringify(s)); } catch { /* noop */ }
  applyBgCustom();
}

export function getBgImage(): string | null {
  try { return localStorage.getItem(K_IMG); } catch { return null; }
}

export function clearBgImage() {
  try { localStorage.removeItem(K_IMG); } catch { /* noop */ }
}

/** Применить состояние к CSS-переменным на :root. Своя картинка важнее пресета. */
export function applyBgCustom() {
  const st = loadBgCustom();
  const img = getBgImage();
  const root = document.documentElement.style;
  if (img) {
    root.setProperty('--bg-layer', `url(${img}) center/cover no-repeat`);
  } else if (st.preset !== 'none') {
    const p = BG_PRESETS.find(x => x.id === st.preset);
    if (p) root.setProperty('--bg-layer', p.css);
    else root.removeProperty('--bg-layer');
  } else {
    root.removeProperty('--bg-layer');
  }
  const custom = !!img || st.preset !== 'none';
  root.setProperty('--bg-blur', `${st.blur}px`);
  root.setProperty('--bg-zoom', st.blur > 0 ? '1.09' : '1.02');
  root.setProperty('--bg-scrim', String(custom ? st.scrim : 0));
  root.setProperty('--card-alpha', String(st.cardAlpha));
}

export function resetBgCustom(): BgCustomState {
  try {
    localStorage.removeItem(K_STATE);
    localStorage.removeItem(K_IMG);
  } catch { /* noop */ }
  applyBgCustom();
  return { ...BG_DEFAULTS };
}

/** Скалирование выбранного файла в dataURL (чтобы влезло в localStorage). */
export async function fileToDataUrl(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('image load failed'));
      i.src = url;
    });
    const maxW = 1920;
    const scale = Math.min(1, maxW / Math.max(1, img.naturalWidth));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Сохранить картинку пользователя и применить. false — не влезло/ошибка. */
export async function setBgImageFromFile(file: File): Promise<boolean> {
  try {
    const d = await fileToDataUrl(file);
    localStorage.setItem(K_IMG, d);
    applyBgCustom();
    return true;
  } catch {
    return false;
  }
}
