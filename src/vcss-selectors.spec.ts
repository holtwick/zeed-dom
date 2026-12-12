import { describe, expect, it } from 'vitest'
import { matchSelector, parseSelector } from './vcss'
import { parseHTML } from './vdomparser'

const doc = parseHTML(`
<div id="root" class="box main">
  <h1 lang="en-US" title="big title">T</h1>
  <p class="a">1</p>
  <p class="b" data-x="foo-bar">2</p>
  <span>3</span>
  <ul><li>i1</li><li>i2</li><li>i3</li><li>i4</li><li>i5</li><li>i6</li><li>i7</li><li>i8</li><li>i9</li><li>i10</li><li>i11</li><li>i12</li></ul>
</div>
`)

const texts = (selector: string) => doc.querySelectorAll(selector).map(e => e.textContent)

describe('css selectors', () => {
  it('should match attribute operators', () => {
    expect(texts('[data-x^="foo"]')).toEqual(['2'])
    expect(texts('[data-x$="bar"]')).toEqual(['2'])
    expect(texts('[data-x*="o-b"]')).toEqual(['2'])
    expect(texts('[lang|="en"]')).toEqual(['T'])
    expect(texts('[lang|="e"]')).toEqual([])
    expect(texts('[title]')).toEqual(['T'])
    expect(texts('[data-x="nope"]')).toEqual([])
  })

  it('should match ~= as substring, except for class', () => {
    // Deliberately not CSS (whole word), existing users rely on it, see vcss.spec
    expect(texts('[title~="big"]')).toEqual(['T'])
    expect(texts('[title~="bi"]')).toEqual(['T'])
    expect(doc.querySelectorAll('[class~="box"]').length).toBe(1)
    expect(doc.querySelectorAll('[class~="bo"]').length).toBe(0)
  })

  it('should match sibling combinators', () => {
    expect(texts('p.a + p')).toEqual(['2'])
    expect(texts('h1 + p')).toEqual(['1'])
    expect(texts('h1 ~ span')).toEqual(['3'])
    expect(texts('span ~ p')).toEqual([])
  })

  it('should match the universal selector and child combinator', () => {
    expect(texts('#root > *').length).toBe(5)
    expect(texts('ul > *').length).toBe(12)
  })

  it('should match structural pseudo classes', () => {
    expect(texts('li:first-child')).toEqual(['i1'])
    expect(texts('li:last-child')).toEqual(['i12'])
    expect(texts('li:nth-child(2)')).toEqual(['i2'])
    expect(texts('li:nth-child(12)')).toEqual(['i12'])
    expect(texts('p:not(.a)')).toEqual(['2'])
  })

  it('should match :is() and :where()', () => {
    expect(texts(':is(h1, span)')).toEqual(['T', '3'])
    expect(texts('p:is(.a, .c)')).toEqual(['1'])
    expect(texts('#root > :where(p.b, [lang])')).toEqual(['T', '2'])
    expect(texts('li:is(:first-child, :nth-child(3))')).toEqual(['i1', 'i3'])
    expect(texts(':is(ul, div) > p:not(:is(.a))')).toEqual(['2'])
    expect(texts('p:not(:not(.a))')).toEqual(['1'])
    expect(doc.querySelector('#root')?.matches(':where(div.box)')).toBe(true)
  })

  it('should not match selectors with combinators inside :is() and :not()', () => {
    // Not supported yet, no match is better than a wrong one: `p:not(body p)`
    // matched every `p` before
    expect(texts('p:is(#root p)')).toEqual([])
    expect(texts('p:is(.a, #root p)')).toEqual(['1'])
    expect(texts('p:not(#root p)')).toEqual([])
    expect(texts('p:not(.x p)')).toEqual([])
  })

  it('should treat :nth-child() without number as :first-child', () => {
    expect(texts('li:nth-child()')).toEqual(['i1'])
    expect(texts('li:nth-child(0)')).toEqual([])
  })

  it('should keep the rules of a selector list apart', () => {
    // Each rule remembers its failures by the index of its parts, the same
    // index means something else in the other rule
    const tree = parseHTML('<section><div><p>1</p></div></section><div><span><p>2</p></span></div>')
    const found = (selector: string) => tree.querySelectorAll(selector).map(e => e.textContent)
    expect(found('span div p, div p')).toEqual(['1', '2'])
    expect(found('section p, span p')).toEqual(['1', '2'])
    expect(found('article div p, section > div > p')).toEqual(['1'])
    expect(found('section span p, div ~ div span p')).toEqual([])
  })

  it('should see changes of the tree between queries', () => {
    const tree = parseHTML('<section></section><div><span><p>x</p></span></div>')
    expect(tree.querySelector('section span p')).toBeUndefined()
    tree.querySelector('section')!.appendChild(tree.querySelector('span')!)
    expect(tree.querySelector('section span p')?.textContent).toBe('x')
    expect(tree.querySelectorAll('div span p')).toEqual([])
  })

  it('should limit the selector cache', () => {
    for (let i = 0; i < 1100; i++)
      parseSelector(`[data-id="${i}"]`)
    const el = parseHTML('<p data-id="7">x</p>').firstChild as any
    expect(matchSelector('[data-id="7"]', el)).toBe(true)
    expect(matchSelector('[data-id="1099"]', el)).toBe(false)
  })

  it('should not match unsupported pseudo classes', () => {
    expect(texts('p:hover')).toEqual([])
  })
})
