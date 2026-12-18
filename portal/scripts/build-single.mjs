// dist/ 결과를 HTML 파일 하나로 합친다 (데모 미리보기용). 사용: npm run build:single
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dist = fileURLToPath(new URL('../dist/', import.meta.url))
let html = readFileSync(join(dist, 'index.html'), 'utf8')
const assets = readdirSync(join(dist, 'assets'))
const js = assets.find((f) => f.endsWith('.js'))
const css = assets.find((f) => f.endsWith('.css'))
const jsCode = readFileSync(join(dist, 'assets', js), 'utf8').replace(/<\/script/gi, '<\\/script')
const cssCode = css ? readFileSync(join(dist, 'assets', css), 'utf8') : ''
const icon = 'data:image/svg+xml,' + encodeURIComponent(readFileSync(join(dist, 'icon.svg'), 'utf8'))

html = html
  .replace(/<script type="module" crossorigin src="[^"]+"><\/script>/, '')
  .replace(/<link rel="stylesheet" crossorigin href="[^"]+">/, `<style>${cssCode}</style>`)
  .replace(/<link rel="manifest"[^>]*>/, '')
  .replace(/href="\/icon\.svg"/g, `href="${icon}"`)
  .replace('</body>', () => `<script type="module">${jsCode}</script>\n</body>`)

const out = fileURLToPath(new URL('../../docs/경영지원포탈_1단계_데모.html', import.meta.url))
writeFileSync(out, html)
console.log('written', out, (html.length / 1024).toFixed(0) + ' KB')
