import { expect, test } from 'bun:test'
import { convertCurrency, conversionResult, formatQuantity, parseConversion, resolveCurrency, resolveUnit } from '../resources/functions/convert'

const answer = (input: string) => conversionResult(input)?.content ?? null
const rates = { rates: { USD: 1.1, GBP: 0.85, JPY: 160 }, updatedAt: Date.parse('2026-10-30T00:00:00Z') }

test('lengths, mass, volume, speed, area, data and time convert correctly', () => {
  expect(answer('5 km in miles')).toBe('3.106855961')
  expect(answer('1 mi to km')).toBe('1.609344')
  expect(answer('6 ft in cm')).toBe('182.88')
  expect(answer('10 kg to lb')).toBe('22.04622622')
  expect(answer('16 oz = lb')).toBe('1')
  expect(answer('1 gal in l')).toBe('3.785411784')
  expect(answer('2 cups in ml')).toBe('473.176473')
  expect(answer('60 mph in km/h')).toBe('96.56064')
  expect(answer('1 acre in sq m')).toBe('4046.856422')
  expect(answer('1 ha to m2')).toBe('10000')
  expect(answer('2 hours in minutes')).toBe('120')
  expect(answer('1 week -> days')).toBe('7')
  expect(answer('1.5 GB in MB')).toBe('1500')
  expect(answer('1 GiB in MiB')).toBe('1024')
  expect(answer('8 bits to bytes')).toBe('1')
})

test('temperatures convert through kelvin without drifting', () => {
  expect(answer('0 c in f')).toBe('32')
  expect(answer('212 °F to °C')).toBe('100')
  expect(answer('-40 f to c')).toBe('-40')
  expect(answer('300 kelvin in celsius')).toBe('26.85')
  expect(answer('72 degrees fahrenheit in celsius')).toBe('22.22222222')
})

test('compact, grouped and signed numbers parse; anything else is not a conversion', () => {
  expect(parseConversion('5km in mi')).toEqual({ amount: 5, from: 'km', to: 'mi' })
  expect(parseConversion('1,250 m to km')).toEqual({ amount: 1250, from: 'm', to: 'km' })
  expect(parseConversion('.5 kg as g')).toEqual({ amount: 0.5, from: 'kg', to: 'g' })
  expect(parseConversion('$20 in eur')).toEqual({ amount: 20, from: 'USD', to: 'eur' })
  for (const text of ['', 'km in mi', '5 km', '5 in', 'in the morning', 'x'.repeat(200), '5 km in']) expect(parseConversion(text)).toBeNull()
})

test('units from different categories never convert', () => {
  expect(conversionResult('5 kg in km')).toBeNull()
  expect(conversionResult('5 foo in bar')).toBeNull()
  expect(resolveUnit('kg')?.category).toBe('mass')
  expect(resolveUnit('Kg')?.category).toBe('mass')
  expect(resolveUnit('furlongs')).toBeNull()
})

test('data units respect the case that changes their meaning', () => {
  expect(resolveUnit('Mb')?.symbol).toBe('Mbit')
  expect(resolveUnit('MB')?.symbol).toBe('MB')
  expect(resolveUnit('mb')?.symbol).toBe('MB')
  expect(answer('1 MB in KB')).toBe('1000')
  expect(answer('8 Mb to MB')).toBe('1')
})

test('results read well and copy as plain numbers', () => {
  expect(conversionResult('5 km in miles')?.title).toBe('5 km = 3.106855961 mi')
  expect(conversionResult('5 km in miles')?.kind).toBe('calculator')
  expect(formatQuantity(1234567.891)).toBe('1234567.891')
  expect(formatQuantity(0.1 + 0.2)).toBe('0.3')
  expect(formatQuantity(1e21)).toBe('1e21')
  expect(formatQuantity(0.0000001234)).toBe('1.234e-7')
  expect(formatQuantity(0)).toBe('0')
})

test('currencies resolve by code, name and symbol', () => {
  expect(resolveCurrency('usd')).toBe('USD')
  expect(resolveCurrency('Euros')).toBe('EUR')
  expect(resolveCurrency('pounds')).toBe('GBP')
  expect(resolveCurrency('xyz')).toBeNull()
  expect(resolveCurrency('use')).toBeNull()
})

