import type { DefaultTreeAdapterMap } from 'parse5'
import { getAttribute, setAttribute } from './domutils'
import { EMAIL_BG_ATTR } from './emailBackground'

type Element = DefaultTreeAdapterMap['element']
type Node = DefaultTreeAdapterMap['node']
type Document = DefaultTreeAdapterMap['document']

// Marks an element whose own background colour is already dark - see
// markDarkBackgrounds for what is marked and why. The dark-mode stylesheet
// (DARK_MODE_RULES in entrypoints/popup/pages/DetailPage.tsx) renders a marked
// element, and its whole subtree, as-is so already-dark emails (Steam login
// notifications, dark-themed newsletters, dark headers/code blocks) aren't
// inverted into blinding white cards with vanished white logos.
export const EMAIL_DARK_ATTR = 'data-email-dark'

// Relative luminance (WCAG sRGB, 0 = black, 1 = white) at or below which a
// painted background counts as a dark surface.
//
// Why 0.10: dark mode applies `invert(1) hue-rotate(180deg) brightness(1.5)`
// to the host. Channel values at or below ~#55 (85 -> inverted 170 -> *1.5 =
// 255) clip all the way to pure #FFFFFF under that filter, and #555555 has
// relative luminance 0.091. Real dark email surfaces (#000..#404040, Steam's
// #212429 / #17191c / #1b2838, Discord's #313338, GitHub dark #0d1117, slate
// #334155) all sit well below 0.10, while saturated light-mode CTA blues/reds/
// greens (#0b57d0 Google blue = 0.115, #0078d4 Microsoft blue = 0.182,
// #2563eb = 0.146, #dc2626 = 0.165) sit above it.
export const DARK_LUMINANCE_THRESHOLD = 0.1

// Near-black luminance ceiling below which a standalone, image-less short-text
// widget (like a `#000000` `<td>` CTA button or circular step badge on a light
// email) would blend invisibly into the inverted-to-#000000 canvas (contrast <
// 1.3:1). Confirmed live on real Arc emails (`Move my setup to Dia`, `1`/`2`/
// `3` badges). Leaving those unmarked lets them invert into crisp white
// buttons/badges on black, while coloured dark surfaces (AO3 `#990000`, IBKR
// `#a02200`, Booking `#003B95`), blocks carrying images/logos (Steam, Vultr,
// Tripo3D `#000` header), code blocks (`<pre>`/`<code>`), and real dark copy
// cards (> 40 non-whitespace chars) still get marked.
const NEAR_BLACK_LUMINANCE = 0.015
const SHORT_WIDGET_TEXT_LIMIT = 40

type RGBA = { r: number; g: number; b: number; a: number }
type SurfaceInfo = { kind: 'dark'; luminance: number } | { kind: 'light' | 'none' }

// Inline/phrase tags are skipped as standalone dark surfaces: an inline CTA
// link like `<a style="background:#000; color:#fff">` on a white email should
// invert to a white button on the inverted-black canvas instead of turning
// into a black-on-black box with invisible edges. When such a link already
// lives inside a dark card (e.g. Steam's `<td bgcolor="#212429">`), the card
// itself is marked and covers the whole subtree.
const INLINE_NON_SURFACE_TAGS = new Set([
  'a',
  'button',
  'span',
  'strong',
  'em',
  'b',
  'i',
  'u',
  's',
  'small',
  'sub',
  'sup',
  'mark',
  'label',
  'font',
  'abbr',
  'cite',
  'q',
  'time',
])

const NON_CONTENT_TAGS = new Set(['style', 'script', 'title', 'noscript', 'template'])

