// 日漫风（方案 B）独立叶片拍动引擎：
// 树枝主干保持稳固（仅在偶发阵风时整体极轻柔地小幅摆动），
// 每片叶子拥有独立的弹簧-阻尼物理状态（绕叶柄偏转 angle + 3D 翻折 tilt），
// 实现“大多数时候零星叶片各自随机轻拍、偶尔微风掠过带动枝梢与连片叶片”的自然效果。

const REF_W = 960
const REF_H = 720

// 确定性 PRNG（仅用于生成优美稳定的树冠构图；风与叶片随机拍动使用 Math.random）
function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

interface Vec2 {
  x: number
  y: number
}

interface Leaf {
  /** 相对于所属枝干枢轴的局部坐标 */
  lx: number
  ly: number
  /** 在枝干上的柔性系数（越靠近枝梢 0..1 越大） */
  flex: number
  baseAngle: number
  length: number
  width: number
  alpha: number
  spriteIdx: number
  /** 0 = 中远景柔叶, 1 = 近景清晰叶 */
  depth: 0 | 1
  /** 固有弹簧频率与阻尼（每片叶子略微不同，避免同步共振） */
  stiffness: number
  damping: number
  tiltStiffness: number
  tiltDamping: number
  /** 绕叶柄面内偏转（弧度） */
  angle: number
  angleVel: number
  /** 离面 3D 翻折（弧度，投影为 cos(tilt) 压扁） */
  tilt: number
  tiltVel: number
  /** 静态固有微倾角，避免所有叶子完全平贴镜头 */
  baseTilt: number
}

interface TwigSegment {
  x0: number
  y0: number
  cx: number
  cy: number
  x1: number
  y1: number
  w0: number
  w1: number
  alpha: number
  flex0: number
  flex1: number
  depth: 0 | 1
}

interface Branch {
  pivotX: number
  pivotY: number
  /** 枝干质心（用于计算阵风波前到达时间） */
  centerX: number
  centerY: number
  theta: number
  omega: number
  stiffness: number
  damping: number
  segments: TwigSegment[]
  leaves: Leaf[]
}

interface WindWave {
  /** 阵风起点（右上角外侧） */
  originX: number
  originY: number
  /** 单位推进方向 */
  dirX: number
  dirY: number
  /** 当前波前推进距离（px） */
  dist: number
  speed: number
  /** 波前带宽 */
  width: number
  strength: number
  /** 已推动过的枝干索引 */
  hitBranches: Set<number>
  /** 已触发过拍动的叶子索引（避免同一波前每帧重复猛推） */
  hitLeaves: Set<Leaf>
  maxDist: number
}

const rand = (min: number, max: number) => min + Math.random() * (max - min)
const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v))
const expRand = (mean: number) => -Math.log(1 - Math.random() * 0.999) * mean

function evalQuad(
  p0: Vec2,
  pc: Vec2,
  p1: Vec2,
  t: number,
): { x: number; y: number; angle: number } {
  const mt = 1 - t
  const x = mt * mt * p0.x + 2 * mt * t * pc.x + t * t * p1.x
  const y = mt * mt * p0.y + 2 * mt * t * pc.y + t * t * p1.y
  const dx = 2 * mt * (pc.x - p0.x) + 2 * t * (p1.x - pc.x)
  const dy = 2 * mt * (pc.y - p0.y) + 2 * t * (p1.y - pc.y)
  return { x, y, angle: Math.atan2(dy, dx) }
}

