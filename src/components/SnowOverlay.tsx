import { useEffect, useRef, useState } from 'react';
import { Icon } from './ui';

/* ───────────────────────── Настройки зимы ───────────────────────── */
const K_SNOW = 'hopify:snow-on';
const K_MASCOT = 'hopify:mascot-on';
const PREFS_EVENT = 'hopify:winter-prefs';

export function snowEnabledPref(): boolean {
  try { return localStorage.getItem(K_SNOW) !== '0'; } catch { return true; }
}
export function mascotEnabledPref(): boolean {
  try { return localStorage.getItem(K_MASCOT) !== '0'; } catch { return true; }
}
function setPref(key: string, on: boolean) {
  try { localStorage.setItem(key, on ? '1' : '0'); } catch { /* noop */ }
  window.dispatchEvent(new Event(PREFS_EVENT));
}
export function setSnowEnabled(on: boolean) { setPref(K_SNOW, on); }
export function setMascotEnabled(on: boolean) { setPref(K_MASCOT, on); }

export function WinterCard() {
  const [snow, setSnow] = useState(() => snowEnabledPref());
  const [mascot, setMascot] = useState(() => mascotEnabledPref());
  return (
    <section className="card">
      <h3><Icon name="ac_unit" />Зима и маскот</h3>
      <label className="switch big"><input type="checkbox" checked={snow}
        onChange={e => { setSnow(e.target.checked); setSnowEnabled(e.target.checked); }} />Снег на интерфейсе — налипает на кнопки и карточки, стирается курсором</label>
      <label className="switch big"><input type="checkbox" checked={mascot}
        onChange={e => { setMascot(e.target.checked); setMascotEnabled(e.target.checked); }} />Маскот — пиксельный дружок, который бродит внизу приложения и заглядывает из Dynamic Island</label>
      <p className="muted">Снег собирается на верхних краях кнопок и панелей — поводи курсором, чтобы смахнуть. Маскот бродит внизу приложения; ткни по нему — убежит и может в ответ кинуть снежок.</p>
    </section>
  );
}

/* ───────────────────────── Пиксельный маскот ───────────────────────── */
/** Тело рисуется кодом по карте (L — верхняя грань, B — тело, D — тень/ноги). */
const BODY_MAP = [
  '..LLLLLLLLLLL..',
  '..BBBBBBBBBBB..',
  '..BBBBBBBBBBB..',
  '..BBBBBBBBBBB..',
  '.BBBBBBBBBBBBB.',
  '.BBBBBBBBBBBBB.',
  '..BBBBBBBBBBB..',
  '..BBBBBBBBBBB..',
  '..DDDDDDDDDDD..',
];
const COLS: Record<string, string> = { L: '#ffa15c', B: '#f2813f', D: '#dd6f31' };
const LEG_COLS = [2, 5, 8, 11];

interface Flake { x: number; y: number; r: number; vy: number; phase: number; }
interface Spray { x: number; y: number; vx: number; vy: number; life: number; max: number; }
interface Ball { x: number; y: number; vx: number; vy: number; t: number; dur: number; }
interface Decal { x: number; y: number; born: number; blobs: { dx: number; dy: number; r: number }[]; }
interface Ledge { key: object; left: number; top: number; right: number; bottom: number; w: number; }
const GROUND = { ground: true } as unknown as object;

const LEDGE_SEL = 'button, .card, .entry-card, .modal, .track-row, .theme-opt, .track-card, .mode-card, .playerbar, .topnav, .search-box, .stat-card, .tier, .side-card, .profile-head, .hero';
const COL_W = 6;
const MAX_CAP = 13;
const GRAV = 1000;

type MascotState = 'idle' | 'walk' | 'flee' | 'throw';

