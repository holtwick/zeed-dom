/**
 * Writes the line coverage of the last `pnpm test` into the badge in
 * README.md. Run `pnpm coverage:badge` after `pnpm test`.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import process from 'node:process'

const summary = JSON.parse(readFileSync('coverage/coverage-summary.json', 'utf8'))
const pct: number = summary.total.lines.pct
const color = pct >= 95
  ? 'brightgreen'
  : pct >= 90
    ? 'green'
    : pct >= 80
      ? 'yellow'
      : 'red'
const badge = `[![coverage](https://img.shields.io/badge/coverage-${Math.floor(pct)}%25-${color})](vitest.config.ts)`

const readme = readFileSync('README.md', 'utf8')
const pattern = /\[!\[coverage\]\([^)]*\)\]\([^)]*\)/
if (!pattern.test(readme)) {
  console.error('No coverage badge found in README.md')
  process.exit(1)
}
writeFileSync('README.md', readme.replace(pattern, badge))
process.stdout.write(`Coverage badge: ${pct}% lines\n`)
