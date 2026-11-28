import { css, mixRgb, shade, type Rgb } from '../../../lib/colour.ts'
import type { BiomeId } from '../simulation.ts'

/**
 * DESCENT biome palettes.
 *
 * Rather than cold neon-on-black wireframes, each cavern belongs to a painted
 * subterranean biome with warm readable rock, distinct mineral light, and rich
 * atmospheric depth — opening in a sunlit limestone grotto and descending into
 * amethyst crystal vaults, turquoise cisterns, bioluminescent mushroom hollows,
 * and glowing basalt magma rifts.
 */

export { css, mixRgb, shade, type Rgb }

interface BiomeTheme {
  rock: Rgb
  rockDark: Rgb
  rim: Rgb
  haze: Rgb
  ambient: Rgb
  seam: Rgb
  accent: Rgb
  skyTop: Rgb
  skyBottom: Rgb
}

const BIOMES: Record<BiomeId, BiomeTheme> = {
  // Cavern 1: warm sunlit limestone & mossy grotto (inspired by BALLAST daylight + WADDLE warmth)
  grotto: {
    rock: [174, 158, 138],
    rockDark: [42, 36, 44],
    rim: [242, 224, 186],
    haze: [64, 82, 92],
    ambient: [164, 162, 154],
    seam: [108, 214, 166],
    accent: [255, 224, 150],
    skyTop: [46, 68, 76],
    skyBottom: [24, 34, 46],
  },
  // Cavern 2: luminous amethyst & quartz crystal vault
  crystal: {
    rock: [148, 138, 168],
    rockDark: [34, 28, 48],
    rim: [218, 206, 244],
    haze: [58, 48, 86],
    ambient: [144, 136, 174],
    seam: [168, 132, 255],
    accent: [122, 226, 255],
    skyTop: [36, 30, 62],
    skyBottom: [20, 18, 38],
  },
  // Cavern 3: flooded mossy cistern & aquamarine pools
  cistern: {
    rock: [134, 162, 156],
    rockDark: [26, 40, 44],
    rim: [198, 232, 224],
    haze: [42, 76, 84],
    ambient: [138, 160, 166],
    seam: [94, 228, 212],
    accent: [168, 240, 226],
    skyTop: [28, 58, 66],
    skyBottom: [16, 32, 40],
  },
  // Cavern 4: warm ochre sandstone & golden glowing mushroom hollow
  hollow: {
    rock: [176, 138, 114],
    rockDark: [44, 28, 30],
    rim: [244, 204, 164],
    haze: [72, 50, 56],
    ambient: [152, 132, 126],
    seam: [255, 198, 98],
    accent: [255, 146, 112],
    skyTop: [52, 34, 42],
    skyBottom: [28, 18, 26],
  },
  // Cavern 5+: deep volcanic basalt & glowing magma rift
  magma: {
    rock: [168, 114, 96],
    rockDark: [38, 20, 24],
    rim: [248, 186, 138],
    haze: [72, 36, 44],
    ambient: [146, 114, 112],
    seam: [255, 128, 72],
    accent: [255, 196, 98],
    skyTop: [54, 26, 32],
    skyBottom: [26, 12, 18],
  },
}

export interface CavernPalette {
  rock: Rgb
  rockDark: Rgb
  rim: Rgb
  haze: Rgb
  ambient: Rgb
  seam: Rgb
  accent: Rgb
  skyTop: Rgb
  skyBottom: Rgb
  biome: BiomeId
  /** 0..1 how deep into the run we are, for anything that just needs a dial. */
  depth: number
}

function copyRgb(out: Rgb, src: Rgb): void {
  out[0] = src[0]
  out[1] = src[1]
  out[2] = src[2]
}

export function createCavernPalette(): CavernPalette {
  return {
    rock: [0, 0, 0],
    rockDark: [0, 0, 0],
    rim: [0, 0, 0],
    haze: [0, 0, 0],
    ambient: [0, 0, 0],
    seam: [0, 0, 0],
    accent: [0, 0, 0],
    skyTop: [0, 0, 0],
    skyBottom: [0, 0, 0],
    biome: 'grotto',
    depth: 0,
  }
}

export function sampleCavernPalette(
  out: CavernPalette,
  cavern: number,
  biome: BiomeId = 'grotto',
): CavernPalette {
  const theme = BIOMES[biome]
  // Deeper cycles gently darken ambient light so the lamp carries more weight,
  // while keeping every cavern warm and legible.
  const deepDarken = Math.min(0.22, Math.max(0, (cavern - 4) * 0.025))
  copyRgb(out.rock, theme.rock)
  copyRgb(out.rockDark, theme.rockDark)
  copyRgb(out.rim, theme.rim)
  copyRgb(out.haze, theme.haze)
  mixRgb(theme.ambient, theme.rockDark, deepDarken, out.ambient)
  copyRgb(out.seam, theme.seam)
  copyRgb(out.accent, theme.accent)
  copyRgb(out.skyTop, theme.skyTop)
  copyRgb(out.skyBottom, theme.skyBottom)
  out.biome = biome
  out.depth = Math.min(1, cavern / 14)
  return out
}

/** The drone's warm lamp, exhaust, and the three approach states of a pad. */
export const LAMP: Rgb = [255, 240, 206]
export const EXHAUST: Rgb = [255, 182, 86]
export const EXHAUST_HARD: Rgb = [255, 118, 62]
export const APPROACH_GOOD: Rgb = [86, 245, 168]
export const APPROACH_FAIR: Rgb = [255, 204, 88]
export const APPROACH_BAD: Rgb = [255, 84, 102]

/** Warm expedition brass-and-ivory probe hull with crisp ink contour. */
export const HULL: Rgb = [244, 234, 214]
export const HULL_BRASS: Rgb = [226, 164, 78]
export const HULL_DARK: Rgb = [52, 48, 62]
export const HULL_INK: Rgb = [22, 18, 28]
export const VISOR_GLOW: Rgb = [255, 244, 214]

/** Pad worth, as colour + luminance: warm sky depot, bright lavender, rich gold. */
export const TIER_1: Rgb = [122, 218, 252]
export const TIER_3: Rgb = [206, 162, 255]
export const TIER_8: Rgb = [255, 210, 92]

export function tierColour(multiplier: number): Rgb {
  return multiplier >= 8 ? TIER_8 : multiplier >= 3 ? TIER_3 : TIER_1
}

/** Colour for the current approach quality. Paired with shape cues for greyscale. */
export function approachColour(quality: number): Rgb {
  return quality > 0.66 ? APPROACH_GOOD : quality > 0.33 ? APPROACH_FAIR : APPROACH_BAD
}
