import { describe, expect, it } from 'vitest'
import { parse } from 'parse5'
import { getAttribute, getInnerHTML, querySelector, querySelectorAll } from './domutils'
import { liftBackgroundImages } from './emailBackground'
import {
  EMAIL_DARK_ATTR,
  markDarkBackgrounds,
  parseCssColor,
  relativeLuminance,
} from './emailDarkBackground'

function marked(html: string): string {
  const doc = parse(html)
  liftBackgroundImages(doc)
  markDarkBackgrounds(doc)
  return getInnerHTML(doc)!
}

function renderOffscreen(html: string): HTMLElement {
  const root = document.createElement('div')
  root.style.cssText = 'position: absolute; left: -10000px; top: 0; width: 800px'
  root.innerHTML = html
  document.body.appendChild(root)
  return root
}

function geometry(root: HTMLElement): string[] {
  return [...root.querySelectorAll('*')].map((el) => {
    const rect = el.getBoundingClientRect()
    return `${el.tagName} ${rect.x},${rect.y},${rect.width},${rect.height}`
  })
}

const STEAM_LOGIN_CARD = `
  <div style="background:#ffffff">
    <table width="100%" bgcolor="#ffffff">
      <tr>
        <td bgcolor="#212429" style="padding:80px">
          <img src="https://store.fastly.steamstatic.com/public/shared/images/email/logo.png" width="615" height="88" alt="Steam">
          <p style="color:#ffffff">Steam 上有新的登录操作</p>
          <table bgcolor="#17191c">
            <tr>
              <td><img src="https://store.fastly.steamstatic.com/public/images/v6/ico/ico_info.png" width="24" height="24"></td>
              <td style="color:#dbdbdb">获取手机验证器</td>
            </tr>
          </table>
        </td>
      </tr>
      <tr>
        <td style="color:#000001">此通知已发送至与您的 Steam 帐户关联的电子邮件地址。</td>
      </tr>
    </table>
  </div>
`

describe('parseCssColor & relativeLuminance', () => {
  it('parses hex, bare hex (for bgcolor), rgb/rgba, hsl/hsla, and named colors', () => {
    expect(parseCssColor('#212429')).toEqual({ r: 33, g: 36, b: 41, a: 1 })
    expect(parseCssColor('#fff')).toEqual({ r: 255, g: 255, b: 255, a: 1 })
    expect(parseCssColor('212429', false)).toBeNull()
    expect(parseCssColor('212429', true)).toEqual({ r: 33, g: 36, b: 41, a: 1 })
    expect(parseCssColor('FFFFFF', true)).toEqual({ r: 255, g: 255, b: 255, a: 1 })
    expect(parseCssColor('rgb(33, 36, 41)')).toEqual({ r: 33, g: 36, b: 41, a: 1 })
    expect(parseCssColor('rgb(33 36 41 / 50%)')).toEqual({ r: 33, g: 36, b: 41, a: 0.5 })
    expect(parseCssColor('rgba(0, 0, 0, 0.05)')).toEqual({ r: 0, g: 0, b: 0, a: 0.05 })
    expect(parseCssColor('hsl(0, 0%, 10%)')).toEqual({ r: 25.5, g: 25.5, b: 25.5, a: 1 })
    expect(parseCssColor('darkslategray')).toEqual({ r: 47, g: 79, b: 79, a: 1 })
    expect(parseCssColor('transparent')).toEqual({ r: 0, g: 0, b: 0, a: 0 })
  })

  it('orders dark surfaces below the threshold and brand CTA blues above it', () => {
    expect(relativeLuminance(33, 36, 41)).toBeLessThan(0.02) // Steam #212429
    expect(relativeLuminance(85, 85, 85)).toBeLessThan(0.1) // #555555
    expect(relativeLuminance(11, 87, 208)).toBeGreaterThan(0.1) // Google blue #0b57d0
    expect(relativeLuminance(0, 120, 212)).toBeGreaterThan(0.15) // Microsoft blue #0078d4
  })
})

