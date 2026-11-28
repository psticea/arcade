/**
 * COIL's palette: a jade snake on a lacquered night-garden board.
 *
 * Deliberately not neon. Colour is matte and material — lacquer, brass, jade,
 * pearl, ember — and light comes from the things that matter (the ember's warm
 * pool, the bank's gold ring), never from a glow on every line. The two pickups
 * differ in shape and temperature as well as hue, so they read in greyscale.
 */
export const PALETTE = {
  bgTop: '#14201f',
  bgBottom: '#060b0b',
  lamp: 'rgba(255, 214, 150, 0.07)',

  tray: '#101c1a',
  cellA: '#172826',
  cellB: '#1b2e2b',
  seam: 'rgba(0, 0, 0, 0.28)',
  stud: 'rgba(240, 220, 170, 0.05)',

  rimDark: '#2e2213',
  rimMid: '#8a6a3a',
  rimLight: '#e0c084',

  // Jade, cooling.
  jadeOutline: '#0c2e22',
  jadeBody: '#3fb27c',
  jadeLight: '#a6ebc4',
  jadeSpot: '#23704f',

  // Gold, halfway hot.
  goldOutline: '#4a3610',
  goldBody: '#e6c14a',
  goldLight: '#fff1b8',
  goldSpot: '#a8812a',

  // Ember, at full heat.
  emberOutline: '#4e1d0e',
  emberBody: '#ff8f4a',
  emberLight: '#ffe2bd',
  emberSpot: '#c24d22',

  eyeWhite: '#fbf6ea',
  pupil: '#10110f',
  tongue: '#e8475a',

  hotCore: '#fff3cc',
  hotMid: '#ffb347',
  hotEdge: '#f2572a',
  hotDeep: '#8f2116',

  pearlLight: '#f6f9ff',
  pearlMid: '#c3d6ec',
  pearlShade: '#6c8db2',

  gold: '#f3d27a',
  goldDeep: '#b8873a',
  text: '#f6ecd8',
  textDim: 'rgba(246, 236, 216, 0.55)',
  danger: '#ff5a4f',
  phase: '#d6f1ff',
} as const

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** Blend two hex colours; t = 0 gives `a`, 1 gives `b`. */
export function mixHex(a: string, b: string, t: number): string {
  const [ar, ag, ab] = hexToRgb(a)
  const [br, bg, bb] = hexToRgb(b)
  const k = Math.max(0, Math.min(1, t))
  const r = Math.round(ar + (br - ar) * k)
  const g = Math.round(ag + (bg - ag) * k)
  const bl = Math.round(ab + (bb - ab) * k)
  return `rgb(${r}, ${g}, ${bl})`
}
