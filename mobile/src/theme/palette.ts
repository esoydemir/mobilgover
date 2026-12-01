/**
 * Açık ve koyu görünümün tek renk kaynağı. Anlamlar iki görünümde aynıdır; yalnız değerler değişir.
 * Ortak tasarım dili: yumuşak ışıklı zemin, beyaz iç içe yüzeyler, tek koyu karar düğmesi.
 * `accent` birincil işlem ve seçim dolgusu (açıkta siyah, koyuda beyaz); `ink` onun üstündeki yazı.
 * `neon` GoverHub sarısı: yalnız bugün, sıradaki iş ve tamamlama anı; üstünde yazı her zaman `onNeon`.
 * `lime` "uygun / yolunda" yeşilidir: metin, simge, çizgi.
 */
export const LIGHT = {
  bg: '#E9EDF2', page: '#DDE3EB', card: '#FFFFFF', sheet: '#FFFFFF', chip: '#F3F6F9', tile: '#EBF0F5',
  accent: '#0D0E11', accentHover: '#23262D', lime: '#1F6B33', ink: '#FFFFFF',
  neon: '#E6EF00', onNeon: '#03132B', brand: '#03132B',
  t1: '#14161B', t2: '#3B4250', t3: '#566072',
  bd: '#E4E9F0', bds: '#C9D1DC', track: '#DFE5ED', ringIdle: '#97A2B3',
  crit: '#B3261E', warn: '#7D5700', info: '#1B4FC4',
  glass: 'rgba(255,255,255,0.78)', shadow: 'rgba(60,80,120,0.16)',
  glowCool: '#B9DCF6', glowWarm: '#F3D9CB', glowNeutral: '#EEF4FA',
} as const;
export type ColorName = keyof typeof LIGHT;
export const DARK: Record<ColorName, string> = {
  bg: '#0F1115', page: '#08090C', card: '#1B1E25', sheet: '#181B21', chip: '#242832', tile: '#2B303B',
  accent: '#F4F6FA', accentHover: '#FFFFFF', lime: '#7FD694', ink: '#0D0E11',
  neon: '#E6EF00', onNeon: '#03132B', brand: '#03132B',
  t1: '#F2F4F8', t2: '#C3C9D4', t3: '#99A2B2',
  bd: '#2C313C', bds: '#414857', track: '#2F3440', ringIdle: '#636C7E',
  crit: '#FF958C', warn: '#F7C455', info: '#93BEFA',
  glass: 'rgba(27,30,37,0.82)', shadow: 'rgba(0,0,0,0.45)',
  glowCool: '#17314A', glowWarm: '#3A2620', glowNeutral: '#1C222B',
};
