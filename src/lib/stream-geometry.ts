export interface StreamNode {
  tag: string
  count: number
  index: number
  /** Point on the river centerline where the floating cup pauses for this tag */
  riverXPercent: number
  riverYPercent: number
  /** Point on the north or south bank where the tag seat sits */
  seatXPercent: number
  seatYPercent: number
  bank: 'north' | 'south'
  /** Normalized arc-length progress [0, 1] along the river */
  progress: number
}

/** Compact motion sample: [xPercent, yPercent, gentleTiltDeg] */
export type MotionSample = [xPercent: number, yPercent: number, tiltDeg: number]

export interface StreamGeometry {
  width: number
  height: number
  centerlinePath: string
  ribbonPath: string
  northBankPath: string
  southBankPath: string
  currentPrimaryPath: string
  currentSecondaryPath: string
  headwaterArcPath: string
  nodes: StreamNode[]
  motionTrack: MotionSample[]
}

interface Vec2 {
  x: number
  y: number
}

interface CubicSegment {
  p0: Vec2
  p1: Vec2
  p2: Vec2
  p3: Vec2
}

interface SamplePoint {
  pt: Vec2
  tan: Vec2
  normal: Vec2
  dist: number
  halfWidth: number
}

function evalCubic(seg: CubicSegment, t: number): Vec2 {
  const u = 1 - t
  const tt = t * t
  const uu = u * u
  const uuu = uu * u
  const ttt = tt * t
  return {
    x:
      uuu * seg.p0.x +
      3 * uu * t * seg.p1.x +
      3 * u * tt * seg.p2.x +
      ttt * seg.p3.x,
    y:
      uuu * seg.p0.y +
      3 * uu * t * seg.p1.y +
      3 * u * tt * seg.p2.y +
      ttt * seg.p3.y,
  }
}

function evalCubicTangent(seg: CubicSegment, t: number): Vec2 {
  const u = 1 - t
  return {
    x:
      3 * u * u * (seg.p1.x - seg.p0.x) +
      6 * u * t * (seg.p2.x - seg.p1.x) +
      3 * t * t * (seg.p3.x - seg.p2.x),
    y:
      3 * u * u * (seg.p1.y - seg.p0.y) +
      6 * u * t * (seg.p2.y - seg.p1.y) +
      3 * t * t * (seg.p3.y - seg.p2.y),
  }
}

function fmt(n: number): string {
  return n.toFixed(2)
}

function pointsToPolyline(points: Vec2[]): string {
  if (points.length === 0) return ''
  return [
    `M ${fmt(points[0].x)} ${fmt(points[0].y)}`,
    ...points.slice(1).map((p) => `L ${fmt(p.x)} ${fmt(p.y)}`),
  ].join(' ')
}

function sampleAtDistance(
  samples: SamplePoint[],
  targetDist: number,
): SamplePoint {
  if (targetDist <= 0) return samples[0]
  const last = samples[samples.length - 1]
  if (targetDist >= last.dist) return last

  let low = 0
  let high = samples.length - 1
  while (low < high - 1) {
    const mid = (low + high) >> 1
    if (samples[mid].dist <= targetDist) {
      low = mid
    } else {
      high = mid
    }
  }

  const a = samples[low]
  const b = samples[high]
  const span = b.dist - a.dist || 1
  const ratio = (targetDist - a.dist) / span
  return {
    pt: {
      x: a.pt.x + (b.pt.x - a.pt.x) * ratio,
      y: a.pt.y + (b.pt.y - a.pt.y) * ratio,
    },
    tan: {
      x: a.tan.x + (b.tan.x - a.tan.x) * ratio,
      y: a.tan.y + (b.tan.y - a.tan.y) * ratio,
    },
    normal: {
      x: a.normal.x + (b.normal.x - a.normal.x) * ratio,
      y: a.normal.y + (b.normal.y - a.normal.y) * ratio,
    },
    dist: targetDist,
    halfWidth: a.halfWidth + (b.halfWidth - a.halfWidth) * ratio,
  }
}

/**
 * Generates a painting-inspired diagonal winding stream ("流觞曲水图")
 * flowing from upper-left to lower-right, gradually widening in perspective
 * with tag seats arranged along both north and south shores and a pre-sampled
 * motion track for a single floating Northern Song cup.
 */
