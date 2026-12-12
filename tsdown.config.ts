import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: [
    'src/index.browser.ts',
    'src/index.node.ts',
    'src/jsx-runtime.ts',
    'src/jsx-runtime-strict.ts',
  ],
  format: ['esm'],
  dts: true,
  sourcemap: true,
  clean: true,
  outExtensions: () => ({ js: '.js', dts: '.d.ts' }),
})
