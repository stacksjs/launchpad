import { expect, test } from 'bun:test'
import { asciiResult, aspectResult, bangSearchResult, baseConversionResult, bytesResult, chmodResult, cidrResult, clampResult, colorMixResult, colorResults, colorShadesResults, compoundResult, contrastResult, crc32Hex, cronResult, cssColorResult, dateToEpochResult, diceResult, directPathResult, directUrlResult, durationResult, hashResult, httpStatusResult, instantResults, ipInfoResult, jsonResults, jwtResult, loremResult, macAddressResults, mimeResult, morseResult, numberFormatResult, passwordResult, percentChangeResult, portResult, queryStringResult, readtimeResult, regexResult, relativeDateResult, romanResult, semverResults, sha256Hex, signalResult, tailwindSpacingResult, textAndTimeResults, timezoneConvertResult, tipSplitResult, tokenResult, transferTimeResult, ulidResult, unicodeResult, utilityResults, weekResult, weekdayResult } from '../resources/functions/instant'

test('hex, rgb and hsl colors convert accurately and carry a live hex swatch', () => {
  const fromHex = colorResults('#ff3b30')
  expect(fromHex.map(item => item.content)).toEqual(['rgb(255, 59, 48)', 'hsl(3, 100%, 59%)'])
  expect(fromHex.every(item => item.color === '#ff3b30')).toBe(true)

  const fromShort = colorResults('#fff')
  expect(fromShort[0]?.content).toBe('rgb(255, 255, 255)')
  expect(fromShort[0]?.color).toBe('#ffffff')

  const fromRgb = colorResults('rgb(59, 130, 246)')
  expect(fromRgb[0]?.content).toBe('#3b82f6')
  expect(fromRgb[0]?.color).toBe('#3b82f6')

  const fromHsl = colorResults('hsl(0, 100%, 50%)')
  expect(fromHsl[0]?.content).toBe('#ff0000')
  expect(fromHsl[1]?.content).toBe('rgb(255, 0, 0)')

  for (const invalid of ['', '#12345', 'rgb(256, 0, 0)', 'hsl(0, 120%, 50%)', 'red']) {
    expect(colorResults(invalid)).toEqual([])
  }
})

test('number base conversions translate between hex, binary, octal and decimal', () => {
  expect(baseConversionResult('0xff in dec')?.content).toBe('255')
  expect(baseConversionResult('255 in hex')?.content).toBe('0xff')
  expect(baseConversionResult('42 to bin')?.content).toBe('0b101010')
  expect(baseConversionResult('0b101010 -> dec')?.content).toBe('42')
  expect(baseConversionResult('493 as oct')?.content).toBe('0o755')
  expect(baseConversionResult('0o755 = dec')?.content).toBe('493')
  expect(baseConversionResult('hello in hex')).toBeNull()
})

test('unix timestamps decode and uuid/epoch utilities generate copyable values', () => {
  const fixedNow = Date.UTC(2026, 11, 24, 0, 0, 0)
  const uuid = utilityResults('uuid', { uuid: () => '11111111-2222-4333-8444-555555555555' })
  expect(uuid).toHaveLength(1)
  expect(uuid[0]?.content).toBe('11111111-2222-4333-8444-555555555555')

  const epoch = utilityResults('timestamp', { now: () => fixedNow })
  expect(epoch.map(item => item.content)).toEqual([String(Math.floor(fixedNow / 1000)), '2026-12-24T00:00:00.000Z'])

  const decodedSeconds = utilityResults('1700000000')
  expect(decodedSeconds[0]?.content).toBe('2023-11-14T22:13:20.000Z')
  const decodedMs = utilityResults('1700000000000')
  expect(decodedMs[0]?.content).toBe('2023-11-14T22:13:20.000Z')
  expect(utilityResults('2020')).toEqual([])
})

test('direct URLs, localhost addresses and clean domains open directly without hijacking app names', () => {
  expect(directUrlResult('https://bughq.org/issues')?.content).toBe('https://bughq.org/issues')
  expect(directUrlResult('bughq.org')?.content).toBe('https://bughq.org/')
  expect(directUrlResult('localhost:3000/api')?.content).toBe('http://localhost:3000/api')
  expect(directUrlResult('Safari.app')).toBeNull()
  expect(directUrlResult('notes.txt')).toBeNull()
  expect(directUrlResult('hello world.com')).toBeNull()
})