/** 预渲染 6 种略带不对称的饱满日漫尖卵形叶片贴图（启动时一次烘焙，渲染零 blur 开销） */
function createLeafSprites(): {
  near: HTMLCanvasElement[]
  mid: HTMLCanvasElement[]
} {
  const variants = [
    { asym: 0.08, bulge: 0.38, tipCurve: 0.04, ratio: 0.52 },
    { asym: -0.07, bulge: 0.42, tipCurve: -0.05, ratio: 0.46 },
    { asym: 0.05, bulge: 0.36, tipCurve: 0.02, ratio: 0.56 },
    { asym: -0.09, bulge: 0.44, tipCurve: 0.05, ratio: 0.44 },
    { asym: 0.06, bulge: 0.4, tipCurve: -0.03, ratio: 0.49 },
    { asym: -0.04, bulge: 0.37, tipCurve: 0.01, ratio: 0.54 },
  ]

  const bake = (blurPx: number): HTMLCanvasElement[] => {
    const sw = 80
    const sh = 52
    const ox = 12
    const oy = sh / 2
    const len = 54

    return variants.map((v) => {
      const c = document.createElement('canvas')
      c.width = sw
      c.height = sh
      const ctx = c.getContext('2d')
      if (!ctx) return c

      const halfW = len * v.ratio * 0.5
      const topW = halfW * (1 + v.asym)
      const botW = halfW * (1 - v.asym)
      const bx = ox + len * v.bulge
      const tx = ox + len
      const ty = oy + len * v.tipCurve

      if (blurPx > 0 && 'filter' in ctx) {
        ctx.filter = `blur(${blurPx}px)`
      }

      // 方案 B 清澈冷蓝灰阴影：在同层离屏画布上以高不透明度合成，避免透明塑料感叠加
      const grad = ctx.createLinearGradient(ox, oy, tx, ty)
      grad.addColorStop(0, 'rgba(98, 121, 154, 1)')
      grad.addColorStop(1, 'rgba(108, 130, 162, 0.94)')

      ctx.fillStyle = grad
      ctx.beginPath()
      ctx.moveTo(ox, oy)
      ctx.bezierCurveTo(
        ox + len * 0.16,
        oy - topW * 0.98,
        bx + len * 0.18,
        oy - topW * 1.06,
        tx,
        ty,
      )
      ctx.bezierCurveTo(
        bx + len * 0.18,
        oy + botW * 1.06,
        ox + len * 0.16,
        oy + botW * 0.98,
        ox,
        oy,
      )
      ctx.closePath()
      ctx.fill()

      return c
    })
  }

  return { near: bake(1.45), mid: bake(3.6) }
}

