import { resolve } from 'path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

// electron-vite üç ayrı parçayı derler:
//  main     -> Electron'un ana süreci (pencere, tepsi, öndeki program takibi)
//  preload  -> ana süreç ile arayüz arasındaki güvenli köprü
//  renderer -> React arayüzü
export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    resolve: { alias: { '@': resolve('src/renderer/src') } },
    plugins: [react()]
  }
})
