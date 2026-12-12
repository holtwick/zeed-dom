import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { handleHTMLFile } from './node'

describe('handleHTMLFile', () => {
  const dir = mkdtempSync(join(tmpdir(), 'zeed-dom-'))
  const html = '<!DOCTYPE html><html><head></head><body><p>a</p></body></html>'

  it('writes the file back when the handler changed it', () => {
    const path = join(dir, 'change.html')
    writeFileSync(path, html)
    const out = handleHTMLFile(path, (doc) => {
      doc.querySelector('p')!.textContent = 'b'
    })
    expect(out).toContain('<p>b</p>')
    expect(readFileSync(path, 'utf-8')).toBe(out)
  })

  it('leaves the file alone when nothing changed', () => {
    const path = join(dir, 'same.html')
    writeFileSync(path, html)
    const before = statSync(path).mtimeMs
    expect(handleHTMLFile(path, () => {})).toBe(html)
    expect(statSync(path).mtimeMs).toBe(before)
  })

  it('always writes to outPath', () => {
    const path = join(dir, 'in.html')
    const outPath = join(dir, 'out.html')
    writeFileSync(path, html)
    const out = handleHTMLFile(path, () => {}, outPath)
    expect(readFileSync(outPath, 'utf-8')).toBe(out)
    expect(readFileSync(path, 'utf-8')).toBe(html)
  })
})