/** 构造贴合方案 B 构图的 5 条主枝（2 条中远景柔叶 + 3 条近景清透枝叶） */
function buildCanopy(): Branch[] {
  const rng = mulberry32(20260809)
  const r = (min: number, max: number) => min + rng() * (max - min)

  interface BoughSpec {
    p0: Vec2
    pc: Vec2
    p1: Vec2
    w0: number
    w1: number
    depth: 0 | 1
    twigCount: number
    twigLen: [number, number]
    leafScale: number
    alpha: [number, number]
    twigAlpha: number
    stiffness: number
    damping: number
  }

  const specs: BoughSpec[] = [
    // 中远景：右上角厚实但通透的衬底柔叶群
    {
      p0: { x: 970, y: -12 },
      pc: { x: 805, y: 115 },
      p1: { x: 575, y: 245 },
      w0: 6.2,
      w1: 0.9,
      depth: 0,
      twigCount: 6,
      twigLen: [72, 132],
      leafScale: 1.06,
      alpha: [0.16, 0.28],
      twigAlpha: 0.16,
      stiffness: 1.7,
      damping: 1.25,
    },
    {
      p0: { x: 978, y: 155 },
      pc: { x: 875, y: 268 },
      p1: { x: 725, y: 395 },
      w0: 5.0,
      w1: 0.8,
      depth: 0,
      twigCount: 5,
      twigLen: [62, 115],
      leafScale: 1.0,
      alpha: [0.15, 0.26],
      twigAlpha: 0.15,
      stiffness: 1.9,
      damping: 1.3,
    },
    // 近景 1：顶部向左上方舒展的清秀短枝
    {
      p0: { x: 695, y: -16 },
      pc: { x: 545, y: 74 },
      p1: { x: 355, y: 152 },
      w0: 4.5,
      w1: 0.7,
      depth: 1,
      twigCount: 6,
      twigLen: [52, 96],
      leafScale: 0.94,
      alpha: [0.28, 0.44],
      twigAlpha: 0.34,
      stiffness: 2.2,
      damping: 1.4,
    },
    // 近景 2：右上角主斜枝（带自然弧度，收束在第二篇封面附近，不再过长斜穿）
    {
      p0: { x: 978, y: 28 },
      pc: { x: 760, y: 198 },
      p1: { x: 525, y: 335 },
      w0: 6.8,
      w1: 0.8,
      depth: 1,
      twigCount: 8,
      twigLen: [66, 126],
      leafScale: 1.04,
      alpha: [0.3, 0.48],
      twigAlpha: 0.38,
      stiffness: 1.6,
      damping: 1.2,
    },
    // 近景 3：右侧中段自然收尾的垂枝
    {
      p0: { x: 980, y: 195 },
      pc: { x: 895, y: 315 },
      p1: { x: 765, y: 445 },
      w0: 4.8,
      w1: 0.7,
      depth: 1,
      twigCount: 5,
      twigLen: [54, 102],
      leafScale: 0.92,
      alpha: [0.26, 0.42],
      twigAlpha: 0.32,
      stiffness: 2.0,
      damping: 1.35,
    },
    // 近景 4：右上顶角补密细枝，让顶角形成丰富漏光斑驳
    {
      p0: { x: 848, y: -16 },
      pc: { x: 782, y: 92 },
      p1: { x: 645, y: 190 },
      w0: 4.8,
      w1: 0.7,
      depth: 1,
      twigCount: 5,
      twigLen: [52, 98],
      leafScale: 0.95,
      alpha: [0.3, 0.46],
      twigAlpha: 0.36,
      stiffness: 2.1,
      damping: 1.35,
    },
  ]

  const branches: Branch[] = []

  for (const s of specs) {
    const branch: Branch = {
      pivotX: s.p0.x,
      pivotY: s.p0.y,
      centerX: (s.p0.x + s.pc.x + s.p1.x) / 3,
      centerY: (s.p0.y + s.pc.y + s.p1.y) / 3,
      theta: 0,
      omega: 0,
      stiffness: s.stiffness,
      damping: s.damping,
      segments: [],
      leaves: [],
    }

    const addLeaf = (
      gx: number,
      gy: number,
      angle: number,
      flex: number,
      sizeMul = 1,
    ) => {
      const length = r(30, 48) * s.leafScale * sizeMul
      const width = length * r(0.46, 0.62)
      const isSmall = sizeMul < 0.85
      branch.leaves.push({
        lx: gx - branch.pivotX,
        ly: gy - branch.pivotY,
        flex,
        baseAngle: angle,
        length,
        width,
        alpha: r(s.alpha[0], s.alpha[1]),
        spriteIdx: Math.floor(rng() * 6),
        depth: s.depth,
        // 小叶更轻快、大叶略稳重
        stiffness: r(isSmall ? 26 : 18, isSmall ? 44 : 32),
        damping: r(3.4, 5.2),
        tiltStiffness: r(isSmall ? 34 : 24, isSmall ? 56 : 42),
        tiltDamping: r(3.8, 5.8),
        angle: 0,
        angleVel: 0,
        tilt: 0,
        tiltVel: 0,
        baseTilt: r(-0.42, 0.42),
      })
    }

    // 主枝本身
    branch.segments.push({
      x0: 0,
      y0: 0,
      cx: s.pc.x - branch.pivotX,
      cy: s.pc.y - branch.pivotY,
      x1: s.p1.x - branch.pivotX,
      y1: s.p1.y - branch.pivotY,
      w0: s.w0,
      w1: s.w1,
      alpha: s.twigAlpha,
      flex0: 0,
      flex1: 1,
      depth: s.depth,
    })

    // 沿主枝交替分出侧枝，并在侧枝上挂上互生尖卵形叶片
    const addTwig = (
      start: Vec2,
      baseAngle: number,
      length: number,
      wStart: number,
      parentFlex: number,
      recurse: boolean,
    ) => {
      const bend = r(-0.34, 0.34)
      const end: Vec2 = {
        x: start.x + Math.cos(baseAngle + bend * 0.55) * length,
        y: start.y + Math.sin(baseAngle + bend * 0.55) * length,
      }
      const ctrl: Vec2 = {
        x:
          (start.x + end.x) * 0.5 +
          Math.cos(baseAngle + (bend >= 0 ? -1.4 : 1.4)) *
            length *
            Math.abs(bend) *
            0.35,
        y:
          (start.y + end.y) * 0.5 +
          Math.sin(baseAngle + (bend >= 0 ? -1.4 : 1.4)) *
            length *
            Math.abs(bend) *
            0.35,
      }

      const endFlex = Math.min(1.35, parentFlex + 0.25)
      branch.segments.push({
        x0: start.x - branch.pivotX,
        y0: start.y - branch.pivotY,
        cx: ctrl.x - branch.pivotX,
        cy: ctrl.y - branch.pivotY,
        x1: end.x - branch.pivotX,
        y1: end.y - branch.pivotY,
        w0: wStart,
        w1: 0.55,
        alpha: s.twigAlpha * 0.88,
        flex0: parentFlex,
        flex1: endFlex,
        depth: s.depth,
      })

      // 沿侧枝生长 5~9 片交替叶片
      const leafCount = Math.floor(r(5, 9.5))
      let side = rng() < 0.5 ? 1 : -1
      for (let i = 0; i < leafCount; i++) {
        const lt = clamp(
          0.18 + (i / leafCount) * 0.78 + r(-0.04, 0.04),
          0.14,
          0.96,
        )
        const pt = evalQuad(start, ctrl, end, lt)
        const spread = r(0.46, 0.98) * side
        // 越靠近梢头叶片略小
        const sizeMul = (1.08 - lt * 0.34) * r(0.84, 1.16)
        addLeaf(pt.x, pt.y, pt.angle + spread, parentFlex + lt * 0.25, sizeMul)
        // 偶尔在同节位生出第二片偏转小叶，增强日漫自然错落感
        if (rng() < 0.24) {
          addLeaf(
            pt.x,
            pt.y,
            pt.angle - spread * r(0.65, 1.1),
            parentFlex + lt * 0.25,
            sizeMul * r(0.68, 0.9),
          )
        }
        side *= -1
      }

      // 顶芽叶
      const tip = evalQuad(start, ctrl, end, 1)
      addLeaf(tip.x, tip.y, tip.angle + r(-0.14, 0.14), endFlex, r(0.72, 0.92))

      // 较长的侧枝再分出 1 条三级细梢
      if (recurse && length > 110 && rng() < 0.72) {
        const st = r(0.32, 0.58)
        const sp = evalQuad(start, ctrl, end, st)
        const subSide = rng() < 0.5 ? 1 : -1
        addTwig(
          { x: sp.x, y: sp.y },
          sp.angle + subSide * r(0.48, 0.88),
          length * r(0.46, 0.64),
          wStart * 0.62,
          parentFlex + st * 0.2,
          false,
        )
      }
    }

    let side = rng() < 0.5 ? 1 : -1
    for (let i = 0; i < s.twigCount; i++) {
      const t = clamp(
        0.1 + (i / (s.twigCount - 1)) * 0.82 + r(-0.04, 0.04),
        0.08,
        0.92,
      )
      const pt = evalQuad(s.p0, s.pc, s.p1, t)
      const lenFactor = 1.08 - t * 0.36
      const tLen = r(s.twigLen[0], s.twigLen[1]) * lenFactor
      const tAngle = pt.angle + side * r(0.44, 0.92)
      addTwig(
        { x: pt.x, y: pt.y },
        tAngle,
        tLen,
        s.w0 * (1 - t * 0.68) * 0.56,
        t,
        true,
      )
      side *= -1
    }

    // 主枝末端小梢与顶叶
    const mainTip = evalQuad(s.p0, s.pc, s.p1, 1)
    addTwig(
      { x: mainTip.x, y: mainTip.y },
      mainTip.angle + r(-0.18, 0.18),
      r(48, 76),
      s.w1 * 1.15,
      1,
      false,
    )

    branches.push(branch)
  }

  return branches
}

