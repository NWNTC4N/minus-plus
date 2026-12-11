// Minus+ — arka plandaki 3B çalışma odası (three.js)
//
// Oda tamamen kodla üretilir (dışarıdan model/resim yüklenmez). Her sekmenin odada bir köşesi var:
//   sayaç → masa ve monitör, gruplar → soldaki mantar pano, kamera → monitörün üstündeki web kamerası,
//   ayarlar → sağdaki dolap. Sekme değişince kamera o köşeye süzülür; fare hareketi hafif paralaks verir.
// Oturumun durumu (mood) odanın ışığını değiştirir: çalışırken sıcak lamba, geri sayarken kırmızı alarm ışığı.

import * as THREE from 'three'

export type RoomView = 'intro' | 'timer' | 'groups' | 'camera' | 'settings'
export type RoomMood = 'off' | 'study' | 'distract' | 'paused' | 'idle'

interface Shot { pos: THREE.Vector3; look: THREE.Vector3 }

const SHOTS: Record<RoomView, Shot> = {
  intro:    { pos: new THREE.Vector3(0.0, 1.75, 1.6),  look: new THREE.Vector3(0.0, 1.05, -2.4) },
  timer:    { pos: new THREE.Vector3(0.35, 1.32, -0.35), look: new THREE.Vector3(-0.05, 1.02, -2.5) },
  groups:   { pos: new THREE.Vector3(-0.9, 1.55, -0.6), look: new THREE.Vector3(-2.95, 1.55, -1.55) },
  camera:   { pos: new THREE.Vector3(0.1, 1.42, -1.25), look: new THREE.Vector3(0.0, 1.47, -2.7) },
  settings: { pos: new THREE.Vector3(0.9, 1.25, -0.7), look: new THREE.Vector3(2.95, 0.85, -1.5) }
}

const MOODS: Record<RoomMood, { lamp: number; lampColor: number; screen: number; alarm: number; ambient: number }> = {
  off:      { lamp: 14, lampColor: 0xffc78a, screen: 0x24324a, alarm: 0, ambient: 0.45 },
  study:    { lamp: 26, lampColor: 0xffc27a, screen: 0x3f6bff, alarm: 0, ambient: 0.55 },
  distract: { lamp: 8,  lampColor: 0xff9c7a, screen: 0xff2a3a, alarm: 9, ambient: 0.35 },
  paused:   { lamp: 7,  lampColor: 0xffd9a8, screen: 0x1c2333, alarm: 0, ambient: 0.4 },
  idle:     { lamp: 10, lampColor: 0xffd0a0, screen: 0x2a3550, alarm: 0, ambient: 0.4 }
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)

export class RoomScene {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera: THREE.PerspectiveCamera
  private raf = 0
  private alive = true
  private reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches

  // kamera yolculuğu: her zaman o anki konumdan yeni hedefe (yarıda kesilebilir)
  private from: Shot = { pos: SHOTS.intro.pos.clone(), look: SHOTS.intro.look.clone() }
  private to: Shot = this.from
  private cur: Shot = { pos: SHOTS.intro.pos.clone(), look: SHOTS.intro.look.clone() }
  private tStart = 0
  private tDur = 1
  private view: RoomView = 'intro'

  private mouse = new THREE.Vector2()
  private mouseS = new THREE.Vector2()
  private mood: RoomMood = 'off'
  private lamp!: THREE.SpotLight
  private bulb!: THREE.MeshStandardMaterial
  private screenMat!: THREE.MeshStandardMaterial
  private screenGlow!: THREE.PointLight
  private alarm!: THREE.PointLight
  private ambient!: THREE.HemisphereLight
  private camLed!: THREE.MeshStandardMaterial
  private camOn = false
  private lastFrame = 0
  private t0 = performance.now()

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.05
    this.renderer.outputColorSpace = THREE.SRGBColorSpace

    this.camera = new THREE.PerspectiveCamera(52, 1, 0.05, 40)
    this.scene.background = new THREE.Color(0x07080c)
    this.scene.fog = new THREE.Fog(0x07080c, 6, 14)

