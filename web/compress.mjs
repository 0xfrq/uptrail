import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { brotliCompressSync, constants } from 'node:zlib'

for (const file of readdirSync('dist/assets')) {
  if (!/\.(js|css)$/.test(file)) continue
  const path = 'dist/assets/' + file
  writeFileSync(
    path + '.br',
    brotliCompressSync(readFileSync(path), {
      params: { [constants.BROTLI_PARAM_QUALITY]: 7 },
    }),
  )
}
