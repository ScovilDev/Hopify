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

  // Десктоп-хост обрезает окно острова регионом ровно по пилюле —
  // сообщаем ему геометрию .island (CSS px, хост пересчитает в DPI-пиксели).
  useEffect(() => {
    const cmd = (window as any).desktop_cmd;
    if (typeof cmd !== 'function') return;
    const el = document.querySelector('.island');
    if (!el) return;
    const report = () => {
      const r = el.getBoundingClientRect();
      const rad = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
      const pad = 12; // место под тень пилюли
      cmd(`region:${r.left - pad},${r.top - pad},${r.width + pad * 2},${r.height + pad * 2},${rad}`);
    };
    const ro = new ResizeObserver(report);
    ro.observe(el);
    report();
    window.addEventListener('resize', report);
    return () => { ro.disconnect(); window.removeEventListener('resize', report); };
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