// Standard CSS Color 4 named colours. Needed so both dark keywords (`black`,
// `navy`, `darkslategray`, ...) and explicit light keywords (`white`,
// `whitesmoke`, `ivory`, ...) classify accurately in a service worker with no
// DOM CSS engine.
const NAMED_COLORS: Record<string, string> = {
  aliceblue: '#f0f8ff',
  antiquewhite: '#faebd7',
  aqua: '#00ffff',
  aquamarine: '#7fffd4',
  azure: '#f0ffff',
  beige: '#f5f5dc',
  bisque: '#ffe4c4',
  black: '#000000',
  blanchedalmond: '#ffebcd',
  blue: '#0000ff',
  blueviolet: '#8a2be2',
  brown: '#a52a2a',
  burlywood: '#deb887',
  cadetblue: '#5f9ea0',
  chartreuse: '#7fff00',
  chocolate: '#d2691e',
  coral: '#ff7f50',
  cornflowerblue: '#6495ed',
  cornsilk: '#fff8dc',
  crimson: '#dc143c',
  cyan: '#00ffff',
  darkblue: '#00008b',
  darkcyan: '#008b8b',
  darkgoldenrod: '#b8860b',
  darkgray: '#a9a9a9',
  darkgreen: '#006400',
  darkgrey: '#a9a9a9',
  darkkhaki: '#bdb76b',
  darkmagenta: '#8b008b',
  darkolivegreen: '#556b2f',
  darkorange: '#ff8c00',
  darkorchid: '#9932cc',
  darkred: '#8b0000',
  darksalmon: '#e9967a',
  darkseagreen: '#8fbc8f',
  darkslateblue: '#483d8b',
  darkslategray: '#2f4f4f',
  darkslategrey: '#2f4f4f',
  darkturquoise: '#00ced1',
  darkviolet: '#9400d3',
  deeppink: '#ff1493',
  deepskyblue: '#00bfff',
  dimgray: '#696969',
  dimgrey: '#696969',
  dodgerblue: '#1e90ff',
  firebrick: '#b22222',
  floralwhite: '#fffaf0',
  forestgreen: '#228b22',
  fuchsia: '#ff00ff',
  gainsboro: '#dcdcdc',
  ghostwhite: '#f8f8ff',
  gold: '#ffd700',
  goldenrod: '#daa520',
  gray: '#808080',
  green: '#008000',
  greenyellow: '#adff2f',
  grey: '#808080',
  honeydew: '#f0fff0',
  hotpink: '#ff69b4',
  indianred: '#cd5c5c',
  indigo: '#4b0082',
  ivory: '#fffff0',
  khaki: '#f0e68c',
  lavender: '#e6e6fa',
  lavenderblush: '#fff0f5',
  lawngreen: '#7cfc00',
  lemonchiffon: '#fffacd',
  lightblue: '#add8e6',
  lightcoral: '#f08080',
  lightcyan: '#e0ffff',
  lightgoldenrodyellow: '#fafad2',
  lightgray: '#d3d3d3',
  lightgreen: '#90ee90',
  lightgrey: '#d3d3d3',
  lightpink: '#ffb6c1',
  lightsalmon: '#ffa07a',
  lightseagreen: '#20b2aa',
  lightskyblue: '#87cefa',
  lightslategray: '#778899',
  lightslategrey: '#778899',
  lightsteelblue: '#b0c4de',
  lightyellow: '#ffffe0',
  lime: '#00ff00',
  limegreen: '#32cd32',
  linen: '#faf0e6',
  magenta: '#ff00ff',
  maroon: '#800000',
  mediumaquamarine: '#66cdaa',
  mediumblue: '#0000cd',
  mediumorchid: '#ba55d3',
  mediumpurple: '#9370db',
  mediumseagreen: '#3cb371',
  mediumslateblue: '#7b68ee',
  mediumspringgreen: '#00fa9a',
  mediumturquoise: '#48d1cc',
  mediumvioletred: '#c71585',
  midnightblue: '#191970',
  mintcream: '#f5fffa',
  mistyrose: '#ffe4e1',
  moccasin: '#ffe4b5',
  navajowhite: '#ffdead',
  navy: '#000080',
  oldlace: '#fdf5e6',
  olive: '#808000',
  olivedrab: '#6b8e23',
  orange: '#ffa500',
  orangered: '#ff4500',
  orchid: '#da70d6',
  palegoldenrod: '#eee8aa',
  palegreen: '#98fb98',
  paleturquoise: '#afeeee',
  palevioletred: '#db7093',
  papayawhip: '#ffefd5',
  peachpuff: '#ffdab9',
  peru: '#cd853f',
  pink: '#ffc0cb',
  plum: '#dda0dd',
  powderblue: '#b0e0e6',
  purple: '#800080',
  rebeccapurple: '#663399',
  red: '#ff0000',
  rosybrown: '#bc8f8f',
  royalblue: '#4169e1',
  saddlebrown: '#8b4513',
  salmon: '#fa8072',
  sandybrown: '#f4a460',
  seagreen: '#2e8b57',
  seashell: '#fff5ee',
  sienna: '#a0522d',
  silver: '#c0c0c0',
  skyblue: '#87ceeb',
  slateblue: '#6a5acd',
  slategray: '#708090',
  slategrey: '#708090',
  snow: '#fffafa',
  springgreen: '#00ff7f',
  steelblue: '#4682b4',
  tan: '#d2b48c',
  teal: '#008080',
  thistle: '#d8bfd8',
  tomato: '#ff6347',
  turquoise: '#40e0d0',
  violet: '#ee82ee',
  wheat: '#f5deb3',
  white: '#ffffff',
  whitesmoke: '#f5f5f5',
  yellow: '#ffff00',
  yellowgreen: '#9acd32',
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v))
}

