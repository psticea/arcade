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
  // Cavern 1: warm sunlit limestone & mossy grotto (BALLAST daylight + WADDLE warmth)
  grotto: {
    rock: [178, 162, 140],
    rockDark: [44, 38, 46],
    rim: [246, 228, 190],
    haze: [70, 88, 98],
    ambient: [172, 170, 162],
    seam: [108, 214, 166],
    accent: [255, 226, 154],
    skyTop: [54, 78, 86],
    skyBottom: [30, 44, 56],
  },
  // Cavern 2: luminous amethyst & quartz crystal vault (warm violet twilight, never near-black)
  crystal: {
    rock: [172, 158, 200],
    rockDark: [46, 38, 66],
    rim: [232, 220, 255],
    haze: [92, 78, 134],
    ambient: [182, 174, 210],
    seam: [184, 148, 255],
    accent: [138, 232, 255],
    skyTop: [74, 62, 118],
    skyBottom: [46, 38, 78],
  },
  // Cavern 3: flooded mossy cistern & glowing aquamarine pools
  cistern: {
    rock: [154, 184, 178],
    rockDark: [32, 50, 56],
    rim: [212, 242, 234],
    haze: [64, 108, 118],
    ambient: [174, 194, 196],
    seam: [104, 234, 218],
    accent: [176, 244, 230],
    skyTop: [48, 92, 104],
    skyBottom: [30, 60, 72],
  },
  // Cavern 4: warm lantern-lit ochre sandstone & golden glowing mushroom hollow
  hollow: {
    rock: [198, 158, 128],
    rockDark: [56, 36, 40],
    rim: [252, 216, 176],
    haze: [108, 74, 78],
    ambient: [188, 164, 152],
    seam: [255, 206, 108],
    accent: [255, 162, 122],
    skyTop: [88, 58, 66],
    skyBottom: [56, 38, 48],
  },
  // Cavern 5+: warm volcanic basalt lit from below by copper-amber magma glow
  magma: {
    rock: [192, 132, 108],
    rockDark: [54, 28, 34],
    rim: [255, 202, 150],
    haze: [112, 58, 56],
    ambient: [186, 148, 136],
    seam: [255, 142, 82],
    accent: [255, 206, 108],
    skyTop: [76, 42, 50],
    skyBottom: [106, 50, 44],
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
  // while keeping every biome warm, colourful and clearly readable.
  const deepDarken = Math.min(0.10, Math.max(0, (cavern - 5) * 0.014))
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
