const mathFunctions: Record<string, (value: number) => number> = {
  sqrt: Math.sqrt,
  cbrt: Math.cbrt,
  abs: Math.abs,
  round: Math.round,
  floor: Math.floor,
  ceil: Math.ceil,
  trunc: Math.trunc,
  sign: Math.sign,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  log: Math.log10,
  log2: Math.log2,
  ln: Math.log,
  exp: Math.exp,
}

const mathConstants: Record<string, number> = {
  pi: Math.PI,
  tau: Math.PI * 2,
  e: Math.E,
}

const standaloneConstants = new Set(['pi', 'tau'])

function factorial(n: number): number {
  if (!Number.isInteger(n) || n < 0 || n > 170) throw new Error('Factorial out of range')
  let result = 1
  for (let i = 2; i <= n; i++) result *= i
  return result
}

const tokenPattern = /(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|(?<![a-z])(?:sqrt|cbrt|abs|round|floor|ceil|trunc|sign|asin|acos|atan|sin|cos|tan|log2|log|ln|exp|pi|tau|mod|e)(?![a-z])|[()+\-*/^%!]/gi

function insertImplicitMultiplication(rawTokens: string[]): string[] {
  const out: string[] = []
  for (let i = 0; i < rawTokens.length; i++) {
    const cur = rawTokens[i]!
    if (i > 0) {
      const prev = rawTokens[i - 1]!
      const prevLower = prev.toLowerCase()
      const curLower = cur.toLowerCase()
      const prevIsNumber = /^\d|^\.\d/.test(prev)
      const prevIsConstant = Object.hasOwn(mathConstants, prevLower)
      const prevEndsValue = prevIsNumber || prevIsConstant || prev === ')' || prev === '!' || prev === '%'
      const curIsFunction = Object.hasOwn(mathFunctions, curLower)
      const curIsConstant = Object.hasOwn(mathConstants, curLower)
      const curIsNumber = /^\d|^\.\d/.test(cur)
      const curStartsGroup = cur === '(' || curIsFunction || curIsConstant
      if ((prevEndsValue && curStartsGroup) || ((prev === ')' || prev === '!') && curIsNumber)) out.push('*')
    }
    out.push(cur)
  }
  return out
}

/** A bounded arithmetic parser. Never evaluates JavaScript or loads code. */
export function calculate(raw: string): string | null {
  if (raw.length > 200) return null
  // Natural percentage phrases such as "15% of 200", "20% off 80", or "200 + 15%".
  let input = raw.trim()
  const percentOff = /^(\d+(?:\.\d+)?)\s*%\s+off\s+\$?(.+)$/i.exec(input)
  if (percentOff) input = `(${percentOff[2]}) * (1 - ${percentOff[1]}%)`
  else {
    const percentOf = /^(\d+(?:\.\d+)?)\s*%\s+of\s+\$?(.+)$/i.exec(input)
    if (percentOf) input = `(${percentOf[1]}%) * (${percentOf[2]})`
    else {
      const addPercent = /^(.+?)\s*([+-])\s*(\d+(?:\.\d+)?)\s*%$/.exec(input)
      if (addPercent) input = `(${addPercent[1]}) * (1 ${addPercent[2]} ${addPercent[3]}%)`
    }
  }
  // Allow currency-prefixed arithmetic like "$120 + $45.50" or "$85 * 1.18" without hijacking lone "$100".
  if (input.includes('$') && /[+\-*/^%()×÷−]/.test(input)) input = input.replace(/\$(?=\d|\.\d)/g, '')
  if (!/\d|\b(?:pi|tau|e)\b/i.test(input)) return null
  // Accept the multiplication, division and minus signs people paste, and ** as a power.
  // Well-formed thousands separators such as 1,250 are digits; other commas stay invalid.
  input = input
    .replace(/(?<![\d.])\d{1,3}(?:,\d{3})+(?!\d)/g, group => group.replaceAll(',', ''))
    .replaceAll('×', '*')
    .replaceAll('÷', '/')
    .replaceAll('−', '-')
    .replaceAll('**', '^')
  const matched = input.match(tokenPattern)
  if (!matched || matched.join('') !== input.replace(/\s/g, '')) return null
  // A lone number or single-letter constant without an operation is a search term, not a calculation.
  if (matched.length === 1 && !standaloneConstants.has(matched[0]!.toLowerCase())) return null
  const tokens = insertImplicitMultiplication(matched)
  let index = 0
  function expression(min = 0): number {
    const token = tokens[index++]
    if (token === undefined) throw new Error('Expected a value')
    const lower = token.toLowerCase()
    let value: number
    if (token === '+' || token === '-') value = (token === '-' ? -1 : 1) * expression(3)
    else if (token === '(') {
      value = expression()
      if (tokens[index++] !== ')') throw new Error('Missing parenthesis')
    }
    else if (Object.hasOwn(mathFunctions, lower)) {
      if (tokens[index++] !== '(') throw new Error('Expected (')
      const argument = expression()
      if (tokens[index++] !== ')') throw new Error('Missing parenthesis')
      value = mathFunctions[lower]!(argument)
    }
    else if (Object.hasOwn(mathConstants, lower)) value = mathConstants[lower]!
    else if (/^\d|^\.\d/.test(token)) value = Number(token)
    else throw new Error('Expected a number')
    while (index < tokens.length && tokens[index] === '!') {
      value = factorial(value)
      index++
    }
    while (index < tokens.length) {
      const op = tokens[index]!.toLowerCase()
      if (op === '%') {
        value /= 100
        index++
        continue
      }
      if (op === '!') {
        value = factorial(value)
        index++
        continue
      }
      const precedence = op === '+' || op === '-' ? 1 : op === '*' || op === '/' || op === 'mod' ? 2 : op === '^' ? 4 : 0
      if (!precedence || precedence < min) break
      index++
      const rhs = expression(op === '^' ? precedence : precedence + 1)
      if (op === '+') value += rhs
      else if (op === '-') value -= rhs
      else if (op === '*') value *= rhs
      else if (op === '/') value /= rhs
      else if (op === 'mod') value %= rhs
      else value **= rhs
    }
    return value
  }
  try {
    const value = expression()
    if (index !== tokens.length || !Number.isFinite(value)) return null
    if (Number.isInteger(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER) return String(value)
    return String(Number(value.toPrecision(12)))
  }
  catch { return null }
}