    this.build()
    this.resize()
    window.addEventListener('resize', this.resize)
    window.addEventListener('pointermove', this.onPointer)
    document.addEventListener('visibilitychange', this.onVisibility)
    this.loop(0)
  }

  // ------------------------------------------------------------------ dış arayüz
  setView(v: RoomView) {
    if (v === this.view) return
    this.view = v
    this.from = { pos: this.cur.pos.clone(), look: this.cur.look.clone() }
    this.to = SHOTS[v]
    this.tStart = performance.now()
    const dist = this.from.pos.distanceTo(this.to.pos) + this.from.look.distanceTo(this.to.look) * 0.5
    this.tDur = this.reduced ? 1 : Math.min(1500, 650 + dist * 260)
    this.kick()
  }

  setMood(m: RoomMood) { this.mood = m; this.kick() }
  setCameraOn(on: boolean) { this.camOn = on; this.kick() }

  dispose() {
    this.alive = false
    cancelAnimationFrame(this.raf)
    window.removeEventListener('resize', this.resize)
    window.removeEventListener('pointermove', this.onPointer)
    document.removeEventListener('visibilitychange', this.onVisibility)
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh
      m.geometry?.dispose?.()
      const mat = m.material as THREE.Material | THREE.Material[] | undefined
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose?.()
    })
    this.renderer.dispose()
  }

  // ------------------------------------------------------------------ döngü
  private resize = () => {
    const w = this.canvas.clientWidth || window.innerWidth
    const h = this.canvas.clientHeight || window.innerHeight
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    // dar ve uzun pencerede oda sığsın: dikey görüş açısını genişlet
    this.camera.fov = w / h < 0.75 ? 64 : 52
    this.camera.updateProjectionMatrix()
    this.kick()
  }

  private onPointer = (e: PointerEvent) => {
    this.mouse.set((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1)
  }

  private onVisibility = () => { if (!document.hidden) this.kick() }

  private kick() {
    if (!this.alive || this.raf) return
    this.raf = requestAnimationFrame(this.loop)
  }

  private loop = (now: number) => {
    this.raf = 0
    if (!this.alive || document.hidden) return
    const moving = now - this.tStart < this.tDur
    // sakin anlarda 30 fps yeter (lamba titreşimi, paralaks); yolculukta tam hız
    if (!moving && now - this.lastFrame < 33) { this.raf = requestAnimationFrame(this.loop); return }
    this.lastFrame = now
    const t = (performance.now() - this.t0) / 1000

    // kamera yolculuğu
    const k = this.reduced ? 1 : ease(Math.min(1, (now - this.tStart) / this.tDur))
    this.cur.pos.lerpVectors(this.from.pos, this.to.pos, k)
    this.cur.look.lerpVectors(this.from.look, this.to.look, k)
    // yolculuk sırasında hafif bir yay: kamera düz değil, kavis çizerek döner
    const arc = Math.sin(k * Math.PI) * (this.reduced ? 0 : 0.18)
    this.cur.pos.y += arc * 0.6

    // fare paralaksı ve nefes alma
    if (!this.reduced) {
      this.mouseS.lerp(this.mouse, 0.06)
      const breathe = Math.sin(t * 0.5) * 0.012
      this.camera.position.set(this.cur.pos.x + this.mouseS.x * 0.09, this.cur.pos.y - this.mouseS.y * 0.05 + breathe, this.cur.pos.z)
    } else this.camera.position.copy(this.cur.pos)
    this.camera.lookAt(this.cur.look)

    this.applyMood(t)
    this.renderer.render(this.scene, this.camera)
    this.raf = requestAnimationFrame(this.loop)
  }

  private applyMood(t: number) {
    const m = MOODS[this.mood]
    const flicker = this.mood === 'distract' && !this.reduced ? 0.75 + Math.sin(t * 23) * 0.12 + Math.sin(t * 7.3) * 0.13 : 1
    this.lamp.intensity += (m.lamp * flicker - this.lamp.intensity) * 0.08
    this.lamp.color.lerp(new THREE.Color(m.lampColor), 0.08)
    this.bulb.emissiveIntensity = 0.4 + this.lamp.intensity / 14
    const sc = new THREE.Color(m.screen)
    this.screenMat.emissive.lerp(sc, 0.06)
    this.screenGlow.color.lerp(sc, 0.06)
    this.screenGlow.intensity += ((this.mood === 'off' ? 0.6 : 2.2) - this.screenGlow.intensity) * 0.06
    const pulse = this.mood === 'distract' ? (this.reduced ? 0.7 : 0.5 + 0.5 * Math.sin(t * 4.2)) : 0
    this.alarm.intensity += (m.alarm * pulse - this.alarm.intensity) * 0.15
    this.ambient.intensity += (m.ambient - this.ambient.intensity) * 0.05
    this.camLed.emissiveIntensity = this.camOn ? 2.5 + Math.sin(t * 3) * 0.8 : 0.05
  }

  // ------------------------------------------------------------------ oda
  private build() {
    const s = this.scene
    const std = (color: number, rough = 0.8, metal = 0) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal })
    const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, shadow = true) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
      m.position.set(x, y, z)
      m.castShadow = shadow; m.receiveShadow = true
      s.add(m)
      return m
    }

    // ışıklar
    this.ambient = new THREE.HemisphereLight(0x8fa6ff, 0x1a120c, 0.5)
    s.add(this.ambient)
    const moon = new THREE.DirectionalLight(0x9db4ff, 0.55)
    moon.position.set(-1.5, 3, -6)
    s.add(moon)

    this.lamp = new THREE.SpotLight(0xffc27a, 20, 6, Math.PI / 4.2, 0.55, 1.6)
    this.lamp.position.set(0.78, 1.52, -2.25)
    this.lamp.target.position.set(0.15, 0.76, -2.15)
    this.lamp.castShadow = true
    this.lamp.shadow.mapSize.set(1024, 1024)
    this.lamp.shadow.bias = -0.0008
    s.add(this.lamp, this.lamp.target)

    this.alarm = new THREE.PointLight(0xff1f2e, 0, 7, 1.4)
    this.alarm.position.set(0, 2.4, -1.2)
    s.add(this.alarm)

    // zemin, duvarlar, tavan
    const floorTex = woodTexture()
    floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping
    floorTex.repeat.set(3, 3)
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.7 }))
    floor.rotation.x = -Math.PI / 2
    floor.position.set(0, 0, -0.5)
    floor.receiveShadow = true
    s.add(floor)
    const wallMat = std(0x232838, 0.95)
    const wallBack = box(6, 3, 0.1, wallMat, 0, 1.5, -3.05, false)
    wallBack.castShadow = false
    box(0.1, 3, 6, std(0x262b3b, 0.95), -3.05, 1.5, -0.5, false)
    box(0.1, 3, 6, std(0x20242f, 0.95), 3.05, 1.5, -0.5, false)
    box(6, 0.1, 6, std(0x15171f, 1), 0, 3.05, -0.5, false)
    // süpürgelik
    box(6, 0.1, 0.03, std(0x15171f), 0, 0.05, -2.99, false)

    // pencere: arka duvarda, gece şehir manzarası
    const sky = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.1), new THREE.MeshBasicMaterial({ map: nightTexture(), toneMapped: false }))
    sky.position.set(-1.25, 1.9, -2.99)
    s.add(sky)
    const frame = std(0xd9d4c7, 0.6)
    box(1.62, 0.06, 0.08, frame, -1.25, 2.48, -2.96)
    box(1.62, 0.06, 0.08, frame, -1.25, 1.32, -2.96)
    box(0.06, 1.2, 0.08, frame, -2.03, 1.9, -2.96)
    box(0.06, 1.2, 0.08, frame, -0.47, 1.9, -2.96)
    box(0.04, 1.12, 0.05, frame, -1.25, 1.9, -2.96)
    box(1.75, 0.04, 0.2, frame, -1.25, 1.28, -2.88) // pervaz

    // masa
    const wood = new THREE.MeshStandardMaterial({ map: woodTexture(0x6b4a33), roughness: 0.55 })
    box(2.3, 0.06, 0.95, wood, 0, 0.76, -2.42)
    const leg = std(0x1b1d22, 0.4, 0.6)
    for (const [x, z] of [[-1.08, -2.82], [1.08, -2.82], [-1.08, -2.02], [1.08, -2.02]]) box(0.05, 0.73, 0.05, leg, x, 0.365, z)

    // monitör ve web kamerası
    const dark = std(0x0d0f14, 0.35, 0.4)
    box(0.95, 0.56, 0.035, dark, -0.05, 1.32, -2.72)
    this.screenMat = new THREE.MeshStandardMaterial({ color: 0x050608, emissive: 0x3f6bff, emissiveIntensity: 0.9, roughness: 0.2 })
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.89, 0.5), this.screenMat)
    screen.position.set(-0.05, 1.32, -2.7)
    s.add(screen)
    box(0.06, 0.25, 0.05, dark, -0.05, 0.93, -2.74)
    box(0.3, 0.02, 0.2, dark, -0.05, 0.8, -2.72)
    box(0.12, 0.04, 0.05, dark, -0.05, 1.625, -2.71)
    this.camLed = new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff2030, emissiveIntensity: 0.05 })
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.008, 10, 10), this.camLed)
    led.position.set(-0.02, 1.625, -2.684)
    s.add(led)
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.012, 16), std(0x222831, 0.1, 0.8))
    lens.position.set(-0.05, 1.625, -2.684)
    s.add(lens)
    this.screenGlow = new THREE.PointLight(0x3f6bff, 2, 2.2, 1.8)
    this.screenGlow.position.set(-0.05, 1.3, -2.45)
    s.add(this.screenGlow)

    // klavye, kupa, kitaplar, bitki
    box(0.5, 0.025, 0.16, std(0x1c1f27, 0.5), -0.05, 0.8, -2.25)
    const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.1, 20), std(0xe8e1d4, 0.5))
    mug.position.set(0.55, 0.84, -2.2); mug.castShadow = true; s.add(mug)
    const bookColors = [0x9b2c2c, 0x2c4a9b, 0xc79a3a, 0x2f6b4f]
    bookColors.forEach((c, i) => box(0.34 - i * 0.02, 0.05, 0.25, std(c, 0.85), -0.82, 0.815 + i * 0.05, -2.45 + (i % 2) * 0.02).rotation.y = i * 0.12)
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.06, 0.14, 16), std(0xb5643c, 0.9))
    pot.position.set(0.95, 0.86, -2.68); pot.castShadow = true; s.add(pot)
    const leafMat = std(0x2f7a4a, 0.8)
    for (let i = 0; i < 7; i++) {
      const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.32, 6), leafMat)
      const a = (i / 7) * Math.PI * 2
      leaf.position.set(0.95 + Math.cos(a) * 0.04, 1.06, -2.68 + Math.sin(a) * 0.04)
      leaf.rotation.set(Math.sin(a) * 0.45, 0, -Math.cos(a) * 0.45)
      leaf.castShadow = true
      s.add(leaf)
    }

    // masa lambası
    const lampMat = std(0x2b2f36, 0.35, 0.7)
    box(0.18, 0.025, 0.18, lampMat, 0.78, 0.79, -2.55)
    const arm1 = box(0.025, 0.55, 0.025, lampMat, 0.8, 1.05, -2.5)
    arm1.rotation.z = -0.25
    const arm2 = box(0.025, 0.4, 0.025, lampMat, 0.75, 1.42, -2.38)
    arm2.rotation.x = 0.9
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.16, 24, 1, true), new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.4, metalness: 0.6, side: THREE.DoubleSide }))
    shade.position.set(0.76, 1.56, -2.24); shade.rotation.x = 0.5; shade.rotation.z = 0.35
    s.add(shade)
    this.bulb = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffd9a0, emissiveIntensity: 2 })
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.035, 16, 16), this.bulb)
    bulb.position.set(0.77, 1.51, -2.23)
    s.add(bulb)

    // sol duvar: mantar pano ve notlar (gruplar)
    const cork = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.1), new THREE.MeshStandardMaterial({ map: corkTexture(), roughness: 1 }))
    cork.position.set(-2.99, 1.55, -1.55); cork.rotation.y = Math.PI / 2; cork.receiveShadow = true
    s.add(cork)
    const corkFrame = std(0x5a3f2b, 0.6)
    box(0.05, 0.05, 1.68, corkFrame, -2.98, 2.12, -1.55)
    box(0.05, 0.05, 1.68, corkFrame, -2.98, 0.98, -1.55)
    box(0.05, 1.18, 0.05, corkFrame, -2.98, 1.55, -0.73)
    box(0.05, 1.18, 0.05, corkFrame, -2.98, 1.55, -2.37)
    const notes = [0xffe066, 0x8fd3ff, 0xff9eb5, 0xb8f28a, 0xffe066, 0xffc078]
    notes.forEach((c, i) => {
      const n = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.26), std(c, 0.9))
      n.position.set(-2.975, 1.8 - Math.floor(i / 3) * 0.48, -2.05 + (i % 3) * 0.48)
      n.rotation.y = Math.PI / 2; n.rotation.x = ((i * 37) % 9 - 4) * 0.03
      n.castShadow = true
      s.add(n)
      const pin = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 8), std(i % 2 ? 0xd63031 : 0x2d6cdf, 0.3))
      pin.position.set(-2.96, n.position.y + 0.1, n.position.z)
      s.add(pin)
    })
    // panoya ip: notları birbirine bağlayan kırmızı iplik
    const yarn = new THREE.Line(new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-2.958, 1.9, -2.05), new THREE.Vector3(-2.958, 1.42, -1.57), new THREE.Vector3(-2.958, 1.9, -1.09)
    ]), new THREE.LineBasicMaterial({ color: 0xd63031 }))
    s.add(yarn)

    // sağ duvar: çekmeceli dolap ve raf (ayarlar)
    const cab = std(0x3a3f4b, 0.6)
    box(0.5, 1.0, 1.1, cab, 2.75, 0.5, -1.5)
    const knob = std(0xc9a86a, 0.3, 0.9)
    for (let i = 0; i < 3; i++) {
      box(0.02, 0.28, 1.0, std(0x444a58, 0.55), 2.49, 0.2 + i * 0.32, -1.5)
      box(0.03, 0.03, 0.16, knob, 2.47, 0.2 + i * 0.32, -1.5)
    }
    box(0.35, 0.03, 1.1, std(0x6b4a33, 0.6), 2.82, 1.6, -1.5)
    ;[0x2c4a9b, 0x9b2c2c, 0xdedede, 0x2f6b4f, 0xc79a3a].forEach((c, i) => box(0.22, 0.26 + (i % 2) * 0.05, 0.05, std(c, 0.8), 2.82, 1.75 + (i % 2) * 0.025, -1.9 + i * 0.07))
    const globe = new THREE.Mesh(new THREE.SphereGeometry(0.12, 24, 24), std(0x3b7fb8, 0.5))
    globe.position.set(2.8, 1.18, -1.2); globe.castShadow = true; s.add(globe)
    box(0.12, 0.02, 0.12, knob, 2.8, 1.01, -1.2)

    // köşe ışıkları: rafın altında sıcak LED şerit, panonun üstünde resim lambası
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.012, 1.0), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffb36b, emissiveIntensity: 3 }))
    strip.position.set(2.68, 1.575, -1.5)
    s.add(strip)
    const shelfGlow = new THREE.PointLight(0xffa860, 3.2, 2.6, 1.6)
    shelfGlow.position.set(2.6, 1.45, -1.5)
    s.add(shelfGlow)
    const picLamp = box(0.08, 0.05, 0.9, std(0x2b2f36, 0.35, 0.7), -2.9, 2.22, -1.55, false)
    picLamp.castShadow = false
    const corkLight = new THREE.SpotLight(0xffe2b8, 9, 3, Math.PI / 3, 0.7, 1.5)
    corkLight.position.set(-2.6, 2.35, -1.55)
    corkLight.target.position.set(-3, 1.4, -1.55)
    s.add(corkLight, corkLight.target)

    // duvar saati masanın üstünde
    const clock = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.03, 40), std(0xf2efe8, 0.5))
    clock.rotation.x = Math.PI / 2; clock.position.set(0.95, 2.3, -2.98); s.add(clock)
    const hand = std(0x111111)
    const h1 = box(0.01, 0.11, 0.01, hand, 0.95, 2.34, -2.955, false); h1.rotation.z = -0.6
    const h2 = box(0.008, 0.14, 0.01, hand, 0.99, 2.3, -2.955, false); h2.rotation.z = -1.9

    // halı
    const rug = new THREE.Mesh(new THREE.CircleGeometry(1.1, 48), std(0x3a2f4a, 1))
    rug.rotation.x = -Math.PI / 2; rug.position.set(0, 0.005, -1.4); rug.receiveShadow = true; s.add(rug)
  }
}

