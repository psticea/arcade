/**
 * CLEAVE palette: sunlit coral reefs & tidepools.
 *
 * Designed for high legibility in colour and greyscale:
 *   - Claimed land is bright warm sunlit sand (~80%+ luminance) with crisp ink coastlines.
 *   - Open water is deep sunlit teal-cerulean (~25–35% luminance) so boats, pearls,
 *     live lines, and jellyfish pop unmistakably off the sea.
 *   - Every character owns one signature hue never used by any biome's water or sand.
 */

export const INK = '#1d2b3a'
export const INK_SOFT = 'rgba(29, 43, 58, 0.32)'
export const WATER_SHADOW = 'rgba(7, 25, 38, 0.34)'
export const LAND_SHADOW = 'rgba(60, 42, 22, 0.24)'

export const BACKDROP_TOP = '#0f2d40'
export const BACKDROP_BOTTOM = '#081b28'

export interface Biome {
  name: string
  /** Deep open sea centre and edge. */
  seaInner: string
  seaOuter: string
  /** Deeper bathymetric trough tint & subtle underwater kelp/coral silhouettes. */
  seaDeep: string
  kelp: string
  /** Shallow turquoise surf halo hugging the coastline. */
  shallow: string
  /** Warm sunlit claimed sand fill and subtle ripple/accent colour. */
  sand: string
  sandAccent: string
  sandDetail: string
  /** Pre-claimed coral outcrop limestone rock tones. */
  rock: string
  rockLight: string
  rockShade: string
  /** Vibrant coral flora colours atop rock outcrops. */
  coralA: string
  coralB: string
  coralC: string
  /** Seafoam highlight just inside the coastline. */
  foam: string
  /** Banner & progress bar accent. */
  accent: string
}

const SANDBAR: Biome = {
  name: 'SUNLIT SANDBAR',
  seaInner: '#1e7794',
  seaOuter: '#114d66',
  seaDeep: '#0d3d54',
  kelp: '#135c66',
  shallow: '#43bcc9',
  sand: '#f4de9f',
  sandAccent: '#e6c87e',
  sandDetail: '#d4a660',
  rock: '#8d8c82',
  rockLight: '#b3b0a2',
  rockShade: '#62635c',
  coralA: '#ff6f61',
  coralB: '#ffa63b',
  coralC: '#42d4c2',
  foam: '#fffaf0',
  accent: '#f4b942',
}

export const BIOMES: readonly Biome[] = [
  SANDBAR,
  {
    name: 'CORAL ATOLL',
    seaInner: '#1a6e7c',
    seaOuter: '#0e4654',
    seaDeep: '#0a3642',
    kelp: '#13575c',
    shallow: '#3ec2b3',
    sand: '#f7d6c4',
    sandAccent: '#e8baa4',
    sandDetail: '#d48d72',
    rock: '#8c7d7c',
    rockLight: '#b5a3a0',
    rockShade: '#615456',
    coralA: '#ff7b89',
    coralB: '#ffd152',
    coralC: '#5ae0b8',
    foam: '#fff7f2',
    accent: '#ff8a65',
  },
  {
    name: 'LIMESTONE COVE',
    seaInner: '#216491',
    seaOuter: '#133e63',
    seaDeep: '#0e304f',
    kelp: '#1a5770',
    shallow: '#4eb2d4',
    sand: '#e6efd3',
    sandAccent: '#d1deba',
    sandDetail: '#9db582',
    rock: '#828e88',
    rockLight: '#a9b5ad',
    rockShade: '#58645f',
    coralA: '#ff825c',
    coralB: '#f7d454',
    coralC: '#6be09a',
    foam: '#f9fcf2',
    accent: '#7cd472',
  },
  {
    name: 'AMBER LAGOON',
    seaInner: '#235c8a',
    seaOuter: '#14385c',
    seaDeep: '#0f2b48',
    kelp: '#1a4c6b',
    shallow: '#52a7c9',
    sand: '#f7da97',
    sandAccent: '#e8c174',
    sandDetail: '#cc9449',
    rock: '#948675',
    rockLight: '#baa993',
    rockShade: '#695d4f',
    coralA: '#ff6978',
    coralB: '#ffb347',
    coralC: '#58d4e0',
    foam: '#fff9eb',
    accent: '#ffb347',
  },
] as const

export function biomeFor(level: number): Biome {
  return BIOMES[(level - 1) % BIOMES.length] ?? SANDBAR
}

/** Wooden boardwalk / jetty planks for walkable inland paths. */
export const BOARDWALK = '#c79258'
export const BOARDWALK_DARK = '#966534'

/** Live cast rope / wake line in the water. */
export const LINE_CORE = '#ff5738'
export const LINE_BRIGHT = '#ffd9cc'
export const LINE_DANGER = '#ff2636'

/** Boat / skiff. */
export const BOAT_HULL = '#fffaf2'
export const BOAT_SHADE = '#e6ddd0'
export const BOAT_TRIM = '#d9483b'
export const BOAT_CABIN = '#4dc4d6'
export const BOAT_SURGE = '#ffd84a'

/** Expressive jellyfish (Qix). */
export const JELLY_DOME = '#d46ef0'
export const JELLY_LIGHT = '#f5bfff'
export const JELLY_DEEP = '#8c31a8'
export const JELLY_ALERT = '#ff4a7a'
export const JELLY_SWEAT = '#8ee8ff'

/** Snappy shore crabs (Sparx). */
export const CRAB_SHELL = '#f25c2a'
export const CRAB_DARK = '#b83814'
export const CRAB_LIGHT = '#ff9766'

/** Shimmering sea pearls (Gems). */
export const PEARL_SHELL = '#f2a4b8'
export const PEARL_CORE = '#fff5bd'
export const PEARL_GOLD = '#ffd23f'

/** Preview & feedback accents. */
export const PREVIEW_FILL = 'rgba(255, 224, 128, 0.28)'
export const PREVIEW_STROKE = '#ffe080'
export const WARN_RED = '#ff4b4b'
export const GOOD_GREEN = '#6fe388'
export const GOLD = '#ffd447'

export const FONT = 'Inter, "Segoe UI", system-ui, sans-serif'
