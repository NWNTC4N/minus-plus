// MediaPipe modellerini yükler. Dosyalar uygulamanın içinde durur (src/renderer/public/mediapipe),
// internetten indirilmez; kamera görüntüsü de hiçbir yere gönderilmez.
// Dosyaları kurmak için: npm run kamera-kur

import { FaceLandmarker, FilesetResolver, GestureRecognizer, ObjectDetector } from '@mediapipe/tasks-vision'

export interface Models {
  face: FaceLandmarker
  phone: ObjectDetector
  hands: GestureRecognizer
  delegate: 'GPU' | 'CPU'
}

let loading: Promise<Models> | null = null

function asset(path: string): string {
  // Geliştirmede http://localhost/..., paketlenmiş sürümde index.html'in yanındaki klasör
  return new URL(`./mediapipe/${path}`, document.baseURI).href
}

async function create(delegate: 'GPU' | 'CPU'): Promise<Models> {
  const fileset = await FilesetResolver.forVisionTasks(asset('wasm'))
  const face = await FaceLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: asset('models/face_landmarker.task'), delegate },
    runningMode: 'VIDEO',
    numFaces: 1,
    outputFaceBlendshapes: true,              // göz kırpma vb. 52 yüz ifadesi skoru
    outputFacialTransformationMatrixes: true  // kafa açısını buradan hesaplıyoruz
  })
  const phone = await ObjectDetector.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: asset('models/efficientdet_lite0.tflite'), delegate },
    runningMode: 'VIDEO',
    scoreThreshold: 0.2,                      // düşük tut; asıl eşiği ayarlardan biz uyguluyoruz
    maxResults: 3,
    categoryAllowlist: ['cell phone']         // COCO veri setindeki 80 sınıftan sadece telefon
  })
  const hands = await GestureRecognizer.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: asset('models/gesture_recognizer.task'), delegate },
    runningMode: 'VIDEO',
    numHands: 2                               // iki elle "✌️✌️" için iki el birden
  })
  return { face, phone, hands, delegate }
}

/** Modelleri bir kez yükler, sonraki çağrılarda aynısını döner. Önce ekran kartını (GPU) dener. */
export function loadModels(): Promise<Models> {
  if (!loading) {
    loading = (async () => {
      const names = ['face_landmarker.task', 'efficientdet_lite0.tflite', 'gesture_recognizer.task']
      const probes = await Promise.all(names.map((n) => fetch(asset(`models/${n}`), { method: 'HEAD' }).then((r) => r.ok, () => false)))
      if (probes.includes(false)) {
        throw new Error('Model dosyaları bulunamadı. Terminalde "npm run kamera-kur" çalıştırıp uygulamayı yeniden başlat.')
      }
      try {
        return await create('GPU')
      } catch (e) {
        console.warn('GPU ile açılamadı, CPU deneniyor:', e)
        return await create('CPU')
      }
    })()
    loading.catch(() => { loading = null }) // hata olursa sonraki denemede baştan yüklesin
  }
  return loading
}