// ------------------------------------------------------------------ kodla çizilen dokular
function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  draw(c.getContext('2d')!)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

function woodTexture(base = 0x4a3426): THREE.CanvasTexture {
  return canvasTex(256, 256, (g) => {
    g.fillStyle = '#' + base.toString(16).padStart(6, '0')
    g.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 70; i++) {
      g.strokeStyle = `rgba(${i % 3 ? 20 : 120},${i % 3 ? 12 : 85},${i % 3 ? 6 : 50},${0.08 + Math.random() * 0.12})`
      g.lineWidth = 1 + Math.random() * 2
      const y = Math.random() * 256
      g.beginPath(); g.moveTo(0, y)
      g.bezierCurveTo(80, y + Math.random() * 8 - 4, 170, y + Math.random() * 8 - 4, 256, y)
      g.stroke()
    }
    g.fillStyle = 'rgba(0,0,0,.25)'
    for (let x = 0; x < 256; x += 64) g.fillRect(x, 0, 1.5, 256) // tahta araları
  })
}

function corkTexture(): THREE.CanvasTexture {
  return canvasTex(256, 256, (g) => {
    g.fillStyle = '#a87b4f'; g.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = Math.random() > 0.5 ? 'rgba(80,50,25,.35)' : 'rgba(210,170,120,.3)'
      g.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 2, 1 + Math.random() * 2)
    }
  })
}