test('home and absolute paths resolve cleanly for direct browsing', () => {
  const home = '/Users/chris'
  expect(directPathResult('~/Downloads', home)).toMatchObject({ kind: 'file', content: '/Users/chris/Downloads', directory: true })
  expect(directPathResult('~/notes.md', home)).toMatchObject({ kind: 'file', content: '/Users/chris/notes.md', directory: false })
  expect(directPathResult('/Applications', home)).toMatchObject({ kind: 'file', content: '/Applications', directory: false })
  expect(directPathResult('~/Downloads', '')).toBeNull()
  expect(directPathResult('relative/path', home)).toBeNull()
})

test('instantResults routes colors, bases, timestamps, urls and paths in priority order', () => {
  expect(instantResults('#18181b')[0]?.color).toBe('#18181b')
  expect(instantResults('255 in hex')[0]?.content).toBe('0xff')
  expect(instantResults('bughq.org')[0]?.kind).toBe('quicklink')
  expect(instantResults('~/Code', { home: '/Users/chris' })[0]?.content).toBe('/Users/chris/Code')
  expect(instantResults('Safari')).toEqual([])
})

test('world clock, date math, random integers, codecs and text transforms work offline', () => {
  const fixed = Date.UTC(2026, 11, 24, 12, 0, 0)
  const tokyo = textAndTimeResults('time in tokyo', { now: () => fixed })
  expect(tokyo).toHaveLength(1)
  expect(tokyo[0]?.title).toContain('Tokyo')
  expect(tokyo[0]?.subtitle).toContain('World clock')

  const today = textAndTimeResults('today', { now: () => fixed })
  expect(today[0]?.content).toMatch(/^\d{4}-\d{2}-\d{2}$/)

  const until = textAndTimeResults('days until 2027-01-01', { now: () => fixed })
  expect(until[0]?.title).toContain('until 2027-01-01')
  expect(Number(until[0]?.content)).toBeGreaterThanOrEqual(7)
  expect(Number(until[0]?.content)).toBeLessThanOrEqual(9)

  const rand = textAndTimeResults('rand 1 6', { randomInt: () => 4 })
  expect(rand[0]?.content).toBe('4')

  expect(textAndTimeResults('base64 hello world')[0]?.content).toBe('aGVsbG8gd29ybGQ=')
  expect(textAndTimeResults('b64decode aGVsbG8gd29ybGQ=')[0]?.content).toBe('hello world')
  expect(textAndTimeResults('b64decode !!!not-valid!!!')).toEqual([])
  expect(textAndTimeResults('urlencode a & b')[0]?.content).toBe('a%20%26%20b')
  expect(textAndTimeResults('urldecode a%20%26%20b')[0]?.content).toBe('a & b')
  expect(textAndTimeResults('slug Hello, Café World!')[0]?.content).toBe('hello-cafe-world')
  expect(textAndTimeResults('len Hello world')[0]).toMatchObject({ title: '11 characters · 2 words', content: '11' })
  expect(textAndTimeResults('upper scout')[0]?.content).toBe('SCOUT')
  expect(textAndTimeResults('lower SCOUT')[0]?.content).toBe('scout')
  expect(textAndTimeResults('camel hello_world-test')[0]?.content).toBe('helloWorldTest')
  expect(textAndTimeResults('pascal hello world')[0]?.content).toBe('HelloWorld')
  expect(textAndTimeResults('snake helloWorldTest')[0]?.content).toBe('hello_world_test')
  expect(textAndTimeResults('kebab helloWorldTest')[0]?.content).toBe('hello-world-test')
  expect(textAndTimeResults('title hello scout world')[0]?.content).toBe('Hello Scout World')
})