describe('markDarkBackgrounds', () => {
  it('marks Steam dark card whole while leaving outer wrapper, nested dark box, and light footer unmarked', () => {
    const html = marked(STEAM_LOGIN_CARD)
    const doc = parse(html)
    const darkNodes = querySelectorAll(`[${EMAIL_DARK_ATTR}]`, doc)
    expect(darkNodes).toHaveLength(1)
    expect(getAttribute(darkNodes[0]!, 'bgcolor')).toBe('#212429')
    // Source attributes stay untouched so light mode is byte-identical.
    expect(getAttribute(darkNodes[0]!, 'style')).toBe('padding:80px')
  })

  it('marks inline dark background-color, shorthand background, named colors, rgb/hsl, and dark gradients', () => {
    const longCopy = 'This is a real dark email card carrying full notification copy for the user.'
    const samples = [
      `<div style="background-color: #111111; color: #fff">${longCopy}</div>`,
      `<div style="background: #1b2838; color: #fff">${longCopy}</div>`,
      `<div style="background: rgb(24 24 27); color: #fff">${longCopy}</div>`,
      `<div style="background-color: hsl(220, 15%, 12%); color: #fff">${longCopy}</div>`,
      `<div style="background-color: black; color: white">${longCopy}</div>`,
      `<table><tr><td bgcolor="17191c">${longCopy}</td></tr></table>`,
      '<div style="background: linear-gradient(180deg, #1b2838 0%, #2a475e 100%); color: #fff">gradient</div>',
      '<pre style="background: #1e1e1e; color: #d4d4d4">const x = 1</pre>',
      '<table><tr><td bgcolor="#990000" style="color:#fff">Archive of Our Own</td></tr></table>',
    ]
    for (const sample of samples) {
      const doc = parse(marked(sample))
      expect(querySelectorAll(`[${EMAIL_DARK_ATTR}]`, doc), sample).toHaveLength(1)
    }
  })

  it('marks a dark header carrying only a logo image', () => {
    const html = marked('<table><tr><td bgcolor="#111111"><a href="#"><img src="https://example.com/logo-white.png" width="120" height="32"></a></td></tr></table>')
    const td = querySelector('td', parse(html))!
    expect(getAttribute(td, EMAIL_DARK_ATTR)).toBe('')
  })

  it('does not mark light backgrounds or saturated brand CTA colors', () => {
    const samples = [
      '<div style="background: #ffffff">white</div>',
      '<div style="background: #f8f9fa">off-white</div>',
      '<table><tr><td bgcolor="FFFFFF">bare white</td></tr></table>',
      '<table><tr><td style="background-color: #0b57d0; color: #fff">Continue</td></tr></table>',
      '<table><tr><td style="background-color: #0078d4; color: #fff">View your product</td></tr></table>',
      '<div style="background-color: #dc2626; color: #fff">Alert</div>',
      '<div style="background: linear-gradient(180deg, #ffffff, #f0f0f0)">light gradient</div>',
    ]
    for (const sample of samples) {
      const doc = parse(marked(sample))
      expect(querySelectorAll(`[${EMAIL_DARK_ATTR}]`, doc), sample).toHaveLength(0)
    }
  })

  it('does not mark low-alpha dark tints painted over a light canvas', () => {
    const samples = [
      '<div style="background-color: rgba(0, 0, 0, 0.05)">subtle gray card</div>',
      '<div style="background-color: rgba(0, 0, 0, 0.15)">hover tint</div>',
      '<div style="background-color: #00000014">8-digit hex tint</div>',
      '<div style="background-color: transparent">transparent</div>',
    ]
    for (const sample of samples) {
      const doc = parse(marked(sample))
      expect(querySelectorAll(`[${EMAIL_DARK_ATTR}]`, doc), sample).toHaveLength(0)
    }
    const opaqueEnough = parse(
      marked(
        '<div style="background-color: rgba(0, 0, 0, 0.9); color: #fff">This is a dark modal card carrying real email notification copy.</div>',
      ),
    )
    expect(querySelectorAll(`[${EMAIL_DARK_ATTR}]`, opaqueEnough)).toHaveLength(1)
  })

  it('respects inline style overriding bgcolor and declaration cascade order', () => {
    expect(
      querySelectorAll(`[${EMAIL_DARK_ATTR}]`, parse(marked('<table><tr><td bgcolor="#000000" style="background-color: #ffffff">light</td></tr></table>'))),
    ).toHaveLength(0)
    expect(
      querySelectorAll(`[${EMAIL_DARK_ATTR}]`, parse(marked('<table><tr><td bgcolor="#000000" style="background: transparent">clear</td></tr></table>'))),
    ).toHaveLength(0)
    expect(
      querySelectorAll(`[${EMAIL_DARK_ATTR}]`, parse(marked('<div style="background: #000; background-color: #fff">overridden</div>'))),
    ).toHaveLength(0)
    expect(
      querySelectorAll(`[${EMAIL_DARK_ATTR}]`, parse(marked('<div style="background-color: #000; background: none">reset</div>'))),
    ).toHaveLength(0)
    expect(
      querySelectorAll(
        `[${EMAIL_DARK_ATTR}]`,
        parse(marked('<div style="background: #000 !important; background-color: #fff">This important dark card holds real notification copy.</div>')),
      ),
    ).toHaveLength(1)
  })

  it('skips inline CTA links, bulletproof near-black table buttons, and tiny black step badges (Arc regression)', () => {
    const html = marked(`
      <div style="background:#fff">
        <a href="#" style="display:inline-block;background:#000;color:#fff;padding:10px">Sign in</a>
        <button style="background:#111;color:#fff">Confirm</button>
        <table><tr><td bgcolor="#000000" style="background:#000000"><a href="#" style="color:#fff">Move my setup to Dia</a></td></tr></table>
        <table><tr><td bgcolor="#000000" width="30" style="border-radius:50%;color:#ffffff">1</td></tr></table>
      </div>
    `)
    expect(querySelectorAll(`[${EMAIL_DARK_ATTR}]`, parse(html))).toHaveLength(0)
  })

  it('skips empty dark dividers, NBSP spacers, and 1x1 tracking pixels', () => {
    const html = marked(`
      <table><tr><td height="1" bgcolor="#000000"></td></tr>
      <tr><td bgcolor="#222222">&nbsp; &#8203;</td></tr></table>
      <div style="background:#111111"><img width="1" height="1" src="https://example.com/pixel.gif"></div>
    `)
    expect(querySelectorAll(`[${EMAIL_DARK_ATTR}]`, parse(html))).toHaveLength(0)
  })

  it('does not mark a dark outer backdrop that only wraps a white content card', () => {
    const html = marked(`
      <div style="background:#111111; padding: 24px">
        <table bgcolor="#ffffff" width="600">
          <tr><td style="color:#222222">A normal light email card sitting on a dark outer backdrop.</td></tr>
        </table>
      </div>
    `)
    expect(querySelectorAll(`[${EMAIL_DARK_ATTR}]`, parse(html))).toHaveLength(0)
  })

  it('still marks a dark card that owns dark-surface copy even if it contains a small white inner box', () => {
    const html = marked(`
      <table><tr><td bgcolor="#212429" style="color:#ffffff">
        <h1>Ticket Confirmed</h1>
        <div style="background:#ffffff; color:#000000">QR CODE</div>
      </td></tr></table>
    `)
    const darkNodes = querySelectorAll(`[${EMAIL_DARK_ATTR}]`, parse(html))
    expect(darkNodes).toHaveLength(1)
    expect(darkNodes[0]!.tagName).toBe('td')
  })

  it('does not double-mark elements already marked with data-email-bg', () => {
    const html = marked(
      '<div style="background: #111111 url(https://example.com/banner.jpg) no-repeat; color: #fff"><div style="background:#222">nested</div></div>',
    )
    const doc = parse(html)
    expect(querySelectorAll('[data-email-bg]', doc)).toHaveLength(1)
    expect(querySelectorAll(`[${EMAIL_DARK_ATTR}]`, doc)).toHaveLength(0)
  })

  describe('rendering', () => {
    it('leaves the light-mode layout byte-for-byte identical', () => {
      const before = renderOffscreen(STEAM_LOGIN_CARD)
      const after = renderOffscreen(marked(STEAM_LOGIN_CARD))
      try {
        expect(geometry(after)).toEqual(geometry(before))
      } finally {
        before.remove()
        after.remove()
      }
    })
  })
})