export default function SnowOverlay() {
  const ref = useRef<HTMLCanvasElement>(null);
  const [snowOn, setSnowOn] = useState(snowEnabledPref);
  const [mascotOn, setMascotOn] = useState(mascotEnabledPref);

  useEffect(() => {
    const fn = () => { setSnowOn(snowEnabledPref()); setMascotOn(mascotEnabledPref()); };
    window.addEventListener(PREFS_EVENT, fn);
    return () => window.removeEventListener(PREFS_EVENT, fn);
  }, []);

  useEffect(() => {
    if (!snowOn && !mascotOn) return;
    const canvas = ref.current;
    if (!canvas) return;
    const rawCtx = canvas.getContext('2d');
    if (!rawCtx) return;
    const ctx: CanvasRenderingContext2D = rawCtx;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    let W = window.innerWidth, H = window.innerHeight;
    let raf = 0;
    let last = performance.now();
    const mouse = { x: -9999, y: -9999, last: 0 };
    const heights = new Map<object, Float32Array>();
    let ledges: Ledge[] = [];
    let groundH = new Float32Array(Math.ceil(W / COL_W));
    const flakes: Flake[] = [];
    const sprays: Spray[] = [];
    const balls: Ball[] = [];
    const decals: Decal[] = [];

    const rand = (a: number, b: number) => a + Math.random() * (b - a);

    function spawnFlake(f: Flake, anywhere = false) {
      f.x = rand(0, W);
      f.y = anywhere ? rand(0, H) : rand(-30, -6);
      f.r = rand(1.4, 3.4);
      f.vy = rand(26, 64);
      f.phase = rand(0, Math.PI * 2);
    }
    function resetFlakes(anywhere: boolean) {
      const n = Math.max(50, Math.min(170, Math.round(W / 9)));
      flakes.length = 0;
      for (let i = 0; i < n; i++) {
        const f: Flake = { x: 0, y: 0, r: 2, vy: 40, phase: 0 };
        spawnFlake(f, anywhere);
        flakes.push(f);
      }
    }

    function ensureHeights(key: object, w: number): Float32Array {
      const cols = Math.max(1, Math.ceil(w / COL_W));
      const ex = heights.get(key);
      if (ex && ex.length === cols) return ex;
      const arr = new Float32Array(cols);
      if (ex) arr.set(ex.subarray(0, Math.min(ex.length, cols)));
      heights.set(key, arr);
      return arr;
    }

    // Позиции известных элементов — дёшево перемерить на каждый кадр скролла:
    // тогда шапки едут вместе с контентом и не отстают/не растягиваются.
    function measureLedges() {
      for (const l of ledges) {
        if (l.key === GROUND) { l.left = 0; l.top = H; l.right = W; l.bottom = H; l.w = W; continue; }
        const r = (l.key as Element).getBoundingClientRect();
        l.left = r.left; l.top = r.top; l.right = r.right; l.bottom = r.bottom; l.w = r.width;
      }
      if (groundH.length !== Math.ceil(W / COL_W)) {
        const nh = new Float32Array(Math.ceil(W / COL_W));
        nh.set(groundH.subarray(0, Math.min(groundH.length, nh.length)));
        groundH = nh;
      }
    }
    // Список элементов пересобираем реже (новые экраны/контент): добавляем новые, чистим удалённые.
    // Элементы вне экрана НЕ выбрасываем — снег на них должен сохраняться при возврате скроллом.
    function discoverLedges() {
      ledges = ledges.filter(l => l.key === GROUND || (l.key as Element).isConnected);
      const have = new Set(ledges.map(l => l.key));
      document.querySelectorAll(LEDGE_SEL).forEach(elm => {
        if (have.has(elm)) return;
        const r = elm.getBoundingClientRect();
        if (r.width < 26 || r.height < 14) return;
        ensureHeights(elm, r.width);
        ledges.push({ key: elm, left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: r.width });
      });
      if (!ledges.some(l => l.key === GROUND)) {
        ledges.push({ key: GROUND, left: 0, top: H, right: W, bottom: H, w: W });
      }
      measureLedges();
    }

    function arrOf(l: Ledge): Float32Array {
      return l.key === GROUND ? groundH : ensureHeights(l.key, l.w);
    }

    function deposit(l: Ledge, fx: number) {
      const arr = arrOf(l);
      const col = Math.floor((fx - l.left) / COL_W);
      if (col >= 0 && col < arr.length) arr[col] = Math.min(MAX_CAP, arr[col] + 0.55);
    }

    function spawnSpray(x: number, y: number, n: number, spread = 90) {
      for (let i = 0; i < n; i++) {
        sprays.push({
          x: x + rand(-8, 8), y,
          vx: rand(-spread, spread), vy: rand(-70, 10),
          life: 0, max: rand(0.35, 0.8),
        });
      }
    }

    /* ── маскот ── */
    const m = {
      x: 130, dir: 1, phase: 0,
      state: 'walk' as MascotState, t: 3,
      targetX: 400,
      blinking: false, blinkT: 2.4,
      hopT: 0, hopDur: 0.45,
    };
    const feetY = () => H - 4;

    function doThrow(tx: number, ty: number, asState = true) {
      const hx = m.x + m.dir * 27;
      const hy = feetY() - 36;
      const T = rand(0.5, 0.7);
      balls.push({
        x: hx, y: hy,
        vx: (tx - hx) / T,
        vy: (ty - hy) / T - 0.5 * GRAV * T,
        t: 0, dur: T + 0.25,
      });
      if (asState) { m.state = 'throw'; m.t = 0.45; }
    }

    function startFlee(fromX?: number) {
      m.dir = m.x <= (fromX ?? mouse.x) ? -1 : 1;
      m.state = 'flee';
      m.t = 0.55;
      spawnSpray(m.x, feetY() - 2, 7, 130);
    }

    function pickNext() {
      const r = Math.random();
      if (r < 0.55) {
        m.targetX = rand(50, W - 50);
        m.dir = m.targetX >= m.x ? 1 : -1;
        m.state = 'walk';
        m.t = 6;
      } else if (r < 0.75) {
        m.hopT = m.hopDur;
        m.state = 'idle';
        m.t = rand(1.2, 2.6);
      } else {
        m.state = 'idle';
        m.t = rand(1.4, 3.2);
      }
    }

    function drawMascot() {
      const u = 3.4;
      const hopY = m.hopT > 0 ? -15 * Math.sin(Math.PI * (1 - m.hopT / m.hopDur)) : 0;
      const moving = m.state === 'walk' || m.state === 'flee';
      const bodyH = 9 * u;
      const legMax = 3 * u;
      ctx.save();
      ctx.translate(m.x, feetY() + hopY);
      ctx.scale(m.dir, 1);
      if (m.state === 'throw') ctx.scale(1, 0.93);
      const ox = -7.5 * u;
      const oy = -(bodyH + legMax);
      // белая «наклейка»-обводка
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      const cell = (x: number, y: number, w: number, h: number) => ctx.fillRect(ox + x, oy + y, w, h);
      for (let ry = 0; ry < BODY_MAP.length; ry++) {
        const row = BODY_MAP[ry];
        for (let rx = 0; rx < row.length; rx++) {
          if (row[rx] === '.') continue;
          cell(rx * u - 1.1, ry * u - 1.1, u + 2.2, u + 2.2);
        }
      }
      // ноги (шаг — поочерёдно)
      LEG_COLS.forEach((lx, i) => {
        const lift = moving ? (Math.sin(m.phase + (i % 2) * Math.PI) > 0 ? 0.85 * u : 0) : 0;
        const lh = legMax - lift;
        ctx.fillStyle = 'rgba(255,255,255,0.95)';
        ctx.fillRect(ox + lx * u - 1.1, oy + bodyH - 1, 2 * u + 2.2, lh + 1.6);
        ctx.fillStyle = COLS.D;
        ctx.fillRect(ox + lx * u, oy + bodyH, 2 * u, lh);
      });
      // тело
      for (let ry = 0; ry < BODY_MAP.length; ry++) {
        const row = BODY_MAP[ry];
        for (let rx = 0; rx < row.length; rx++) {
          const ch = row[rx];
          if (ch === '.') continue;
          ctx.fillStyle = COLS[ch];
          ctx.fillRect(ox + rx * u, oy + ry * u, u + 0.6, u + 0.6);
        }
      }
      // глаза (смотрят на курсор, моргают)
      if (!m.blinking) {
        const look = Math.max(-1, Math.min(1, (mouse.x - m.x) / 260)) * u * 0.7;
        ctx.fillStyle = '#191009';
        ctx.fillRect(ox + 4 * u + look, oy + 3 * u, 2 * u, 3 * u);
        ctx.fillRect(ox + 9 * u + look, oy + 3 * u, 2 * u, 3 * u);
      }
      ctx.restore();
    }

    /* ──pointer ── */
    function eraseAt(mx: number, my: number, power: number) {
      if (!snowOn) return;
      for (const l of ledges) {
        if (mx < l.left - 52 || mx > l.right + 52) continue;
        if (my < l.top - 30 || my > l.top + 20) continue;
        const arr = arrOf(l);
        const c0 = Math.max(0, Math.floor((mx - 46 - l.left) / COL_W));
        const c1 = Math.min(arr.length - 1, Math.ceil((mx + 46 - l.left) / COL_W));
        for (let i = c0; i <= c1; i++) {
          const cx = l.left + i * COL_W + COL_W / 2;
          const fall = 1 - Math.abs(cx - mx) / 46;
          if (fall <= 0) continue;
          const before = arr[i];
          arr[i] = Math.max(0, arr[i] - power * fall);
          if (before > 0 && arr[i] < before && Math.random() < 0.3) {
            spawnSpray(mx + rand(-14, 14), l.top - arr[i] - 1, 1, 60);
          }
        }
      }
    }

    const onMove = (e: PointerEvent) => {
      const px = e.clientX, py = e.clientY;
      const speed = Math.hypot(px - mouse.x, py - mouse.y);
      mouse.x = px; mouse.y = py; mouse.last = performance.now();
      eraseAt(px, py, 1.6 + Math.min(2.4, speed / 60));
    };
    const onDown = (e: PointerEvent) => {
      eraseAt(e.clientX, e.clientY, 5);
      if (!mascotOn) return;
      const fy = feetY();
      if (Math.abs(e.clientX - m.x) < 40 && e.clientY > fy - 60 && e.clientY < fy + 10) {
        startFlee(e.clientX);
        if (Math.random() < 0.6) doThrow(e.clientX, e.clientY, false);
      }
    };
    const onResize = () => {
      W = window.innerWidth; H = window.innerHeight;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      discoverLedges();
    };

    /* ── цикл ── */
    function frame(now: number) {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const t = now / 1000;
      ctx.clearRect(0, 0, W, H);

      if (snowOn) {
        const wind = Math.sin(t * 0.13) * 10;
        ctx.fillStyle = 'rgba(255,255,255,0.92)';
        for (const f of flakes) {
          f.y += f.vy * dt;
          f.x += (Math.sin(t * 0.9 + f.phase) * 14 + wind) * dt;
          if (f.x < -6) f.x = W + 6; else if (f.x > W + 6) f.x = -6;
          let landed = false;
          for (const l of ledges) {
            if (f.x >= l.left - 1 && f.x <= l.right + 1 && f.y >= l.top - f.r && f.y <= l.top + 16) {
              deposit(l, f.x);
              landed = true;
              break;
            }
          }
          if (landed || f.y > H + 8) spawnFlake(f);
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
          ctx.fill();
        }
        // снежные шапки на верхних краях
        ctx.fillStyle = 'rgba(238,246,255,0.96)';
        for (const l of ledges) {
          if (l.top > H + 24 || l.bottom < -24) continue;
          const arr = arrOf(l);
          let any = false;
          for (let i = 0; i < arr.length; i++) if (arr[i] > 0.3) { any = true; break; }
          if (!any) continue;
          const right = Math.min(l.right, l.left + arr.length * COL_W);
          ctx.beginPath();
          ctx.moveTo(l.left, l.top + 2.5);
          ctx.lineTo(l.left, l.top - arr[0]);
          for (let i = 1; i < arr.length; i++) {
            const x = l.left + i * COL_W;
            if (x > right) break;
            ctx.lineTo(x, l.top - arr[i]);
          }
          ctx.lineTo(right, l.top - arr[arr.length - 1]);
          ctx.lineTo(right, l.top + 2.5);
          ctx.closePath();
          ctx.fill();
        }
        // брызги от стирания
        for (let i = sprays.length - 1; i >= 0; i--) {
          const p = sprays[i];
          p.life += dt;
          if (p.life >= p.max) { sprays.splice(i, 1); continue; }
          p.vy += 520 * dt;
          p.x += p.vx * dt; p.y += p.vy * dt;
          ctx.fillStyle = `rgba(255,255,255,${0.9 * (1 - p.life / p.max)})`;
          ctx.beginPath(); ctx.arc(p.x, p.y, 1.8, 0, Math.PI * 2); ctx.fill();
        }
      }

      if (mascotOn) {
        // моргание
        m.blinkT -= dt;
        if (m.blinkT <= 0) { m.blinking = !m.blinking; m.blinkT = m.blinking ? 0.13 : rand(2.2, 4.8); }
        if (m.hopT > 0) m.hopT -= dt;
        switch (m.state) {
          case 'idle':
            m.t -= dt;
            if (m.t <= 0) pickNext();
            break;
          case 'walk': {
            const sp = 64;
            m.phase += dt * 9;
            const dx = m.targetX - m.x;
            if (Math.abs(dx) < 7 || m.t <= 0) { m.state = 'idle'; m.t = rand(1.2, 3); }
            else { m.x += Math.sign(dx) * sp * dt; m.dir = dx > 0 ? 1 : -1; m.t -= dt; }
            break;
          }
          case 'flee':
            m.phase += dt * 24;
            m.x += m.dir * 400 * dt;
            m.t -= dt;
            if (m.t <= 0) { m.state = 'idle'; m.t = rand(0.8, 1.8); }
            break;
          case 'throw':
            m.t -= dt;
            if (m.t <= 0) { m.state = 'idle'; m.t = rand(1, 2.4); }
            break;
        }
        if (m.x < 36) { m.x = 36; m.dir = 1; }
        if (m.x > W - 36) { m.x = W - 36; m.dir = -1; }
        drawMascot();
      }

      // снежки и следы-всплески
      for (let i = balls.length - 1; i >= 0; i--) {
        const b = balls[i];
        b.t += dt;
        b.vy += GRAV * dt;
        b.x += b.vx * dt; b.y += b.vy * dt;
        if (b.t >= b.dur || b.y >= H - 4) {
          const sy = Math.min(b.y, H - 3);
          const blobs = [];
          for (let k = 0; k < 7; k++) blobs.push({ dx: rand(-16, 16), dy: rand(-5, 2), r: rand(2.5, 6.5) });
          decals.push({ x: b.x, y: sy, born: t, blobs });
          spawnSpray(b.x, sy - 4, 9, 120);
          balls.splice(i, 1);
          continue;
        }
        ctx.fillStyle = 'rgba(244,249,255,0.95)';
        ctx.beginPath(); ctx.arc(b.x, b.y, 4.6, 0, Math.PI * 2); ctx.fill();
      }
      for (let i = decals.length - 1; i >= 0; i--) {
        const d = decals[i];
        const a = 1 - (t - d.born) / 2.4;
        if (a <= 0) { decals.splice(i, 1); continue; }
        ctx.fillStyle = `rgba(244,249,255,${0.9 * a})`;
        for (const bl of d.blobs) {
          ctx.beginPath(); ctx.arc(d.x + bl.dx, d.y + bl.dy, bl.r, 0, Math.PI * 2); ctx.fill();
        }
      }
    }

    onResize();
    resetFlakes(true);
    discoverLedges();
    const refreshTimer = window.setInterval(discoverLedges, 1200);
    // Скролл: перемеряем позиции на ближайший кадр — шапки не отстают от контента
    let scrollQueued = false;
    const onScrollNow = () => {
      if (scrollQueued) return;
      scrollQueued = true;
      requestAnimationFrame(() => { scrollQueued = false; measureLedges(); });
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('scroll', onScrollNow, true);
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      window.clearInterval(refreshTimer);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('scroll', onScrollNow, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snowOn, mascotOn]);

  if (!snowOn && !mascotOn) return null;
  return <canvas ref={ref} className="snow-canvas" aria-hidden="true" />;
}
