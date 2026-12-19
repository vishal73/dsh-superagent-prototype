window.__ModuleLoader__.load({
  id: 'dsh-plugin-peak-hours',
  factory(require) {
    'use strict'

    const React = require('react')
    const h = React.createElement

    const NS = 'peakHours'
    const SLOT = 'conversation.hero.options'
    const SLOT_ID = 'peak-hours-indicator'
    const STYLE_ID = 'dsh-plugin-peak-hours/styles'
    const DAY_MS = 24 * 60 * 60 * 1000
    const HOUR_MS = 60 * 60 * 1000
    const MAX_RECHECK_MS = 60 * 1000

    // [start, end) in minutes after 00:00 UTC.
    const PEAK_WINDOWS_MINUTES = [
      [60, 240],
      [360, 600],
    ]
    // These are the only UTC hours at which peak state can change:
    // weekday/holiday rollover at midnight and the four rate boundaries.
    const TRANSITION_HOURS = [0, 1, 4, 6, 10]
    const TRANSITION_SCAN_DAYS = 16

    /*
     * Official mainland China public-holiday dates published by the State
     * Council General Office. Each pair is an inclusive YYYY-MM-DD range.
     * Sources and the annual update procedure are in README.md.
     *
     * Weekend "make-up workdays" (调休上班) are intentionally not listed:
     * the requested rule is Monday-Friday, so Saturday and Sunday are always
     * off-peak.
     */
    const HOLIDAY_RANGES = [
      // 2025: 国办发明电〔2024〕12号
      ['2025-01-01', '2025-01-01'],
      ['2025-01-28', '2025-02-04'],
      ['2025-04-04', '2025-04-06'],
      ['2025-05-01', '2025-05-05'],
      ['2025-05-31', '2025-06-02'],
      ['2025-10-01', '2025-10-08'],

      // 2026: 国办发明电〔2025〕7号
      ['2026-01-01', '2026-01-03'],
      ['2026-02-15', '2026-02-23'],
      ['2026-04-04', '2026-04-06'],
      ['2026-05-01', '2026-05-05'],
      ['2026-06-19', '2026-06-21'],
      ['2026-09-25', '2026-09-27'],
      ['2026-10-01', '2026-10-07'],

      // 2027: 国办发明电〔2026〕10号
      ['2027-01-01', '2027-01-03'],
      ['2027-02-05', '2027-02-13'],
      ['2027-04-03', '2027-04-05'],
      ['2027-05-01', '2027-05-05'],
      ['2027-06-09', '2027-06-09'],
      ['2027-09-15', '2027-09-15'],
      ['2027-10-01', '2027-10-07'],
    ]

    const HOLIDAY_COVERAGE_YEARS = new Set(HOLIDAY_RANGES.map(([start]) => Number(start.slice(0, 4))))
    const HOLIDAY_SET = expandHolidayRanges(HOLIDAY_RANGES)

    function expandHolidayRanges(ranges) {
      const days = new Set()
      for (const [start, end] of ranges) {
        const startTime = Date.parse(`${start}T00:00:00.000Z`)
        const endTime = Date.parse(`${end}T00:00:00.000Z`)
        if (!Number.isFinite(startTime) || !Number.isFinite(endTime) || startTime > endTime) {
          throw new Error(`Invalid holiday range: ${start}..${end}`)
        }
        for (let time = startTime; time <= endTime; time += DAY_MS) {
          days.add(new Date(time).toISOString().slice(0, 10))
        }
      }
      return days
    }

    function utcDayKey(date) {
      return date.toISOString().slice(0, 10)
    }

    /**
     * Whether the UTC instant falls inside a peak-rate window.
     *
     * Years without holiday coverage are kept off-peak so the indicator never
     * claims a peak hour during an unlisted Chinese public holiday. Weekends
     * and listed public holidays are off-peak for the whole UTC day.
     */
    function isPeakAt(date) {
      const time = date.getTime()
      if (!Number.isFinite(time)) return false
      const weekday = date.getUTCDay()
      if (weekday === 0 || weekday === 6) return false
      if (!HOLIDAY_COVERAGE_YEARS.has(date.getUTCFullYear())) return false
      if (HOLIDAY_SET.has(utcDayKey(date))) return false
      const minuteOfDay = date.getUTCHours() * 60 + date.getUTCMinutes()
      return PEAK_WINDOWS_MINUTES.some(([start, end]) => minuteOfDay >= start && minuteOfDay < end)
    }

    /**
     * Epoch milliseconds of the next instant at which isPeakAt() changes.
     * Returns null when no change can occur in the scanned range (an
     * uncovered year stays off-peak indefinitely).
     */
    function nextTransition(date) {
      const now = date.getTime()
      if (!Number.isFinite(now)) return null
      const dayStart = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
      for (let offset = 0; offset < TRANSITION_SCAN_DAYS; offset += 1) {
        const midnight = dayStart + offset * DAY_MS
        for (const hour of TRANSITION_HOURS) {
          const candidate = midnight + hour * HOUR_MS
          if (candidate <= now) continue
          if (isPeakAt(new Date(candidate - 1)) !== isPeakAt(new Date(candidate))) {
            return candidate
          }
        }
      }
      return null
    }

    const en = {
      'indicator.label': 'Peak hours',
      'indicator.tooltip': 'Peak hours now — off-peak rates are half of peak rates.',
    }

    const zh = {
      'indicator.label': '高峰时段',
      'indicator.tooltip': '当前为高峰时段 — 非高峰费率为高峰费率的一半。',
    }

    const STYLE = `
.dsh-peak-hours-indicator {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 4px;
  box-sizing: border-box;
  min-height: 28px;
  padding: 0 8px;
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  line-height: 20px;
  font-weight: 500;
  white-space: nowrap;
  cursor: default;
}
.dsh-peak-hours-indicator__icon {
  display: block;
  flex: none;
  width: 18px;
  height: 18px;
}
.dsh-peak-hours-indicator__label {
  min-width: 0;
}
`

    function installStyles() {
      if (typeof document === 'undefined') return () => {}
      const style = document.createElement('style')
      style.dataset.dshPlugin = 'dsh-plugin-peak-hours'
      style.dataset.pluginCss = STYLE_ID
      style.textContent = STYLE
      document.head.appendChild(style)
      return () => { style.remove() }
    }

    /**
     * The Heroicons "chevron double up" outline glyph (24px grid, 1.5 stroke)
     * as shown at https://www.shadcn.io/icon/heroicons-chevron-double-up.
     */
    function ChevronDoubleUpIcon(props) {
      return h('svg', {
        xmlns: 'http://www.w3.org/2000/svg',
        width: 18,
        height: 18,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        'aria-hidden': 'true',
        focusable: 'false',
        ...props,
      },
      h('g', {
        fill: 'none',
        stroke: 'currentColor',
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        strokeWidth: 1.5,
      },
      h('path', { d: 'm4.5 18.75l7.5-7.5l7.5 7.5' }),
      h('path', { d: 'm4.5 12.75l7.5-7.5l7.5 7.5' })))
    }

    /**
     * Re-evaluates at the next actual state boundary, and on focus/visibility
     * so sleep, clock changes, and a hidden tab cannot leave stale state.
     */
    function usePeakHoursNow() {
      const [peak, setPeak] = React.useState(() => isPeakAt(new Date()))

      React.useEffect(() => {
        let disposed = false
        let timer

        const schedule = () => {
          if (disposed) return
          if (timer !== undefined) window.clearTimeout(timer)
          const now = new Date()
          setPeak(isPeakAt(now))
          const next = nextTransition(now)
          // Check at the next real boundary. Re-checking at least once a
          // minute also recovers promptly after a manual clock change.
          const delay = next === null
            ? 6 * HOUR_MS
            : Math.min(MAX_RECHECK_MS, Math.max(0, next - now.getTime()))
          timer = window.setTimeout(schedule, delay)
        }

        const onVisibilityChange = () => {
          if (!document.hidden) schedule()
        }

        schedule()
        window.addEventListener('focus', schedule)
        document.addEventListener('visibilitychange', onVisibilityChange)

        return () => {
          disposed = true
          if (timer !== undefined) window.clearTimeout(timer)
          window.removeEventListener('focus', schedule)
          document.removeEventListener('visibilitychange', onVisibilityChange)
        }
      }, [])

      return peak
    }

    const PeakHoursIndicator = React.memo(function PeakHoursIndicator({ t }) {
      const peak = usePeakHoursNow()
      if (!peak) return null
      const tooltip = t('indicator.tooltip')
      return h('span', {
        className: 'dsh-peak-hours-indicator',
        role: 'img',
        'aria-label': tooltip,
        title: tooltip,
        'data-peak-hours-indicator': 'true',
      },
      h(ChevronDoubleUpIcon, { className: 'dsh-peak-hours-indicator__icon' }),
      h('span', { className: 'dsh-peak-hours-indicator__label' }, t('indicator.label')))
    })

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'peak-hours: dictionaries')
      ctx.effect(() => installStyles(), 'peak-hours: styles')
      ctx.slots.inject(SLOT, () => ctx.slots.register({
        name: SLOT,
        id: SLOT_ID,
        order: 10,
        locale: NS,
      }, PeakHoursIndicator))
    }

    return {
      inject: ['slots', 'locale'],
      apply,
      __test: {
        NS,
        SLOT,
        SLOT_ID,
        HOLIDAY_RANGES,
        HOLIDAY_SET,
        HOLIDAY_COVERAGE_YEARS,
        isPeakAt,
        nextTransition,
        ChevronDoubleUpIcon,
        en,
        zh,
      },
    }
  },
})