test('currency conversion needs opt-in, then waits for rates, then uses euro based rates', () => {
  expect(conversionResult('100 usd to eur')).toMatchObject({ kind: 'setup', content: 'search' })
  expect(conversionResult('100 usd to eur', { enabled: true, table: null })).toMatchObject({ kind: 'setup', title: 'Exchange rates are still downloading' })
  const on = { enabled: true as const, table: rates }
  expect(conversionResult('110 usd to eur', on)?.content).toBe('100')
  expect(conversionResult('100 eur to usd', on)?.content).toBe('110')
  expect(conversionResult('$110 in gbp', on)?.content).toBe('85')
  expect(conversionResult('1 gbp in jpy', on)?.content).toBe('188.2353')
  expect(conversionResult('1000 eur in jpy', on)?.content).toBe('160000.00')
  expect(conversionResult('100 usd to xyz', on)).toBeNull()
  expect(conversionResult('100 usd to cad', on)).toBeNull()
  expect(conversionResult('100 usd to eur', on)?.subtitle).toContain('2026-10-30')
  expect(convertCurrency(1, 'EUR', 'EUR', rates)).toBe(1)
  expect(convertCurrency(1, 'USD', 'EUR', { rates: { USD: 0 }, updatedAt: 0 })).toBeNull()
})

test('inherited object keys are never treated as units or currencies', () => {
  for (const word of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf']) {
    expect(resolveUnit(word)).toBeNull()
    expect(resolveCurrency(word)).toBeNull()
    expect(conversionResult(`5 ${word} in ${word}`, { enabled: true, table: rates })).toBeNull()
  }
})

test('text that cannot be a conversion is rejected before any pattern runs', () => {
  for (const text of ['hello world', '5 km', 'in to as', 'x'.repeat(119), '1'.repeat(119), `${'5 '.repeat(50)}in`]) expect(parseConversion(text)).toBeNull()
  expect(parseConversion('5km=3mi')).toEqual({ amount: 5, from: 'km', to: '3mi' })
  const started = performance.now()
  for (let i = 0; i < 2000; i++) parseConversion(`${'a '.repeat(30)}${i} to ${'b '.repeat(20)}`)
  expect(performance.now() - started).toBeLessThan(500)
})

test('target currency symbols, signed currency prefixes, dollar variants, Kelvin K, and extra units work cleanly', () => {
  const on = { enabled: true as const, table: { rates: { USD: 1.1, GBP: 0.85, JPY: 160, CAD: 1.5 }, updatedAt: Date.parse('2026-10-30T00:00:00Z') } }
  expect(conversionResult('110 USD to €', on)?.content).toBe('100')
  expect(conversionResult('100 EUR to $', on)?.content).toBe('110')
  expect(conversionResult('-$110 to eur', on)?.content).toBe('-100')
  expect(conversionResult('-1000 EUR to JPY', on)?.content).toBe('-160000.00')
  expect(conversionResult('$150 cad to eur', on)?.content).toBe('100')
  expect(conversionResult('$100 kg to lb', on)).toBeNull()
  expect(conversionResult('110 USD to EUR', { enabled: true, table: { rates: { USD: 1.1 }, updatedAt: Number.NaN } })?.content).toBe('100')
  expect(conversionResult('300 K to C')?.title).toBe('300 K = 26.85 °C')
  expect(resolveUnit('kb/s')).toBeNull()
  expect(answer('1 ton to lb')).toBe('2000')
  expect(answer('1 sq. ft. to sq. in.')).toBe('144')
  expect(answer('1000 um to mm')).toBe('1')
  expect(answer('1000 ns to us')).toBe('1')
  expect(answer('24 px to rem')).toBe('1.5')
  expect(answer('2 rem in px')).toBe('32')
  expect(answer('1 kcal in cal')).toBe('1000')
  expect(answer('180 deg to rad')).toBe('3.141592654')
  expect(answer('1 kW in W')).toBe('1000')
  expect(answer('1 bar in kPa')).toBe('100')
  expect(answer('1 Gbps to MB/s')).toBe('125')
  expect(answer('100 Mbps in MB/s')).toBe('12.5')
  expect(answer('2.4 GHz to MHz')).toBe('2400')
  expect(answer('2 em in px')).toBe('32')
  expect(answer("5'11\" to cm")).toBe('180.34')
  expect(answer('6 ft 2 in to cm')).toBe('187.96')
  expect(resolveCurrency('rmb')).toBe('CNY')
  expect(resolveCurrency('zloty')).toBe('PLN')
})
