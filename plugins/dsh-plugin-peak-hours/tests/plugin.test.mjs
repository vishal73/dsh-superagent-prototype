import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import vm from 'node:vm'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

function loadClient() {
  const code = readFileSync(join(root, 'src/client.js'), 'utf8')
  let definition
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(value) { definition = value },
      },
    },
  }
  vm.runInNewContext(code, sandbox, { filename: 'src/client.js' })
  assert.ok(definition, 'client.js must register a module definition')
  const React = {
    createElement(type, props, ...children) { return { type, props: props ?? {}, children } },
    memo(component) { return component },
    useState(initial) { return [typeof initial === 'function' ? initial() : initial, () => {}] },
    useEffect() {},
  }
  const client = definition.factory((id) => {
    if (id === 'react') return React
    throw new Error(`Unexpected client dependency: ${id}`)
  })
  return { definition, client }
}

const { definition, client } = loadClient()
const {
  HOLIDAY_RANGES,
  HOLIDAY_SET,
  HOLIDAY_COVERAGE_YEARS,
  isPeakAt,
  nextTransition,
} = client.__test

function utc(year, monthIndex, day, hour = 0, minute = 0, second = 0, millisecond = 0) {
  return new Date(Date.UTC(year, monthIndex, day, hour, minute, second, millisecond))
}

test('the two UTC peak windows use [start, end) boundaries', () => {
  const monday = utc(2026, 2, 2, 0, 0)
  assert.equal(monday.getUTCDay(), 1, 'fixture should be a Monday')
  assert.equal(isPeakAt(utc(2026, 2, 2, 0, 59, 59, 999)), false)
  assert.equal(isPeakAt(utc(2026, 2, 2, 1, 0)), true)
  assert.equal(isPeakAt(utc(2026, 2, 2, 3, 59, 59, 999)), true)
  assert.equal(isPeakAt(utc(2026, 2, 2, 4, 0)), false)
  assert.equal(isPeakAt(utc(2026, 2, 2, 5, 59, 59, 999)), false)
  assert.equal(isPeakAt(utc(2026, 2, 2, 6, 0)), true)
  assert.equal(isPeakAt(utc(2026, 2, 2, 9, 59, 59, 999)), true)
  assert.equal(isPeakAt(utc(2026, 2, 2, 10, 0)), false)
})

test('Saturday and Sunday are off-peak even inside a clock window', () => {
  const saturday = utc(2026, 2, 7, 2, 30)
  const sunday = utc(2026, 2, 8, 7, 30)
  assert.equal(saturday.getUTCDay(), 6)
  assert.equal(sunday.getUTCDay(), 0)
  assert.equal(isPeakAt(saturday), false)
  assert.equal(isPeakAt(sunday), false)
})

test('official 2026 Chinese public holidays are off-peak for the whole UTC day', () => {
  const holidayWeekdaySamples = [
    utc(2026, 0, 1, 2),   // New Year
    utc(2026, 0, 2, 2),
    utc(2026, 1, 16, 2),  // Spring Festival
    utc(2026, 1, 23, 2),
    utc(2026, 3, 6, 2),   // Qingming
    utc(2026, 4, 1, 2),   // Labor Day
    utc(2026, 4, 5, 2),
    utc(2026, 5, 19, 2),  // Dragon Boat
    utc(2026, 8, 25, 2),  // Mid-Autumn
    utc(2026, 9, 1, 2),   // National Day
    utc(2026, 9, 7, 2),
  ]
  for (const date of holidayWeekdaySamples) {
    assert.notEqual(date.getUTCDay(), 0, `${date.toISOString()} should be a weekday`)
    assert.notEqual(date.getUTCDay(), 6, `${date.toISOString()} should be a weekday`)
    assert.equal(isPeakAt(date), false, `${date.toISOString()} should be off-peak`)
    assert.equal(isPeakAt(utc(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 7)), false)
  }
  // Normal weekdays immediately around holiday periods resume the clock rule.
  assert.equal(isPeakAt(utc(2026, 0, 5, 2)), true)   // after New Year
  assert.equal(isPeakAt(utc(2026, 1, 24, 2)), true)  // after Spring Festival
  assert.equal(isPeakAt(utc(2026, 3, 7, 2)), true)   // after Qingming
  assert.equal(isPeakAt(utc(2026, 4, 6, 2)), true)   // after Labor Day
  assert.equal(isPeakAt(utc(2026, 5, 22, 2)), true)  // after Dragon Boat
  assert.equal(isPeakAt(utc(2026, 8, 28, 2)), true)  // after Mid-Autumn
  assert.equal(isPeakAt(utc(2026, 9, 8, 2)), true)   // after National Day
})