test('bang searches, WCAG contrast, JWT decode, JSON format/minify, and cron explanations work locally', () => {
  expect(bangSearchResult('!gh stacksjs/launchpad')).toMatchObject({ kind: 'quicklink', content: 'https://github.com/search?q=stacksjs%2Flaunchpad' })
  expect(bangSearchResult('!px bun sqlite')?.content).toBe('https://www.perplexity.ai/search?q=bun%20sqlite')
  expect(bangSearchResult('!unknown test')).toBeNull()

  const contrast = contrastResult('contrast #ffffff #0c0c0e')
  expect(contrast?.title).toContain('AAA')
  expect(Number.parseFloat(contrast!.content)).toBeGreaterThan(18)
  expect(contrastResult('contrast #777 #888')?.title).toContain('Fails WCAG AA')

  const encode = (obj: unknown) => btoa(JSON.stringify(obj)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  const token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: 'user_42', iss: 'scout', exp: 1800000000 })}.sig`
  const decoded = jwtResult(token, () => 1700000000000)
  expect(decoded?.title).toContain('HS256')
  expect(decoded?.title).toContain('sub: user_42')
  expect(decoded?.title).toContain('Valid until')
  expect(JSON.parse(decoded!.content)).toMatchObject({ sub: 'user_42', iss: 'scout' })
  expect(jwtResult('not.a.jwt')).toBeNull()

  const formatted = jsonResults('{"a":1,"b":[2,3]}')
  expect(formatted).toHaveLength(2)
  expect(formatted[0]?.content).toContain('\n  "a": 1')
  expect(formatted[1]?.content).toBe('{"a":1,"b":[2,3]}')
  expect(jsonResults('{bad json}')).toEqual([])

  expect(cronResult('cron */5 * * * *')?.title).toBe('Every 5 minutes')
  expect(cronResult('cron 0 9 * * 1-5')?.title).toBe('At 09:00 · on Mon–Fri')
  expect(cronResult('cron 30 14 1 * *')?.title).toBe('At 14:30 · on day 1')
  expect(instantResults('!g bun')[0]?.content).toBe('https://www.google.com/search?q=bun')
})

test('HTTP status, chmod, CIDR, hex-alpha colors, roman numerals and compound durations work offline', () => {
  expect(httpStatusResult('http 429')).toMatchObject({ title: '429 Too Many Requests', content: '429 Too Many Requests' })
  expect(httpStatusResult('status 204')?.title).toBe('204 No Content')
  expect(httpStatusResult('http 999')).toBeNull()

  expect(chmodResult('chmod 755')).toMatchObject({ title: 'rwxr-xr-x (0755)', content: 'rwxr-xr-x' })
  expect(chmodResult('chmod rwxr-xr-x')).toMatchObject({ title: 'chmod 755 (rwxr-xr-x)', content: '755' })
  expect(chmodResult('chmod 999')).toBeNull()

  const subnet = cidrResult('192.168.1.0/24')
  expect(subnet?.title).toBe('192.168.1.1 – 192.168.1.254 (254 hosts)')
  expect(subnet?.subtitle).toContain('Mask 255.255.255.0')
  expect(cidrResult('cidr 10.0.0.1/32')?.title).toBe('10.0.0.1 – 10.0.0.1 (1 host)')
  expect(cidrResult('999.0.0.1/24')).toBeNull()

  const alphaHex = colorResults('#0c0c0ecc')
  expect(alphaHex[0]?.content).toBe('rgba(12, 12, 14, 0.8)')
  expect(alphaHex[0]?.color).toBe('#0c0c0ecc')

  expect(romanResult('roman 2026')?.content).toBe('MMXXVI')
  expect(romanResult('roman MMXXVI')?.content).toBe('2026')
  expect(romanResult('roman 4000')).toBeNull()

  expect(durationResult('2h 30m in min')?.content).toBe('150')
  expect(durationResult('1h 30m 15s')?.content).toBe('5415')
  expect(instantResults('http 418')[0]?.title).toBe('418 I\'m a Teapot')
})

test('hashes, passwords, ports, Unicode, lorem, relative dates and HTML/reverse codecs work offline', () => {
  expect(sha256Hex('hello')).toBe('2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824')
  expect(hashResult('sha256 hello')?.content).toBe('2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824')
  expect(crc32Hex('hello')).toBe('3610a686')
  expect(hashResult('crc32 hello')?.content).toBe('3610a686')

  const pw = passwordResult('pwgen 24')
  expect(pw?.content).toHaveLength(24)
  expect(passwordResult('password')).toBeNull()
  expect(passwordResult('password 16')?.content).toHaveLength(16)
  const phrase = passwordResult('passphrase 5')
  expect(phrase?.content.split('-')).toHaveLength(5)

  expect(portResult('port 5432')).toMatchObject({ title: '5432 · PostgreSQL', content: '5432' })
  expect(portResult('port 6379')?.title).toContain('Redis')
  expect(portResult('port 65536')).toBeNull()

  const rocket = unicodeResult('char 🚀')
  expect(rocket).toMatchObject({ content: 'U+1F680' })
  expect(rocket?.subtitle).toContain('F0 9F 9A 80')
  expect(unicodeResult('U+1F680')?.content).toBe('🚀')
  expect(unicodeResult('unicode 0041')?.content).toBe('A')

  const lorem = loremResult('lorem 3')
  expect(lorem?.content.split('. ').length).toBe(3)
  expect(lorem?.subtitle).toContain('3 sentences')

  const fixedNow = new Date(2026, 0, 1, 12, 0, 0).getTime()
  expect(relativeDateResult('in 30 days', fixedNow)?.content).toBe('2026-01-31')
  expect(relativeDateResult('2 weeks ago', fixedNow)?.content).toBe('2025-12-18')

  expect(textAndTimeResults('htmlencode <div class="a">')[0]?.content).toBe('&lt;div class=&quot;a&quot;&gt;')
  expect(textAndTimeResults('htmldecode &lt;div&gt; &amp; &#x1F680;')[0]?.content).toBe('<div> & 🚀')
  expect(textAndTimeResults('reverse scout')[0]?.content).toBe('tuocs')
  expect(textAndTimeResults('hex hello')[0]?.content).toBe('68 65 6c 6c 6f')
  expect(textAndTimeResults('unhex 68656c6c6f')[0]?.content).toBe('hello')
  expect(instantResults('time in munich')[0]?.title).toContain('Munich')

  expect(aspectResult('aspect 1920x1080')?.content).toBe('16:9')
  expect(aspectResult('ratio 2560 1600')?.content).toBe('16:10')
  expect(percentChangeResult('pct 50 of 200')?.content).toBe('25%')
  expect(percentChangeResult('change 80 to 100')?.content).toBe('+25%')
  expect(percentChangeResult('change 100 to 75')?.content).toBe('-25%')
  expect(JSON.parse(queryStringResult('qs a=1&b=hello%20world')!.content)).toEqual({ a: '1', b: 'hello world' })
  expect(dateToEpochResult('epoch 2026-12-24')?.content).toBe('1798070400')
  expect(weekResult('week', new Date(2026, 0, 5, 12, 0, 0).getTime())?.content).toBe('W02')
  expect(bangSearchResult('!crates serde')?.content).toBe('https://crates.io/search?q=serde')
  expect(bangSearchResult('!hn zig')?.content).toBe('https://hn.algolia.com/?q=zig')
})

test('timezone conversion, Tailwind spacing, semver, tokens, color mix, IPv4, signals, and ASCII work offline', () => {
  const winter = Date.UTC(2026, 0, 15, 12, 0, 0)
  const tz = timezoneConvertResult('14:00 utc in nyc', winter)
  expect(tz?.title).toContain('9:00 AM')
  expect(tz?.title).toContain('New York')
  const tzNext = timezoneConvertResult('11pm utc to tokyo', winter)
  expect(tzNext?.title).toContain('(next day)')

  expect(tailwindSpacingResult('tw 4')).toMatchObject({ title: '1rem · 16px', content: '1rem' })
  expect(tailwindSpacingResult('tw 24px')).toMatchObject({ title: '6 (1.5rem)', content: '6' })

  expect(semverResults('semver 1.2.2').map(r => r.content)).toEqual(['1.2.3', '1.3.0', '2.0.0'])
  expect(semverResults('semver 1.2.2 minor').map(r => r.content)).toEqual(['1.3.0'])

  expect(tokenResult('token 32')?.content).toMatch(/^[0-9a-f]{32}$/)
  expect(tokenResult('nanoid 16')?.content).toHaveLength(16)

  expect(colorMixResult('mix #ffffff #000000')?.content).toBe('#808080')
  expect(colorMixResult('lighten #000000 50%')?.content).toBe('#808080')
  expect(colorMixResult('darken #ffffff 50%')?.content).toBe('#808080')

  expect(ipInfoResult('ip 192.168.1.42')).toMatchObject({ title: '192.168.1.42 · Private (RFC 1918)', content: '3232235818' })
  expect(ipInfoResult('ip 8.8.8.8')?.title).toContain('Public IPv4')

  expect(signalResult('sig 9')).toMatchObject({ title: 'SIGKILL (9)', content: 'SIGKILL' })
  expect(signalResult('sigterm')).toMatchObject({ title: 'SIGTERM (15)', content: '15' })

  expect(asciiResult('ascii 65')?.content).toBe('A')
  expect(asciiResult('ascii A')?.content).toBe('65')
  expect(instantResults('tw 8')[0]?.content).toBe('2rem')

  expect(cronResult('@daily')).toMatchObject({ content: '0 0 * * *' })
  expect(cronResult('cron @hourly')?.title).toContain('Every hour')
  expect(mimeResult('mime .svg')?.content).toBe('image/svg+xml')
  expect(mimeResult('mime wasm')?.content).toBe('application/wasm')
  expect(clampResult('clamp 16 24')?.content).toContain('clamp(1rem,')
  expect(transferTimeResult('dl 10 GB at 100 Mbps')?.content).toBe('13m 20s')
  expect(diceResult('roll 2d6+3', () => 4)?.content).toBe('11')
  expect(diceResult('coin', () => 0)?.content).toBe('Heads')
  expect(regexResult('regex /\\d+/g order 42 item 99')?.content).toBe('42, 99')
  expect(regexResult('regex /(a+)+/ aaaaa')).toBeNull()

  expect(ulidResult('ulid', 1700000000000)?.content).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/)
  expect(bytesResult('bytes 1048576')).toMatchObject({ title: '1 MiB (1.049 MB)', content: '1 MiB' })
  expect(compoundResult('compound 10000 7% 10y')?.content).toBe('19671.51')
  expect(readtimeResult('readtime 1500')?.content).toBe('7 min')
  expect(cssColorResult('css rebeccapurple')).toMatchObject({ content: '#663399', color: '#663399' })
  expect(textAndTimeResults('const hello world')[0]?.content).toBe('HELLO_WORLD')
  expect(textAndTimeResults('dot hello world')[0]?.content).toBe('hello.world')
  expect(textAndTimeResults('path hello world')[0]?.content).toBe('hello/world')
  expect(textAndTimeResults('jsonstr hello "world"')[0]?.content).toBe('"hello \\"world\\""')
  expect(textAndTimeResults('sort c, a, b')[0]?.content).toBe('a, b, c')
  expect(textAndTimeResults('unique a, b, a, c')[0]?.content).toBe('a, b, c')

  const shades = colorShadesResults('shades #3b82f6')
  expect(shades).toHaveLength(5)
  expect(shades[2]?.content).toBe('#3b82f6')
  expect(tipSplitResult('tip 18% on 85')?.content).toBe('100.30')
  expect(tipSplitResult('split 142.50 by 4')?.content).toBe('35.63')
  expect(tipSplitResult('tip 20% on 120 by 3')?.content).toBe('48.00')
  expect(weekdayResult('day 2026-12-25', new Date(2026, 11, 23).getTime())?.title).toContain('Friday')
  expect(weekdayResult('day 2026-12-25', new Date(2026, 11, 23).getTime())?.title).toContain('in 2 days')
  expect(macAddressResults('mac 001122334455')[0]?.content).toBe('00:11:22:33:44:55')
  expect(macAddressResults('mac 00:11:22:33:44:55')[1]?.content).toBe('0011.2233.4455')
  expect(morseResult('morse sos')?.content).toBe('... --- ...')
  expect(morseResult('unmorse ... --- ...')?.content).toBe('SOS')
  expect(numberFormatResult('ord 42')?.content).toBe('42nd')
  expect(numberFormatResult('sci 1250000')?.content).toBe('1.25e6')
})
