import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import IslandView from './components/IslandView';
import { onIslandState, readIslandState, type IslandState } from './lib/islandBus';
import 'material-symbols/index.css';
import '@fontsource/unbounded/600.css';
import '@fontsource/unbounded/800.css';
import '@fontsource/manrope/400.css';
import '@fontsource/manrope/600.css';
import '@fontsource/manrope/800.css';
import './styles.css';

/**
 * Dynamic Island — отдельная страница (Tauri-окно island.html):
 * прозрачный фон, always-on-top, без декораций. Состояние получает
 * по BroadcastChannel/localStorage от главного окна плеера.
 */
function IslandApp() {
  const [state, setState] = useState<IslandState | null>(() => readIslandState());

  useEffect(() => {
    const off = onIslandState(setState);
    return off;
  }, []);

  useEffect(() => {
    // В Tauri-окне фон обязан быть полностью прозрачным
    document.body.style.background = 'transparent';
    document.documentElement.style.background = 'transparent';
  }, []);

  // Десктоп-хост обрезает окно острова регионом ровно по пилюле.
  // Шлём геометрию КАЖДЫЙ кадр (с дедупом по строке): hover-анимация меняет
  // и размер, и border-radius (999px -> 30px), ResizeObserver радиус не видит —
  // регион отставал от пилюли и углы выглядели прямоугольными.
  useEffect(() => {
    const cmd = (window as any).desktop_cmd;
    if (typeof cmd !== 'function') return;
    let raf = 0;
    let last = '';
    const tick = () => {
      const el = document.querySelector('.island');
      if (el) {
        const r = el.getBoundingClientRect();
        let rad = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
        const pad = 6; // чуть места под тень пилюли
        let x0 = r.left - pad, y0 = r.top - pad, x1 = r.right + pad, y1 = r.bottom + pad;
        // Маскот заглядывает из-за острова: регион расширяем до его зоны над пилюлей
        const mel = document.querySelector('.island-mascot');
        if (mel) {
          const mop = parseFloat(getComputedStyle(mel).opacity || '0');
          if (mop > 0.05) {
            const m = mel.getBoundingClientRect();
            if (m.height > 0 && m.top < y0) {
              x0 = Math.min(x0, m.left - pad); y0 = Math.min(y0, m.top - pad);
              x1 = Math.max(x1, m.right + pad); y1 = Math.max(y1, m.bottom + pad);
              rad = Math.min(rad, 16);
            }
          }
        }
        const msg = `region:${x0},${y0},${x1 - x0},${y1 - y0},${rad}`;
        if (msg !== last) { last = msg; cmd(msg); }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [state]);

  if (!state) {
    return (
      <div className="island-page">
        <IslandView state={{ track: null, playing: false, position: 0, duration: 0, repeatOne: false, shuffle: false, volume: 0.85 }} />
      </div>
    );
  }
  return <div className="island-page"><IslandView state={state} /></div>;
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode><IslandApp /></React.StrictMode>,
);