function parseHex(raw: string, allowBareHex: boolean): RGBA | null {
  let hex = raw
  if (hex.startsWith('#')) {
    hex = hex.slice(1)
  } else if (!allowBareHex) {
    return null
  }
  if (!/^[0-9a-f]+$/i.test(hex)) {
    return null
  }
  if (hex.length === 3 || hex.length === 4) {
    const r = parseInt(hex[0]! + hex[0]!, 16)
    const g = parseInt(hex[1]! + hex[1]!, 16)
    const b = parseInt(hex[2]! + hex[2]!, 16)
    const a = hex.length === 4 ? parseInt(hex[3]! + hex[3]!, 16) / 255 : 1
    return { r, g, b, a }
  }
  if (hex.length === 6 || hex.length === 8) {
    const r = parseInt(hex.slice(0, 2), 16)
    const g = parseInt(hex.slice(2, 4), 16)
    const b = parseInt(hex.slice(4, 6), 16)
    const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1
    return { r, g, b, a }
  }
  return null
}

function parseAlpha(token: string): number | null {
  if (token.endsWith('%')) {
    const n = Number(token.slice(0, -1))
    return Number.isFinite(n) ? clamp(n / 100, 0, 1) : null
  }
  const n = Number(token)
  return Number.isFinite(n) ? clamp(n, 0, 1) : null
}

function parseRgbChannel(token: string): number | null {
  if (token.endsWith('%')) {
    const n = Number(token.slice(0, -1))
    return Number.isFinite(n) ? clamp((n / 100) * 255, 0, 255) : null
  }
  const n = Number(token)
  return Number.isFinite(n) ? clamp(n, 0, 255) : null
}

function parseRgb(inner: string): RGBA | null {
  let colorPart = inner.trim()
  let alphaToken: string | undefined

  if (colorPart.includes('/')) {
    const slashParts = colorPart.split('/')
    if (slashParts.length !== 2) return null
    colorPart = slashParts[0]!.trim()
    alphaToken = slashParts[1]!.trim()
  }

  const parts = colorPart.includes(',') ? colorPart.split(',').map((s) => s.trim()) : colorPart.split(/\s+/)
  if (alphaToken === undefined && parts.length === 4) {
    alphaToken = parts.pop()
  }
  if (parts.length !== 3) return null

  const r = parseRgbChannel(parts[0]!)
  const g = parseRgbChannel(parts[1]!)
  const b = parseRgbChannel(parts[2]!)
  const a = alphaToken !== undefined ? parseAlpha(alphaToken) : 1
  if (r === null || g === null || b === null || a === null) return null
  return { r, g, b, a }
}

function parseHue(token: string): number | null {
  const m = token.match(/^([+-]?(?:\d+\.?\d*|\.\d+))(deg|rad|grad|turn)?$/i)
  if (!m) return null
  const val = Number(m[1])
  if (!Number.isFinite(val)) return null
  const unit = (m[2] ?? 'deg').toLowerCase()
  let deg = val
  if (unit === 'rad') deg = (val * 180) / Math.PI
  else if (unit === 'grad') deg = val * 0.9
  else if (unit === 'turn') deg = val * 360
  return ((deg % 360) + 360) % 360
}

function parsePercent(token: string): number | null {
  if (!token.endsWith('%')) return null
  const n = Number(token.slice(0, -1))
  return Number.isFinite(n) ? clamp(n / 100, 0, 1) : null
}