test('2025 and 2027 holiday data both exclude holidays and resume afterward', () => {
  assert.equal(isPeakAt(utc(2025, 0, 1, 2)), false)   // New Year, Wednesday
  assert.equal(isPeakAt(utc(2025, 1, 4, 2)), false)   // final Spring Festival day, Tuesday
  assert.equal(isPeakAt(utc(2025, 1, 5, 2)), true)    // Wednesday resumes
  assert.equal(isPeakAt(utc(2025, 9, 8, 2)), false)   // final National Day/Mid-Autumn day
  assert.equal(isPeakAt(utc(2025, 9, 9, 2)), true)

  assert.equal(isPeakAt(utc(2027, 1, 5, 2)), false)   // Spring Festival starts Friday
  assert.equal(isPeakAt(utc(2027, 1, 13, 2)), false)  // final Saturday is off-peak anyway
  assert.equal(isPeakAt(utc(2027, 1, 15, 2)), true)   // Monday resumes
  assert.equal(isPeakAt(utc(2027, 5, 9, 2)), false)   // Dragon Boat, Wednesday
  assert.equal(isPeakAt(utc(2027, 5, 10, 2)), true)
  assert.equal(isPeakAt(utc(2027, 8, 15, 2)), false)  // Mid-Autumn, Wednesday
  assert.equal(isPeakAt(utc(2027, 8, 16, 2)), true)
  assert.equal(isPeakAt(utc(2027, 9, 7, 2)), false)   // final National Day day, Thursday
  assert.equal(isPeakAt(utc(2027, 9, 8, 2)), true)    // Friday resumes
  assert.equal(isPeakAt(utc(2027, 9, 9, 2)), false)   // Saturday make-up workday stays off-peak
})

test('the embedded holiday table has the expected official day counts', () => {
  assert.deepEqual([...HOLIDAY_COVERAGE_YEARS].sort(), [2025, 2026, 2027])
  assert.equal(HOLIDAY_RANGES.length, 20)
  const counts = {}
  for (const day of HOLIDAY_SET) {
    const year = day.slice(0, 4)
    counts[year] = (counts[year] ?? 0) + 1
  }
  assert.deepEqual(counts, { 2025: 28, 2026: 33, 2027: 29 })
})

test('years without embedded holiday data stay conservatively off-peak', () => {
  assert.equal(isPeakAt(utc(2024, 0, 1, 2)), false)
  assert.equal(isPeakAt(utc(2028, 0, 3, 2)), false)
  assert.equal(nextTransition(utc(2028, 0, 3, 0, 30)), null)
})

test('nextTransition lands on the next real state change', () => {
  const cases = [
    [utc(2026, 2, 2, 0, 30), utc(2026, 2, 2, 1, 0)],
    [utc(2026, 2, 2, 2, 0), utc(2026, 2, 2, 4, 0)],
    [utc(2026, 2, 2, 4, 30), utc(2026, 2, 2, 6, 0)],
    [utc(2026, 2, 2, 8, 0), utc(2026, 2, 2, 10, 0)],
    [utc(2026, 2, 2, 11, 0), utc(2026, 2, 3, 1, 0)],
    [utc(2026, 2, 6, 10, 0), utc(2026, 2, 9, 1, 0)],       // Friday close -> Monday open
    [utc(2026, 1, 16, 2, 0), utc(2026, 1, 24, 1, 0)],       // through Spring Festival
    [utc(2027, 0, 1, 0, 30), utc(2027, 0, 4, 1, 0)],         // through New Year weekend
  ]
  for (const [now, expected] of cases) {
    const actual = nextTransition(now)
    assert.equal(actual, expected.getTime(), `${now.toISOString()} -> ${new Date(actual).toISOString()}`)
    assert.ok(actual > now.getTime())
    assert.notEqual(isPeakAt(new Date(actual - 1)), isPeakAt(new Date(actual)))
  }
})

test('every sampled 2025-2027 transition is a genuine state change', () => {
  const step = 6 * 60 * 60 * 1000 + 17 * 60 * 1000
  for (let time = Date.UTC(2025, 0, 1); time < Date.UTC(2027, 11, 31); time += step) {
    const now = new Date(time)
    const next = nextTransition(now)
    assert.ok(next !== null && next > now.getTime(), `missing transition after ${now.toISOString()}`)
    assert.notEqual(isPeakAt(new Date(next - 1)), isPeakAt(new Date(next)), `spurious transition at ${new Date(next).toISOString()}`)
  }
})