function nightTexture(): THREE.CanvasTexture {
  return canvasTex(512, 384, (g) => {
    const sky = g.createLinearGradient(0, 0, 0, 384)
    sky.addColorStop(0, '#0b1230'); sky.addColorStop(0.6, '#1f2a5a'); sky.addColorStop(1, '#3a2f5a')
    g.fillStyle = sky; g.fillRect(0, 0, 512, 384)
    for (let i = 0; i < 120; i++) {
      g.fillStyle = `rgba(255,255,255,${Math.random() * 0.8})`
      g.fillRect(Math.random() * 512, Math.random() * 220, 1.4, 1.4)
    }
    // ay
    const moon = g.createRadialGradient(400, 80, 4, 400, 80, 60)
    moon.addColorStop(0, 'rgba(255,250,230,1)'); moon.addColorStop(0.35, 'rgba(255,245,215,.95)'); moon.addColorStop(0.4, 'rgba(255,240,200,.25)'); moon.addColorStop(1, 'rgba(255,240,200,0)')
    g.fillStyle = moon; g.fillRect(320, 0, 160, 160)
    // şehir silueti ve yanan pencereler
    let x = 0
    while (x < 512) {
      const w = 24 + Math.random() * 46
      const h = 70 + Math.random() * 170
      g.fillStyle = `rgb(${10 + Math.random() * 10},${12 + Math.random() * 10},${26 + Math.random() * 14})`
      g.fillRect(x, 384 - h, w, h)
      for (let wy = 384 - h + 8; wy < 380; wy += 11) {
        for (let wx = x + 5; wx < x + w - 5; wx += 9) {
          if (Math.random() > 0.72) {
            g.fillStyle = Math.random() > 0.2 ? 'rgba(255,205,120,.85)' : 'rgba(150,200,255,.8)'
            g.fillRect(wx, wy, 4, 5)
          }
        }
      }
      x += w + 2
    }
  })
}