function hslToRgb(h: number, s: number, l: number): { r: number; g: number; b: number } {
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = l - c / 2
  let r1 = 0
  let g1 = 0
  let b1 = 0
  if (h < 60) {
    r1 = c
    g1 = x
  } else if (h < 120) {
    r1 = x
    g1 = c
  } else if (h < 180) {
    g1 = c
    b1 = x
  } else if (h < 240) {
    g1 = x
    b1 = c
  } else if (h < 300) {
    r1 = x
    b1 = c
  } else {
    r1 = c
    b1 = x
  }
  return {
    r: (r1 + m) * 255,
    g: (g1 + m) * 255,
    b: (b1 + m) * 255,
  }
}

function parseHsl(inner: string): RGBA | null {
  let colorPart = inner.trim()
  let alphaToken: string | undefined

  if (colorPart.includes('/')) {
    const slashParts = colorPart.split('/')
    if (slashParts.length !== 2) return null
    colorPart = slashParts[0]!.trim()
    alphaToken = slashParts[1]!.trim()
  }

  const parts = colorPart.includes(',') ? colorPart.split(',').map((s) => s.trim()) : colorPart.split(/\s+/)
  if (alphaToken === undefined && parts.length === 4) {
    alphaToken = parts.pop()
  }
  if (parts.length !== 3) return null

  const h = parseHue(parts[0]!)
  const s = parsePercent(parts[1]!)
  const l = parsePercent(parts[2]!)
  const a = alphaToken !== undefined ? parseAlpha(alphaToken) : 1
  if (h === null || s === null || l === null || a === null) return null
  return { ...hslToRgb(h, s, l), a }
}

export function parseCssColor(raw: string, allowBareHex = false): RGBA | null {
  const s = raw.trim().toLowerCase()
  if (!s) return null
  if (s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 }
  const named = NAMED_COLORS[s]
  if (named) return parseHex(named, false)
  if (s.startsWith('#')) return parseHex(s, false)
  const fnMatch = s.match(/^(rgba?|hsla?)\(([^)]+)\)$/)
  if (fnMatch) {
    const fn = fnMatch[1]!
    const inner = fnMatch[2]!
    return fn.startsWith('rgb') ? parseRgb(inner) : parseHsl(inner)
  }
  if (allowBareHex) return parseHex(s, true)
  return null
}

function srgbToLinear(channel: number): number {
  const c = channel / 255
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}

export function relativeLuminance(r: number, g: number, b: number): number {
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b)
}

function classifyRgba(rgba: RGBA): SurfaceInfo {
  if (rgba.a === 0) return { kind: 'none' }
  // Composite over the standard white email baseline so low-alpha dark tints
  // (e.g. `rgba(0, 0, 0, 0.05)` subtle card fills) classify as light, not dark.
  const r = rgba.r * rgba.a + 255 * (1 - rgba.a)
  const g = rgba.g * rgba.a + 255 * (1 - rgba.a)
  const b = rgba.b * rgba.a + 255 * (1 - rgba.a)
  const luminance = relativeLuminance(r, g, b)
  if (luminance <= DARK_LUMINANCE_THRESHOLD) {
    return { kind: 'dark', luminance }
  }
  // Only opaque-enough non-dark colours act as a real light surface barrier
  // (a 5% tint over a dark parent does not turn that child into a white card).
  return { kind: rgba.a >= 0.5 ? 'light' : 'none' }
}

// Splits a string on a single delimiter character, ignoring delimiters inside
// quotes or parentheses (so `data:image/svg+xml;base64,...` and `rgb(0, 0, 0)`
// stay intact).
function splitTopLevel(input: string, delimiter: string): string[] {
  const result: string[] = []
  let start = 0
  let depth = 0
  let quote: string | null = null
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!
    if (quote) {
      if (ch === '\\') {
        i++
      } else if (ch === quote) {
        quote = null
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
    } else if (ch === '(') {
      depth++
    } else if (ch === ')') {
      if (depth > 0) depth--
    } else if (depth === 0 && (delimiter === ' ' ? /\s/.test(ch) : ch === delimiter)) {
      const part = input.slice(start, i).trim()
      if (part) result.push(part)
      start = i + 1
    }
  }
  const tail = input.slice(start).trim()
  if (tail) result.push(tail)
  return result
}

