import type { VElement } from './vdom'
import { parse } from 'css-what'

// A `Map`, not an object: `'constructor' in {}` is true, so
// `querySelector('constructor')` returned `Object` and threw. Limited in size,
// selectors built from data like `[data-id="…"]` grew it without end.
const cache = new Map<string, any>()
const CACHE_SIZE = 1000

const COMBINATORS = new Set([
  'descendant',
  'child',
  'sibling',
  'general',
  'adjacent',
  'parent',
  'column-combinator',
])

/**
 * Selectors inside `:not()`, `:is()` and `:where()` and each combinator are
 * matched recursively, so both are limited: `:not(:not(…))` 5000 levels deep
 * or `div div div …` with thousands of `div`s on a deep tree overflowed the
 * stack. Browsers have no such limits, real selectors don't come near them.
 */
const MAX_NESTING = 32
const MAX_COMBINATORS = 256

/** Selectors inside `:not()`, `:is()` and `:where()` that contain a combinator, which are not supported there */
const withCombinator = new WeakSet<object>()

function checkSelector(selectors: any[][]) {
  const stack: [any[][], number][] = [
    [selectors, 0],
  ]
  while (stack.length) {
    const [list, depth] = stack.pop()!
    for (const rules of list) {
      let combinators = 0
      for (const part of rules) {
        if (COMBINATORS.has(part.type)) {
          withCombinator.add(rules)
          if (++combinators > MAX_COMBINATORS)
            throw new SyntaxError(`Selector has more than ${MAX_COMBINATORS} combinators`)
        }
        else if (part.type === 'pseudo' && Array.isArray(part.data)) {
          if (depth >= MAX_NESTING)
            throw new SyntaxError(`Selector is nested more than ${MAX_NESTING} levels deep`)
          stack.push([part.data, depth + 1])
        }
      }
    }
  }
}

export function parseSelector(selector: string) {
  let parsed = cache.get(selector)
  if (parsed === undefined) {
    parsed = parse(selector)
    checkSelector(parsed)
    if (cache.size >= CACHE_SIZE)
      cache.delete(cache.keys().next().value!)
    cache.set(selector, parsed)
  }
  return parsed
}

function previousElement(node: VElement): VElement | null {
  let prev = node.previousSibling
  while (prev && prev.nodeType !== 1) prev = prev.previousSibling
  return prev
}

function nextElement(node: VElement): VElement | null {
  let next = node.nextSibling
  while (next && next.nodeType !== 1) next = next.nextSibling
  return next
}

// Failures known within one match, one set of nodes per index
// in the rule: `matchRule(el, idx)` is false, no ancestor of `el` matches
// `idx`, no previous sibling of `el` matches `idx`. Without them
// `span div div div` on deeply nested `div`s tried every combination of
// ancestors, which took seconds for four `div`s and 200 levels. Bitmasks
// over the index covered only the first 30 parts, `span` and 20 `div`s took
// seconds on 60 levels.
type Memo = (Set<object> | undefined)[]
interface MemoSet { self: Memo, ancestors: Memo, siblings: Memo }

function createMemo(): MemoSet {
  return { self: [], ancestors: [], siblings: [] }
}

// The memo of the rule being matched. Each rule of a selector list has its
// own, the indexes refer to its parts.
const idleMemo = createMemo()
let memo = idleMemo

function setFailed(failed: Memo, idx: number, node: object) {
  (failed[idx] ??= new Set()).add(node)
}

function matchRuleMemo(el: VElement, ruleParts: any[], idx: number): boolean {
  if (memo.self[idx]?.has(el))
    return false
  const result = matchRule(el, ruleParts, idx)
  if (!result)
    setFailed(memo.self, idx, el)
  return result
}

/**
 * Is there a node in the chain after `el` (`parentNode` or `previousSibling`)
 * that matches `idx`? A node whose chain is known to fail ends the walk, and
 * all walked nodes are marked as failing, so each node is walked only once.
 */
function matchChain(el: VElement, ruleParts: any[], idx: number, chainMemo: Memo, ancestors: boolean): boolean {
  if (idx < 0)
    return false
  const failed = chainMemo[idx]
  const walked: any[] = [el]
  let node: any = ancestors
    ? el.parentNode
    : el.previousSibling
  while (node) {
    if (node.nodeType === 1 && matchRuleMemo(node, ruleParts, idx))
      return true
    if (failed?.has(node))
      break
    walked.push(node)
    node = ancestors
      ? node.parentNode
      : node.previousSibling
  }
  for (const n of walked)
    setFailed(chainMemo, idx, n)
  return false
}

