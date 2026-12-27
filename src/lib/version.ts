/**
 * Версия приложения. Ветка 1.1.x шла бетами (1.1.0-beta.N), с 1.2.0 — стабильные релизы.
 * При выпуске: бампни APP_VERSION здесь (и "version" в package.json),
 * пересобери, обнови update-server/latest.json (версия, размеры, чейнджлог).
 */
export const APP_VERSION = '1.2.0';

/** Человеческая подпись: '1.1.0-beta' -> 'Beta 1.1.0', '1.1.0-beta.2' -> 'Beta 1.1.0.2' */
export function formatVersion(v: string): string {
  const m = v.match(/^(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/);
  if (!m) return v;
  const core = `${m[1]}.${m[2]}.${m[3]}`;
  if (!m[4]) return core;
  const suffix = m[4].replace(/^beta\.?/i, '').replace(/^beta/i, '');
  return `Beta ${core}${suffix ? `.${suffix}` : ''}`;
}

/** -1/0/1: больше/равно/меньше. Релиз > его беты (1.1.0 > 1.1.0-beta). */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string) => {
    const m = v.match(/^(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/);
    if (!m) return { core: [0, 0, 0], pre: '' };
    return { core: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] || '' };
  };
  const pa = parse(a), pb = parse(b);
  for (let i = 0; i < 3; i++) {
    if (pa.core[i] !== pb.core[i]) return pa.core[i] > pb.core[i] ? 1 : -1;
  }
  if (pa.pre === pb.pre) return 0;
  if (!pa.pre) return 1;
  if (!pb.pre) return -1;
  return pa.pre > pb.pre ? 1 : -1;
}
