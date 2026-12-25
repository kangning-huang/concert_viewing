/**
 * The 万兽之王 tour logotype as stroke centrelines, traced by eye from the LED
 * photo nest_全集视角_0001. Points are [x, y, stroke width] in that photo's
 * pixels (y down); `logotype()` removes its keystone and centres it.
 */
type Stroke = [number, number, number][]

const STROKES: Stroke[] = [
  // 万
  [[205, 149, 10], [412, 149, 10]],
  [[207, 137, 8], [207, 161, 8]],
  [[410, 136, 8], [410, 162, 8]],
  [[283, 152, 36], [270, 310, 36], [246, 600, 36], [236, 690, 31], [222, 716, 16], [180, 723, 8], [122, 725, 7]],
  [[296, 245, 8], [340, 245, 10], [364, 258, 22], [375, 290, 31], [370, 400, 34], [357, 600, 34], [350, 670, 31], [335, 710, 17], [305, 728, 5]],
  // 兽
  [[455, 134, 4], [482, 147, 11], [510, 160, 13]],
  [[565, 147, 7], [647, 147, 7]],
  [[610, 150, 22], [570, 205, 24], [530, 240, 12], [470, 272, 4]],
  [[432, 339, 9], [540, 340, 9], [588, 330, 16], [602, 290, 33], [602, 215, 33], [588, 187, 15], [540, 181, 8], [470, 184, 13], [452, 215, 33], [452, 335, 34]],
  [[528, 185, 31], [528, 335, 31]],
  [[418, 377, 10], [635, 377, 10]],
  [[420, 363, 8], [420, 391, 8]],
  [[632, 361, 8], [632, 391, 8]],
  [[520, 413, 8], [482, 418, 13], [456, 450, 35], [453, 560, 38], [450, 680, 38], [475, 712, 16], [520, 720, 8], [565, 712, 16], [588, 680, 35], [588, 560, 36], [586, 450, 34], [560, 418, 13], [520, 413, 8]],
  // 之
  [[778, 122, 3], [757, 148, 14], [728, 170, 19], [690, 182, 9], [655, 184, 8]],
  [[755, 140, 12], [765, 184, 12]],
  [[655, 172, 7], [655, 196, 7]],
  [[655, 184, 8], [790, 185, 9], [814, 196, 20], [822, 222, 33], [800, 265, 30], [740, 320, 28], [700, 360, 33], [683, 410, 40], [682, 560, 41], [684, 670, 36], [672, 705, 17], [648, 720, 4]],
  [[692, 650, 28], [710, 694, 16], [760, 718, 9], [820, 718, 10], [855, 695, 12], [875, 646, 3]],
  // 王
  [[866, 148, 9], [1050, 148, 9]],
  [[868, 138, 8], [868, 159, 8]],
  [[1047, 137, 8], [1047, 159, 8]],
  [[962, 150, 40], [975, 310, 38], [992, 520, 38], [1010, 712, 40]],
  [[893, 326, 8], [1058, 326, 8]],
  [[895, 312, 7], [895, 341, 7]],
  [[1056, 312, 7], [1056, 341, 7]],
  [[918, 717, 11], [1115, 717, 11]],
  [[919, 705, 8], [919, 731, 8]],
  [[1112, 702, 8], [1112, 731, 8]],
]

const TOP = 122
const BOTTOM = 731
const MIDDLE_X = 620

/** The camera looked up at the wall, so rows narrow toward the top. */
function rectify(x: number, y: number): [number, number] {
  const keystone = 422 / (422 + (y - 150) * 0.133)
  return [(x - MIDDLE_X) * keystone, (TOP + BOTTOM) / 2 - y]
}

export type LogoDab = {
  x: number
  y: number
  /** Unit stroke direction. */
  dx: number
  dy: number
  sigmaAlong: number
  sigmaAcross: number
  /** 0..1 position in writing order. */
  order: number
}

/** Fills every stroke with rows of splats stretched along the stroke, `height` units tall. */
export function logotype(height: number, count: number): LogoDab[] {
  const unit = height / (BOTTOM - TOP)
  const stretch = 2.6
  let area = 0
  const strokes = STROKES.map((stroke) => stroke.map(([x, y, w]) => [...rectify(x, y).map((c) => c * unit), w * unit] as [number, number, number]))
  for (const stroke of strokes) {
    for (let i = 1; i < stroke.length; i += 1) {
      const [a, b] = [stroke[i - 1]!, stroke[i]!]
      area += Math.hypot(b[0] - a[0], b[1] - a[1]) * Math.max((a[2] + b[2]) / 2, 0.12)
    }
  }
  const pitch = Math.sqrt(area / count / stretch)
  const dabs: LogoDab[] = []
  strokes.forEach((stroke, strokeIndex) => {
    for (let i = 1; i < stroke.length; i += 1) {
      const [a, b] = [stroke[i - 1]!, stroke[i]!]
      const length = Math.hypot(b[0] - a[0], b[1] - a[1])
      const dx = (b[0] - a[0]) / length
      const dy = (b[1] - a[1]) / length
      const steps = Math.max(1, Math.round(length / (pitch * stretch)))
      for (let s = 0; s < steps; s += 1) {
        const t = (s + 0.5) / steps
        const width = a[2] + (b[2] - a[2]) * t
        const rows = Math.max(1, Math.round(width / pitch))
        for (let r = 0; r < rows; r += 1) {
          const across = ((r + 0.5) / rows - 0.5) * width
          dabs.push({
            x: a[0] + (b[0] - a[0]) * t - dy * across,
            y: a[1] + (b[1] - a[1]) * t + dx * across,
            dx,
            dy,
            sigmaAlong: (length / steps) * 0.5,
            sigmaAcross: Math.max((width / rows) * 0.42, 0.025),
            order: (strokeIndex + t) / strokes.length,
          })
        }
      }
    }
  })
  return dabs
}
