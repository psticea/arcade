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
  /** Shallow turquoise surf halo hugging the coastline. */
  shallow: string
  /** Warm sunlit claimed sand fill and subtle ripple/accent colour. */
  sand: string
  sandAccent: string
  sandDetail: string
  /** Seafoam highlight just inside the coastline. */
  foam: string
  /** Banner & progress bar accent. */
  accent: string
}

const SANDBAR: Biome = {
  name: 'SUNLIT SANDBAR',
  seaInner: '#1a6885',
  seaOuter: '#10465e',
  shallow: '#35a6b8',
  sand: '#f3dc9e',
  sandAccent: '#e6c77e',
  sandDetail: '#d5a864',
  foam: '#fffaf0',
  accent: '#f4b942',
}

export const BIOMES: readonly Biome[] = [
  SANDBAR,
  {
    name: 'CORAL ATOLL',
    seaInner: '#16606e',
    seaOuter: '#0d3f4d',
    shallow: '#36a89e',
    sand: '#f7d6c4',
    sandAccent: '#e8baa4',
    sandDetail: '#d48d72',
    foam: '#fff7f2',
    accent: '#ff8a65',
  },
  {
    name: 'LIMESTONE COVE',
    seaInner: '#1c5782',
    seaOuter: '#12385c',
    shallow: '#459ec4',
    sand: '#e5edd2',
    sandAccent: '#d1deba',
    sandDetail: '#9db582',
    foam: '#f9fcf2',
    accent: '#7cd472',
  },
  {
    name: 'AMBER LAGOON',
    seaInner: '#1f4e78',
    seaOuter: '#133154',
    shallow: '#4794b8',
    sand: '#f7d996',
    sandAccent: '#e8c174',
    sandDetail: '#cc9449',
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
