import { describe, expect, it } from 'vitest'
import { badgedIcon } from './use-tab-badge'

const decode = (url: string) => decodeURIComponent(url.replace('data:image/svg+xml,', ''))

describe('badgedIcon', () => {
  it('draws the count inside the icon', () => {
    const svg = decode(badgedIcon('<svg><path/></svg>\n', 7))
    expect(svg).toMatch(/^<svg><path\/><circle .*>7<\/text><\/svg>$/)
  })

  it('caps the number at 99+', () => {
    expect(decode(badgedIcon('<svg></svg>', 100))).toContain('>99+</text>')
  })
})