export function buildStreamGeometry(
  items: { tag: string; count: number }[],
): StreamGeometry {
  const width = 740
  const height = 252
  const count = items.length

  if (count === 0) {
    return {
      width,
      height: 120,
      centerlinePath: '',
      ribbonPath: '',
      northBankPath: '',
      southBankPath: '',
      currentPrimaryPath: '',
      currentSecondaryPath: '',
      headwaterArcPath: '',
      nodes: [],
      motionTrack: [],
    }
  }

  // Inspired by the classical Lanting winding-stream painting:
  // Enters narrow from upper-left, winds gently around an upper bend,
  // opens across the central diagonal between both banks, and flows out lower-right.
  const segments: CubicSegment[] = [
    // Upper-left mountain creek entry
    {
      p0: { x: 22, y: 34 },
      p1: { x: 86, y: 40 },
      p2: { x: 146, y: 66 },
      p3: { x: 186, y: 92 },
    },
    // Soft upper bend curving eastward
    {
      p0: { x: 186, y: 92 },
      p1: { x: 228, y: 118 },
      p2: { x: 280, y: 100 },
      p3: { x: 356, y: 114 },
    },
    // Broad central diagonal reach
    {
      p0: { x: 356, y: 114 },
      p1: { x: 438, y: 128 },
      p2: { x: 486, y: 162 },
      p3: { x: 566, y: 174 },
    },
    // Foreground lower-right outflow
    {
      p0: { x: 566, y: 174 },
      p1: { x: 632, y: 184 },
      p2: { x: 678, y: 204 },
      p3: { x: 722, y: 226 },
    },
  ]

  const centerlinePath = [
    `M ${fmt(segments[0].p0.x)} ${fmt(segments[0].p0.y)}`,
    ...segments.map(
      (seg) =>
        `C ${fmt(seg.p1.x)} ${fmt(seg.p1.y)}, ${fmt(seg.p2.x)} ${fmt(seg.p2.y)}, ${fmt(seg.p3.x)} ${fmt(seg.p3.y)}`,
    ),
  ].join(' ')

  // Dense sampling for smooth variable-width creek bed + arc-length lookup
  const samplesPerSegment = 36
  const rawSamples: { pt: Vec2; tan: Vec2; normal: Vec2; dist: number }[] = []
  let totalDist = 0
  let prevPt: Vec2 | null = null

  segments.forEach((seg, segIdx) => {
    const startStep = segIdx === 0 ? 0 : 1
    for (let s = startStep; s <= samplesPerSegment; s++) {
      const t = s / samplesPerSegment
      const pt = evalCubic(seg, t)
      const tan = evalCubicTangent(seg, t)
      const tanLen = Math.hypot(tan.x, tan.y) || 1
      const unitTan: Vec2 = { x: tan.x / tanLen, y: tan.y / tanLen }
      // Normal pointing toward upper-right (north bank) since flow moves +x, +y
      const normal: Vec2 = { x: unitTan.y, y: -unitTan.x }
      if (prevPt) {
        totalDist += Math.hypot(pt.x - prevPt.x, pt.y - prevPt.y)
      }
      rawSamples.push({ pt, tan: unitTan, normal, dist: totalDist })
      prevPt = pt
    }
  })

  // Perspective widening: narrow upper-left mountain creek -> calm broad foreground stream
  const samples: SamplePoint[] = rawSamples.map((s) => {
    const u = totalDist > 0 ? s.dist / totalDist : 0
    const entryTaper = Math.min(1, u / 0.08)
    const exitTaper = Math.min(1, (1 - u) / 0.09)
    const envelope =
      Math.sin((entryTaper * Math.PI) / 2) * Math.sin((exitTaper * Math.PI) / 2)
    const perspective = 0.62 + 0.82 * Math.pow(u, 0.85)
    const meanderSwell = 1 + 0.14 * Math.sin(u * Math.PI * 3.6 + 0.3)
    const halfWidth = Math.max(
      1.2,
      11.2 * envelope * perspective * meanderSwell,
    )
    return { ...s, halfWidth }
  })

  const northEdge: Vec2[] = []
  const southEdge: Vec2[] = []
  const northBank: Vec2[] = []
  const southBank: Vec2[] = []
  const currentPrimary: Vec2[] = []
  const currentSecondary: Vec2[] = []

  for (const s of samples) {
    const u = totalDist > 0 ? s.dist / totalDist : 0
    northEdge.push({
      x: s.pt.x + s.normal.x * s.halfWidth,
      y: s.pt.y + s.normal.y * s.halfWidth,
    })
    southEdge.push({
      x: s.pt.x - s.normal.x * s.halfWidth,
      y: s.pt.y - s.normal.y * s.halfWidth,
    })

    northBank.push({
      x: s.pt.x + s.normal.x * (s.halfWidth + 2.8),
      y: s.pt.y + s.normal.y * (s.halfWidth + 2.8),
    })
    southBank.push({
      x: s.pt.x - s.normal.x * (s.halfWidth + 2.8),
      y: s.pt.y - s.normal.y * (s.halfWidth + 2.8),
    })

    const driftA = Math.sin(u * Math.PI * 6.5) * s.halfWidth * 0.32
    const driftB = Math.cos(u * Math.PI * 5.2 + 1.0) * s.halfWidth * 0.36
    currentPrimary.push({
      x: s.pt.x + s.normal.x * driftA,
      y: s.pt.y + s.normal.y * driftA,
    })
    currentSecondary.push({
      x: s.pt.x + s.normal.x * driftB,
      y: s.pt.y + s.normal.y * driftB,
    })
  }

  const ribbonPath = [
    `M ${fmt(northEdge[0].x)} ${fmt(northEdge[0].y)}`,
    ...northEdge.slice(1).map((p) => `L ${fmt(p.x)} ${fmt(p.y)}`),
    ...southEdge.reverse().map((p) => `L ${fmt(p.x)} ${fmt(p.y)}`),
    'Z',
  ].join(' ')

  const trimStart = Math.floor(samples.length * 0.03)
  const trimEnd = Math.floor(samples.length * 0.96)
  const northBankPath = pointsToPolyline(northBank.slice(trimStart, trimEnd))
  const southBankPath = pointsToPolyline(
    southBank.slice(trimStart + 3, trimEnd - 2),
  )
  const currentPrimaryPath = pointsToPolyline(currentPrimary)
  const currentSecondaryPath = pointsToPolyline(currentSecondary)

  // Subtle whisper of the small footbridge arch near upper-left headwater (echoing the painting)
  const bridgePt = sampleAtDistance(samples, totalDist * 0.068)
  const bw = bridgePt.halfWidth + 9
  const bx1 = bridgePt.pt.x + bridgePt.normal.x * bw
  const by1 = bridgePt.pt.y + bridgePt.normal.y * bw
  const bx2 = bridgePt.pt.x - bridgePt.normal.x * bw
  const by2 = bridgePt.pt.y - bridgePt.normal.y * bw
  const bcx = bridgePt.pt.x - bridgePt.tan.x * 4
  const bcy = bridgePt.pt.y - bridgePt.tan.y * 4 - 7
  const headwaterArcPath = `M ${fmt(bx1)} ${fmt(by1)} Q ${fmt(bcx)} ${fmt(bcy)}, ${fmt(bx2)} ${fmt(by2)}`

  // Arrange tag seats alternating on north (upper-right) and south (lower-left) banks
  const startRatio = 0.125
  const endRatio = 0.895
  const nodes: StreamNode[] = items.map((item, index) => {
    const baseT = count === 1 ? 0.5 : index / (count - 1)
    const organicShift =
      count >= 4 ? Math.sin(baseT * Math.PI * 3.1 + 0.5) * 0.012 : 0
    const progress = Math.min(
      endRatio,
      Math.max(
        startRatio,
        startRatio + baseT * (endRatio - startRatio) + organicShift,
      ),
    )

    const sampled = sampleAtDistance(samples, progress * totalDist)
    // Start on south bank for index 0 (generous vertical clearance near upper-left), then alternate
    const bank: 'north' | 'south' = index % 2 === 0 ? 'south' : 'north'
    const dir = bank === 'north' ? 1 : -1
    const seatOffset = sampled.halfWidth + 24

    const rawSeatX = sampled.pt.x + sampled.normal.x * dir * seatOffset
    const rawSeatY = sampled.pt.y + sampled.normal.y * dir * seatOffset
    const seatX = Math.max(46, Math.min(width - 46, rawSeatX))
    const seatY = Math.max(20, Math.min(height - 20, rawSeatY))

    return {
      tag: item.tag,
      count: item.count,
      index,
      riverXPercent: Number(((sampled.pt.x / width) * 100).toFixed(3)),
      riverYPercent: Number(((sampled.pt.y / height) * 100).toFixed(3)),
      seatXPercent: Number(((seatX / width) * 100).toFixed(3)),
      seatYPercent: Number(((seatY / height) * 100).toFixed(3)),
      bank,
      progress: Number(progress.toFixed(4)),
    }
  })

  // Precompute 140 evenly arc-length spaced motion points for O(1) GPU floating cup drift
  const trackCount = 140
  const motionTrack: MotionSample[] = []
  for (let i = 0; i <= trackCount; i++) {
    const u = i / trackCount
    const s = sampleAtDistance(samples, u * totalDist)
    const angleRad = Math.atan2(s.tan.y, s.tan.x)
    // Gentle buoyancy tilt (clamped to +-6 deg so the porcelain cup stays poised upright)
    const tiltDeg = Number(
      Math.max(-6, Math.min(6, ((angleRad * 180) / Math.PI) * 0.24)).toFixed(2),
    )
    motionTrack.push([
      Number(((s.pt.x / width) * 100).toFixed(3)),
      Number(((s.pt.y / height) * 100).toFixed(3)),
      tiltDeg,
    ])
  }

  return {
    width,
    height,
    centerlinePath,
    ribbonPath,
    northBankPath,
    southBankPath,
    currentPrimaryPath,
    currentSecondaryPath,
    headwaterArcPath,
    nodes,
    motionTrack,
  }
}
