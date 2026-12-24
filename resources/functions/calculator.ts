const mathFunctions: Record<string, (value: number) => number> = {
  sqrt: Math.sqrt,
  abs: Math.abs,
  round: Math.round,
  floor: Math.floor,
  ceil: Math.ceil,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  log: Math.log10,
  ln: Math.log,
}

const mathConstants: Record<string, number> = {
  pi: Math.PI,
  tau: Math.PI * 2,
}

/** A bounded arithmetic parser. Never evaluates JavaScript or loads code. */
export function calculate(raw: string): string | null {
  if (raw.length > 200) return null
  // Natural percentage phrases such as "15% of 200" or "200 + 15%".
  let input = raw.trim()
  const percentOf = /^(\d+(?:\.\d+)?)\s*%\s+of\s+(.+)$/i.exec(input)
  if (percentOf) input = `(${percentOf[1]}%) * (${percentOf[2]})`
  else {
    const addPercent = /^(.+?)\s*([+-])\s*(\d+(?:\.\d+)?)\s*%$/.exec(input)
    if (addPercent) input = `(${addPercent[1]}) * (1 ${addPercent[2]} ${addPercent[3]}%)`
  }
  if (!/\d|\b(?:pi|tau)\b/i.test(input)) return null
  // Accept the multiplication, division and minus signs people paste, and ** as a power.
  // Well-formed thousands separators such as 1,250 are digits; other commas stay invalid.
  input = input
    .replace(/(?<![\d.])\d{1,3}(?:,\d{3})+(?!\d)/g, group => group.replaceAll(',', ''))
    .replaceAll('×', '*')
    .replaceAll('÷', '/')
    .replaceAll('−', '-')
    .replaceAll('**', '^')
  const tokens = input.match(/(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|\b(?:sqrt|abs|round|floor|ceil|sin|cos|tan|log|ln|pi|tau|mod)\b|[()+\-*/^%]/gi)
  if (!tokens || tokens.join('') !== input.replace(/\s/g, '')) return null
  // A lone number or constant without an operation is a search term, not a calculation.
  if (tokens.length === 1 && !Object.hasOwn(mathConstants, tokens[0]!.toLowerCase())) return null
  let index = 0
  function expression(min = 0): number {
    const token = tokens![index++]
    if (token === undefined) throw new Error('Expected a value')
    const lower = token.toLowerCase()
    let value: number
    if (token === '+' || token === '-') value = (token === '-' ? -1 : 1) * expression(3)
    else if (token === '(') {
      value = expression()
      if (tokens![index++] !== ')') throw new Error('Missing parenthesis')
    }
    else if (Object.hasOwn(mathFunctions, lower)) {
      if (tokens![index++] !== '(') throw new Error('Expected (')
      const argument = expression()
      if (tokens![index++] !== ')') throw new Error('Missing parenthesis')
      value = mathFunctions[lower]!(argument)
    }
    else if (Object.hasOwn(mathConstants, lower)) value = mathConstants[lower]!
    else if (/^\d|^\.\d/.test(token)) value = Number(token)
    else throw new Error('Expected a number')
    while (index < tokens!.length) {
      const op = tokens![index]!.toLowerCase()
      if (op === '%') {
        value /= 100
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