test('client module registers the indicator in the new-chat hero options slot', () => {
  assert.equal(definition.id, pkg.name)
  assert.deepEqual([...client.inject], ['slots', 'locale'])

  const effects = []
  const calls = { locale: null, slot: null, registration: null, disposers: 0 }
  const ctx = {
    effect(callback, label) {
      effects.push(label)
      const dispose = callback()
      assert.equal(typeof dispose, 'function', `${label} should return a disposer`)
      calls.disposers += 1
      return dispose
    },
    locale: {
      register(ns, dictionaries) {
        calls.locale = { ns, dictionaries }
        return () => {}
      },
    },
    slots: {
      inject(name, callback) {
        calls.slot = name
        const dispose = callback()
        assert.equal(typeof dispose, 'function')
        return dispose
      },
      register(options, component) {
        calls.registration = { options, component }
        return () => {}
      },
    },
  }

  client.apply(ctx)
  assert.equal(calls.slot, 'conversation.hero.options')
  assert.equal(calls.registration.options.name, 'conversation.hero.options')
  assert.equal(calls.registration.options.id, 'peak-hours-indicator')
  assert.equal(calls.registration.options.locale, calls.locale.ns)
  assert.equal(typeof calls.registration.component, 'function')
  assert.deepEqual(Object.keys(calls.locale.dictionaries).sort(), ['en', 'zh'])
  assert.equal(calls.locale.dictionaries.en['indicator.label'], 'Peak hours')
  assert.equal(calls.locale.dictionaries.zh['indicator.label'], '高峰时段')
  assert.match(calls.locale.dictionaries.en['indicator.tooltip'], /Peak hours/)
  assert.match(calls.locale.dictionaries.zh['indicator.tooltip'], /高峰时段/)
  assert.deepEqual(effects, ['peak-hours: dictionaries', 'peak-hours: styles'])
})

test('indicator glyph matches the requested Heroicons chevron double up', () => {
  const icon = client.__test.ChevronDoubleUpIcon({ className: 'test-icon' })
  assert.equal(icon.type, 'svg')
  assert.equal(icon.props.viewBox, '0 0 24 24')
  assert.equal(icon.props.fill, 'none')
  assert.equal(icon.props.stroke, 'currentColor')
  assert.equal(icon.props.className, 'test-icon')
  const group = icon.children[0]
  assert.equal(group.props.strokeWidth, 1.5)
  assert.equal(group.props.strokeLinecap, 'round')
  assert.equal(group.props.strokeLinejoin, 'round')
  assert.deepEqual(
    group.children.map(path => path.props.d),
    ['m4.5 18.75l7.5-7.5l7.5 7.5', 'm4.5 12.75l7.5-7.5l7.5 7.5'],
  )
})

test('manifest, patch, metadata, and icon satisfy the local bundle contract', async () => {
  assert.equal(pkg.name, 'dsh-plugin-peak-hours')
  assert.equal(pkg.engines.dsh, '>=0.2.3-alpha.4 <1.0.0')
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(pkg.dsh.client.platform, 'web')
  assert.equal(pkg.dsh.client.immediately, true)
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-conversation'))
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-locale'))

  const listedInFiles = (file) => pkg.files.includes(file)
    || (file.startsWith('locale/') && pkg.files.includes('locale/*.json'))
  for (const file of ['src/index.js', 'src/client.js', 'cordis.patch.yml', 'locale/en.json', 'locale/zh.json', 'icon.svg', 'README.md', 'THIRD_PARTY_NOTICES.md']) {
    assert.ok(existsSync(join(root, file)), `missing ${file}`)
    assert.ok(listedInFiles(file), `${file} should be listed in package.files`)
  }
  assert.equal(pkg.exports['.'], './src/index.js')
  assert.equal(pkg.exports['./client'], './src/client.js')
  assert.equal(pkg.exports['./icon'], './icon.svg')
  assert.equal(pkg.exports['./locale/*.json'], './locale/*.json')
  assert.equal(existsSync(join(root, 'docs')), false, 'no detail preview is declared, so docs/ should not linger')

  const patch = readFileSync(join(root, 'cordis.patch.yml'), 'utf8')
  assert.match(patch, /id: dsh-plugin-peak-hours/)
  assert.match(patch, /name: dsh-plugin-peak-hours/)

  for (const lang of ['en', 'zh']) {
    const locale = JSON.parse(readFileSync(join(root, `locale/${lang}.json`), 'utf8'))
    assert.equal(typeof locale.meta.title, 'string')
    assert.ok(locale.meta.title.length > 0)
    assert.equal(typeof locale.meta.description, 'string')
    assert.ok(locale.meta.description.length > 20)
    assert.equal('detail' in locale.meta, false)
  }

  const icon = readFileSync(join(root, 'icon.svg'), 'utf8')
  assert.ok(Buffer.byteLength(icon, 'utf8') <= 256 * 1024)
  assert.match(icon, /<svg[^>]*width="36"[^>]*height="36"[^>]*viewBox="0 0 36 36"/)
  assert.match(icon, /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
  assert.match(icon, /linearGradient id="peak-hours-chevron-gradient"/)
  assert.equal(icon.includes('<script'), false)
  assert.equal(icon.includes('<style'), false)
  assert.equal(icon.includes('<image'), false)
  assert.equal(icon.includes('<foreignObject'), false)
  assert.equal(/\son\w+=/.test(icon), false)

  const host = await import(pathToFileURL(join(root, 'src/index.js')).href)
  assert.equal(typeof host.apply, 'function')
})