// Module level, not inside `matchSelector`: these were created anew on every
// call, which showed up in profiles of `querySelectorAll`
function matchRule(el: VElement | null, ruleParts: any[], idx: number): boolean {
  while (el && el.nodeType !== 1) el = el.parentNode
  if (!el || idx < 0)
    return false
  // A loop over the parts of a compound selector, `p.a.a.a…` recursed once
  // per part and overflowed the stack
  while (true) {
    const part = ruleParts[idx]
    switch (part.type) {
      case 'descendant':
        return matchChain(el, ruleParts, idx - 1, memo.ancestors, true)
      case 'child': {
        let parent = el.parentNode
        while (parent && parent.nodeType !== 1) parent = parent.parentNode
        return !!parent && matchRuleMemo(parent, ruleParts, idx - 1)
      }
      case 'sibling':
      case 'general': // general sibling combinator (~)
        return matchChain(el, ruleParts, idx - 1, memo.siblings, false)
      case 'adjacent': {
        let prev = el.previousSibling
        while (prev && prev.nodeType !== 1) prev = prev.previousSibling
        return !!prev && matchRuleMemo(prev, ruleParts, idx - 1)
      }
    }
    if (!matchSimple(el, part))
      return false
    if (idx === 0)
      return true
    idx--
  }
}

/**
 * Does `element` match one of the selectors in the argument of `:not()`,
 * `:is()` or `:where()`? Selectors with a combinator, like `:is(div p)`, are
 * not supported and never match.
 */
function matchAny(element: VElement, selectors: any[][]): boolean {
  return selectors.some(rules => !withCombinator.has(rules) && rules.every(p => matchSimple(element, p)))
}

function matchSimple(element: VElement, part: any): boolean {
  const { type, name, action, value, data } = part
  if (type === 'attribute') {
    const attrValue = element.getAttribute(name)
    switch (action) {
      case 'equals': return attrValue === value
      case 'start': return !!attrValue?.startsWith(value)
      case 'end': return !!attrValue?.endsWith(value)
      case 'element':
        return name === 'class'
          ? element.classList.contains(value)
          : !!attrValue?.includes(value)
      case 'exists': return element.hasAttribute(name)
      case 'any': return !!attrValue?.includes(value)
      case 'hyphen': // [attr|=val]
        return attrValue === value || !!attrValue?.startsWith(`${value}-`)
      case 'contains': // [attr*=val]
        return !!attrValue?.includes(value)
      default: return false
    }
  }
  if (type === 'tag')
    // Cached on the parsed selector, which is cached itself
    return element.tagName === (part.upperName ??= name.toUpperCase())
  if (type === 'universal')
    return true
  if (type === 'pseudo') {
    if (name === 'is' || name === 'where')
      return matchAny(element, data)
    // Unsupported selectors make `:not()` fail as well, otherwise
    // `p:not(body p)` matched every `p`
    if (name === 'not')
      return !matchAny(element, data) && !data.some((rules: any) => withCombinator.has(rules))
    const parent = element.parentNode
    if (!parent || !parent.childNodes)
      return false
    // Walk the siblings instead of collecting all element children, which
    // made `querySelectorAll('p:first-child')` quadratic for wide parents
    if (name === 'first-child')
      return !previousElement(element)
    if (name === 'last-child')
      return !nextElement(element)
    if (name === 'nth-child') {
      // `data` is the argument as string, e.g. `'12'`, not a list
      const nth = data && data.length > 0
        ? Number.parseInt(data, 10) - 1
        : 0
      if (!(nth >= 0))
        return false
      let idx = 0
      for (let prev = previousElement(element); prev && idx <= nth; prev = previousElement(prev))
        idx++
      return idx === nth
    }
    return false
  }
  return false
}

export function matchSelector(
  selector: string,
  element: VElement,
) {
  return createSelectorMatcher(selector)(element)
}

/**
 * A function that tells whether an element matches `selector`. It keeps what
 * failed between calls, so `querySelectorAll` doesn't redo the work for every
 * element: only use it while the tree does not change.
 */
export function createSelectorMatcher(selector: string): (element: VElement) => boolean {
  const rules: any[][] = parseSelector(selector)
  const memos = rules.map(createMemo)
  return (element: VElement) => {
    for (let i = 0; i < rules.length; i++) {
      const parts = rules[i]
      memo = memos[i]
      try {
        if (matchRule(element, parts, parts.length - 1))
          return true
      }
      finally {
        // So the module doesn't keep the nodes alive
        memo = idleMemo
      }
    }
    return false
  }
}
