import { describe, expect, it } from 'vitest'
import sharp from 'sharp'
import { prepareReportLogo, toPdfLogo } from '@/lib/image-upload'

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="300"><rect width="900" height="300" fill="#0f766e"/></svg>'

describe('report logo images', () => {
  it('stores PNG, JPEG and WebP logos as a PNG of at most 1200 x 400 px', async () => {
    const large = await sharp(Buffer.from(SVG)).resize(3000, 1000).jpeg().toBuffer()
    const png = await prepareReportLogo(large)
    const meta = await sharp(png).metadata()
    expect(meta.format).toBe('png')
    expect(meta.width).toBe(1200)
    expect(meta.height).toBe(400)

    const small = await sharp(Buffer.from(SVG)).resize(300, 100).webp().toBuffer()
    const smallMeta = await sharp(await prepareReportLogo(small)).metadata()
    expect([smallMeta.format, smallMeta.width, smallMeta.height]).toEqual(['png', 300, 100])
  })

  it('rejects SVG and files that are not images, whatever their declared type', async () => {
    await expect(prepareReportLogo(Buffer.from(SVG))).rejects.toThrow()
    await expect(prepareReportLogo(Buffer.from('not an image'))).rejects.toThrow()
  })

  it('gives the PDF a PNG with its size', async () => {
    const png = await sharp(Buffer.from(SVG)).png().toBuffer()
    const logo = await toPdfLogo(png)
    expect([logo.width, logo.height]).toEqual([600, 200])
    expect((await sharp(logo.data).metadata()).format).toBe('png')
  })
})
