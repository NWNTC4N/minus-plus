// Kamera özelliği için gereken dosyaları uygulamanın içine koyar (bir kez çalıştırman yeterli):
//  1) MediaPipe'ın WebAssembly dosyaları (node_modules'tan kopyalanır)
//  2) Yüz ve telefon modelleri (Google'ın sunucusundan bir kez indirilir, ~16 MB)
// Çalıştırma:  npm run kamera-kur

import { cpSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'src', 'renderer', 'public', 'mediapipe')
const wasmSrc = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm')

if (!existsSync(wasmSrc)) {
  console.error('@mediapipe/tasks-vision kurulu değil. Önce "npm install" çalıştır.')
  process.exit(1)
}
mkdirSync(join(out, 'models'), { recursive: true })
cpSync(wasmSrc, join(out, 'wasm'), { recursive: true })
console.log('✓ wasm dosyaları kopyalandı')

const models = {
  'face_landmarker.task':
    'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
  'efficientdet_lite0.tflite':
    'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite',
  'gesture_recognizer.task':
    'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task'
}

for (const [name, url] of Object.entries(models)) {
  const dest = join(out, 'models', name)
  if (existsSync(dest) && statSync(dest).size > 100_000) { console.log(`✓ ${name} zaten var`); continue }
  process.stdout.write(`↓ ${name} indiriliyor… `)
  const res = await fetch(url)
  if (!res.ok) { console.error(`HATA ${res.status}`); process.exit(1) }
  const buf = Buffer.from(await res.arrayBuffer())
  writeFileSync(dest, buf)
  console.log(`${(buf.length / 1e6).toFixed(1)} MB`)
}
console.log('Hazır. Uygulamayı yeniden başlat (npm run dev).')