export interface CanopyController {
  setActive(active: boolean): void
  nudge(): void
  renderStatic(): void
  destroy(): void
}

export function mountDappledCanopy(
  canvas: HTMLCanvasElement,
): CanopyController {
  const ctx = canvas.getContext('2d', { alpha: true })
  if (!ctx) {
    return {
      setActive() {},
      nudge() {},
      renderStatic() {},
      destroy() {},
    }
  }

  const sprites = createLeafSprites()
  const branches = buildCanopy()
  const allLeaves: Leaf[] = branches.flatMap((b) => b.leaves)
  const waves: WindWave[] = []

  // 双层离屏缓冲：同一深度的重叠叶片融合成统一的光学投射影（而非透明塑料叠片）
  const layerMid = document.createElement('canvas')
  const layerNear = document.createElement('canvas')
  const midCtx = layerMid.getContext('2d', { alpha: true })
  const nearCtx = layerNear.getContext('2d', { alpha: true })

  let active = false
  let destroyed = false
  let rafId: number | null = null
  let lastTime = 0
  let scaleX = 1
  let scaleY = 1
  let nextPuffIn = rand(0.9, 2.2)
  let nextWaveIn = rand(5.5, 11.5)

  const resize = () => {
    const rect = canvas.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const cw = Math.round(rect.width * dpr)
    const ch = Math.round(rect.height * dpr)
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw
      canvas.height = ch
      layerMid.width = cw
      layerMid.height = ch
      layerNear.width = cw
      layerNear.height = ch
    }
    scaleX = cw / REF_W
    scaleY = ch / REF_H
  }

  const ro = new ResizeObserver(() => {
    resize()
    if (!active) draw()
  })
  ro.observe(canvas)
  resize()

  /** 局部微风团：只轻轻撩动一小撮相邻叶片，其余叶子与枝干完全不动 */
  const spawnLocalPuff = (strengthMul = 1) => {
    const target = allLeaves[Math.floor(Math.random() * allLeaves.length)]
    const host = branches.find((b) => b.leaves.includes(target))
    if (!host) return
    const cx = host.pivotX + target.lx
    const cy = host.pivotY + target.ly
    const radius = rand(75, 145)
    const r2 = radius * radius

    for (const b of branches) {
      for (const leaf of b.leaves) {
        const dx = b.pivotX + leaf.lx - cx
        const dy = b.pivotY + leaf.ly - cy
        const d2 = dx * dx + dy * dy
        if (d2 > r2) continue
        const falloff = 1 - Math.sqrt(d2) / radius
        const impulse = falloff * rand(0.55, 1.25) * strengthMul
        const dir = Math.random() < 0.72 ? -1 : 1
        leaf.angleVel += dir * impulse * 0.95
        leaf.tiltVel += (Math.random() < 0.5 ? -1 : 1) * impulse * 1.9
      }
    }
  }

  /** 偶发轻阵风波前：从右上吹向左下，依次轻拍经过的每一片叶子，并极小幅带动枝干 */
  const spawnWindWave = () => {
    const angle = rand(2.25, 2.85) // 约左下方向（弧度）
    waves.push({
      originX: REF_W + 60,
      originY: -60,
      dirX: Math.cos(angle),
      dirY: Math.sin(angle),
      dist: 0,
      speed: rand(340, 560),
      width: rand(130, 210),
      strength: rand(0.45, 0.95),
      hitBranches: new Set(),
      hitLeaves: new Set(),
      maxDist: 1450,
    })
  }

  const step = (dt: number) => {
    // 1. 持续随机的“单叶独拍”：每片叶子独立接收极小概率的空气扰动
    const leafProb = 0.22 * dt
    for (let i = 0; i < allLeaves.length; i++) {
      if (Math.random() < leafProb) {
        const leaf = allLeaves[i]
        const dir = Math.random() < 0.5 ? -1 : 1
        leaf.angleVel += dir * rand(0.32, 0.95)
        leaf.tiltVel += (Math.random() < 0.5 ? -1 : 1) * rand(0.75, 2.15)
      }
    }

    // 2. 定时触发局部微风团
    nextPuffIn -= dt
    if (nextPuffIn <= 0) {
      spawnLocalPuff(rand(0.65, 1.05))
      nextPuffIn = clamp(expRand(2.4), 0.7, 6.2)
    }

    // 3. 定时触发偶发整枝轻阵风
    nextWaveIn -= dt
    if (nextWaveIn <= 0) {
      spawnWindWave()
      nextWaveIn = clamp(expRand(9.5), 4.8, 20.0)
    }

    // 4. 推进阵风波前
    for (let wi = waves.length - 1; wi >= 0; wi--) {
      const w = waves[wi]
      w.dist += w.speed * dt
      if (w.dist > w.maxDist) {
        waves.splice(wi, 1)
        continue
      }

      for (let bi = 0; bi < branches.length; bi++) {
        const b = branches[bi]
        const bProj =
          (b.centerX - w.originX) * w.dirX + (b.centerY - w.originY) * w.dirY
        if (
          !w.hitBranches.has(bi) &&
          Math.abs(w.dist - bProj) < w.width * 0.55
        ) {
          w.hitBranches.add(bi)
          // 枝干幅度刻意保持克制（仅 ~0.35° ~ 0.95°）
          b.omega += -w.strength * rand(0.012, 0.022)
        }

        for (let li = 0; li < b.leaves.length; li++) {
          const leaf = b.leaves[li]
          if (w.hitLeaves.has(leaf)) continue
          const proj =
            (b.pivotX + leaf.lx - w.originX) * w.dirX +
            (b.pivotY + leaf.ly - w.originY) * w.dirY
          if (Math.abs(w.dist - proj) < w.width * 0.45) {
            w.hitLeaves.add(leaf)
            const gustDir = Math.random() < 0.78 ? -1 : 1
            leaf.angleVel += gustDir * w.strength * rand(0.85, 1.85)
            leaf.tiltVel +=
              (Math.random() < 0.5 ? -1 : 1) * w.strength * rand(1.8, 3.6)
          }
        }
      }
    }

    // 5. 积分每条枝干与每片叶子的独立弹簧-阻尼方程
    for (let bi = 0; bi < branches.length; bi++) {
      const b = branches[bi]
      const acc = -b.stiffness * b.theta - b.damping * b.omega
      b.omega += acc * dt
      b.theta += b.omega * dt
      b.theta = clamp(b.theta, -0.022, 0.014) // 约 -1.25° ~ +0.8°

      for (let li = 0; li < b.leaves.length; li++) {
        const leaf = b.leaves[li]
        const aAcc = -leaf.stiffness * leaf.angle - leaf.damping * leaf.angleVel
        leaf.angleVel += aAcc * dt
        leaf.angle = clamp(leaf.angle + leaf.angleVel * dt, -0.28, 0.28)

        const tAcc =
          -leaf.tiltStiffness * leaf.tilt - leaf.tiltDamping * leaf.tiltVel
        leaf.tiltVel += tAcc * dt
        leaf.tilt = clamp(leaf.tilt + leaf.tiltVel * dt, -0.78, 0.78)
      }
    }
  }

  const drawDepth = (target: CanvasRenderingContext2D, depth: 0 | 1) => {
    const spriteBank = depth === 0 ? sprites.mid : sprites.near
    target.setTransform(1, 0, 0, 1, 0, 0)
    target.clearRect(0, 0, target.canvas.width, target.canvas.height)

    for (let bi = 0; bi < branches.length; bi++) {
      const b = branches[bi]
      const cosB = Math.cos(b.theta)
      const sinB = Math.sin(b.theta)

      // 双层柔边枝条（外层宽半影 + 内层实芯），与软边叶片贴图融为一体
      target.setTransform(scaleX, 0, 0, scaleY, 0, 0)
      target.lineCap = 'round'
      for (let si = 0; si < b.segments.length; si++) {
        const seg = b.segments[si]
        if (seg.depth !== depth) continue
        const x0 = b.pivotX + seg.x0 * cosB - seg.y0 * sinB
        const y0 = b.pivotY + seg.x0 * sinB + seg.y0 * cosB
        const cx = b.pivotX + seg.cx * cosB - seg.cy * sinB
        const cy = b.pivotY + seg.cx * sinB + seg.cy * cosB
        const x1 = b.pivotX + seg.x1 * cosB - seg.y1 * sinB
        const y1 = b.pivotY + seg.x1 * sinB + seg.y1 * cosB
        const w = (seg.w0 + seg.w1) * 0.45

        target.beginPath()
        target.moveTo(x0, y0)
        target.quadraticCurveTo(cx, cy, x1, y1)
        target.strokeStyle = 'rgba(104, 126, 158, 0.34)'
        target.lineWidth = w + (depth === 0 ? 4.2 : 2.1)
        target.stroke()

        target.strokeStyle = 'rgba(100, 122, 154, 0.78)'
        target.lineWidth = Math.max(0.7, w)
        target.stroke()
      }

      // 每片独立拍动的叶子：同层内以较高不透明度绘制，使重叠处自然融合成统一投射影
      for (let li = 0; li < b.leaves.length; li++) {
        const leaf = b.leaves[li]
        if (leaf.depth !== depth) continue

        const gx = b.pivotX + leaf.lx * cosB - leaf.ly * sinB
        const gy = b.pivotY + leaf.lx * sinB + leaf.ly * cosB

        const rot = leaf.baseAngle + b.theta + leaf.angle
        const sx = (leaf.length / 54) * scaleX
        const tiltCos = Math.max(
          0.42,
          Math.abs(Math.cos(leaf.baseTilt + leaf.tilt)),
        )
        const sy = (leaf.width / 26) * tiltCos * scaleY

        const cR = Math.cos(rot)
        const sR = Math.sin(rot)
        target.setTransform(
          cR * sx,
          sR * sx,
          -sR * sy,
          cR * sy,
          gx * scaleX,
          gy * scaleY,
        )
        // 轻微个体明暗差异（0.74~0.94）保留日漫水彩层次而不显塑料感
        target.globalAlpha = 0.74 + (leaf.alpha % 0.2)
        target.drawImage(spriteBank[leaf.spriteIdx], -12, -26)
      }
      target.globalAlpha = 1
    }
  }

  const draw = () => {
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    if (midCtx) {
      drawDepth(midCtx, 0)
      ctx.globalAlpha = 0.22
      ctx.drawImage(layerMid, 0, 0)
    }
    if (nearCtx) {
      drawDepth(nearCtx, 1)
      ctx.globalAlpha = 0.36
      ctx.drawImage(layerNear, 0, 0)
    }
    ctx.globalAlpha = 1
  }

  const loop = (now: number) => {
    if (!active || destroyed) {
      rafId = null
      return
    }
    const dt = lastTime === 0 ? 0.016 : Math.min(0.05, (now - lastTime) / 1000)
    lastTime = now
    step(dt)
    draw()
    rafId = window.requestAnimationFrame(loop)
  }

  return {
    setActive(next: boolean) {
      if (destroyed || active === next) return
      active = next
      if (active) {
        resize()
        lastTime = 0
        if (rafId === null) {
          rafId = window.requestAnimationFrame(loop)
        }
      } else if (rafId !== null) {
        window.cancelAnimationFrame(rafId)
        rafId = null
      }
    },
    nudge() {
      if (!active || destroyed) return
      spawnLocalPuff(rand(0.55, 0.9))
    },
    renderStatic() {
      if (destroyed) return
      resize()
      draw()
    },
    destroy() {
      destroyed = true
      active = false
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId)
        rafId = null
      }
      ro.disconnect()
    },
  }
}