function classifyGradient(gradientToken: string): SurfaceInfo | null {
  const open = gradientToken.indexOf('(')
  const close = gradientToken.lastIndexOf(')')
  if (open < 0 || close <= open) return null
  const args = splitTopLevel(gradientToken.slice(open + 1, close), ',')
  const stops: SurfaceInfo[] = []
  for (const arg of args) {
    for (const token of splitTopLevel(arg, ' ')) {
      const rgba = parseCssColor(token)
      if (rgba) {
        stops.push(classifyRgba(rgba))
        break
      }
    }
  }
  if (stops.length < 2) return null
  if (stops.every((s): s is { kind: 'dark'; luminance: number } => s.kind === 'dark')) {
    const avg = stops.reduce((sum, s) => sum + s.luminance, 0) / stops.length
    return { kind: 'dark', luminance: avg }
  }
  if (stops.every((s) => s.kind === 'light')) return { kind: 'light' }
  return { kind: 'none' }
}

const RESET_KEYWORDS = new Set(['none', 'transparent', 'initial', 'inherit', 'unset', 'revert'])

function classifyBackgroundShorthand(value: string): SurfaceInfo | undefined {
  const trimmed = value.trim()
  if (!trimmed) return undefined
  if (RESET_KEYWORDS.has(trimmed.toLowerCase())) return { kind: 'none' }

  // Comma-separated background layers: in CSS only the final layer may carry a
  // background-color, while earlier layers carry images/gradients. Check the
  // final layer's solid colour first, then fall back to a uniform gradient.
  const layers = splitTopLevel(trimmed, ',')
  const lastLayer = layers[layers.length - 1] ?? ''
  for (const token of splitTopLevel(lastLayer, ' ')) {
    if (token.toLowerCase() === 'transparent') return { kind: 'none' }
    const rgba = parseCssColor(token)
    if (rgba) return classifyRgba(rgba)
  }
  for (const layer of layers) {
    for (const token of splitTopLevel(layer, ' ')) {
      if (/^(?:repeating-)?(?:linear|radial|conic)-gradient\(/i.test(token)) {
        const gradientInfo = classifyGradient(token)
        if (gradientInfo) return gradientInfo
      }
    }
  }
  // A `background:` shorthand without any colour token resets background-color
  // to transparent in CSS, overriding earlier `background-color` / `bgcolor`.
  return { kind: 'none' }
}

function getElementBackground(el: Element): SurfaceInfo {
  const style = getAttribute(el, 'style')
  if (style) {
    let normal: SurfaceInfo | undefined
    let important: SurfaceInfo | undefined
    for (const decl of splitTopLevel(style, ';')) {
      const colon = decl.indexOf(':')
      if (colon < 0) continue
      const prop = decl.slice(0, colon).trim().toLowerCase()
      if (prop !== 'background' && prop !== 'background-color') continue

      let val = decl.slice(colon + 1).trim()
      const isImportant = /\s*!important$/i.test(val)
      if (isImportant) {
        val = val.replace(/\s*!important$/i, '').trim()
      }
      if (!val) continue

      let info: SurfaceInfo | undefined
      if (prop === 'background-color') {
        if (RESET_KEYWORDS.has(val.toLowerCase())) {
          info = { kind: 'none' }
        } else {
          const rgba = parseCssColor(val)
          if (rgba) info = classifyRgba(rgba)
        }
      } else {
        info = classifyBackgroundShorthand(val)
      }

      if (info !== undefined) {
        if (isImportant) {
          important = info
        } else {
          normal = info
        }
      }
    }
    const resolved = important ?? normal
    if (resolved !== undefined) {
      return resolved
    }
  }

  const bgcolor = getAttribute(el, 'bgcolor')?.trim()
  if (bgcolor) {
    const rgba = parseCssColor(bgcolor, true)
    if (rgba) return classifyRgba(rgba)
  }

  return { kind: 'none' }
}

function isElement(node: Node): node is Element {
  return 'tagName' in node
}

function isTrackingPixel(el: Element): boolean {
  const w = getAttribute(el, 'width')?.trim()
  const h = getAttribute(el, 'height')?.trim()
  return w === '0' || h === '0' || (w === '1' && h === '1')
}

// Measures visible text and media living directly on `el`'s own dark surface,
// stopping at descendants that paint an explicit light background. That filters
// out four false positives at once:
// 1. Empty dark 1px dividers / spacer cells (should invert to visible rules).
// 2. Dark outer email backdrops wrapping a white content card (all copy lives
//    inside the light card, so the light card should still get dark mode).
// 3. Dark cells holding nothing but a 1x1 tracking pixel.
// 4. Small near-black `#000` CTA buttons and step badges with no images
//    (checked via textLen <= SHORT_WIDGET_TEXT_LIMIT on near-black surfaces).
function measureOwnDarkSurfaceContent(el: Element): { hasMedia: boolean; textLen: number } {
  let hasMedia = false
  let textLen = 0

  function walk(node: Element) {
    for (const child of node.childNodes ?? []) {
      if (child.nodeName === '#text') {
        const value = (child as { value?: string }).value ?? ''
        // Strip ordinary whitespace plus NBSP / zero-width / soft-hyphen spacer
        // characters that HTML email templates stuff into empty layout cells.
        textLen += value.replace(/[\s\u00a0\u200b-\u200d\ufeff\u00ad]+/g, '').length
        continue
      }
      if (!isElement(child)) continue
      const tag = child.tagName.toLowerCase()
      if (NON_CONTENT_TAGS.has(tag)) continue
      if (tag === 'img') {
        if (!isTrackingPixel(child)) hasMedia = true
        continue
      }
      if (tag === 'svg' || tag === 'video' || tag === 'picture') {
        hasMedia = true
        continue
      }
      if (getElementBackground(child).kind === 'light') {
        continue
      }
      walk(child)
    }
  }

  walk(el)
  return { hasMedia, textLen }
}

function shouldMarkDarkSurface(el: Element, tag: string, luminance: number): boolean {
  const { hasMedia, textLen } = measureOwnDarkSurfaceContent(el)
  if (!hasMedia && textLen === 0) return false
  if (
    !hasMedia &&
    tag !== 'pre' &&
    tag !== 'code' &&
    luminance <= NEAR_BLACK_LUMINANCE &&
    textLen <= SHORT_WIDGET_TEXT_LIMIT
  ) {
    return false
  }
  return true
}

/**
 * Marks every container element that explicitly paints a dark background colour
 * (via `bgcolor` or inline `background` / `background-color`) and carries
 * visible content on that dark surface. The dark-mode stylesheet then renders
 * that element and its whole subtree as-is, with the same cancellation filter
 * `img`/`video`/`[data-email-bg]` already use.
 *
 * Why: dark mode inverts the entire email body with
 * `filter: invert(1) hue-rotate(180deg) brightness(1.5)`. An email (or card)
 * that is already dark by design - Steam's login notifications (`bgcolor="#212429"`
 * with `#ffffff` copy and a white transparent PNG logo) are the canonical case -
 * gets inverted into a pure `#ffffff` slab with black text, while the `img`
 * cancellation keeps the white logo white so it vanishes into the white card.
 *
 * Only inline declarations and `bgcolor` attributes are covered (same scope as
 * `liftBackgroundImages`: extraction runs in the background worker via parse5
 * without a browser CSS cascade). Nothing but `data-email-dark=""` is added, so
 * light mode renders byte-for-byte identically.
 *
 * Mutates `container` in place; returns how many elements were marked.
 */
export function markDarkBackgrounds(container: Element | Document): number {
  let marked = 0

  function visit(node: Element | Document) {
    for (const child of node.childNodes ?? []) {
      if (!isElement(child)) continue
      const tag = child.tagName.toLowerCase()
      if (NON_CONTENT_TAGS.has(tag)) continue
      // Already rendered as-is by `[data-email-bg]`: skip its whole subtree.
      if (getAttribute(child, EMAIL_BG_ATTR) !== null) continue

      if (!INLINE_NON_SURFACE_TAGS.has(tag)) {
        const bg = getElementBackground(child)
        if (bg.kind === 'dark' && shouldMarkDarkSurface(child, tag, bg.luminance)) {
          setAttribute(child, EMAIL_DARK_ATTR, '')
          marked++
          // This element's cancellation covers its entire subtree, so inner dark
          // blocks (e.g. Steam's `#17191c` callout inside `#212429`) need no
          // redundant marker.
          continue
        }
      }
      visit(child)
    }
  }

  visit(container)
  return marked
}
