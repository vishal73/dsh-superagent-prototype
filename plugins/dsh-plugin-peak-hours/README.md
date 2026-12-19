# Peak-hours indicator

A DSH client plugin that shows the Heroicons “chevron double up” icon and a
visible **Peak hours** label beside the workspace and mode controls in the
new-chat row, but only during the peak-rate hours below.

## When the icon appears

- **Monday–Friday**, at **01:00–04:00 UTC** and **06:00–10:00 UTC**.
- Each window is half-open: the icon appears at 01:00:00 and 06:00:00 UTC and
  disappears at 04:00:00 and 10:00:00 UTC.
- The whole UTC day is off-peak on Saturdays and Sundays, including official
  weekend “make-up” workdays, because the rule is explicitly Monday–Friday.
- The whole UTC day is off-peak on mainland Chinese public holidays.
- All other times are off-peak, so the icon is not rendered.

“Peak hours now — off-peak rates are half of peak rates” is shown as an
accessible name and hover reminder. The
plugin only indicates peak time; it does not calculate prices, change billing,
or make network requests. It uses the browser clock.

## Target and behavior

The indicator registers in the `conversation.hero.options` slot, which the host
renders in the new-chat workspace/mode row for a blank Session. It contains a
non-interactive 18 px SVG and a visible **Peak hours** label, using the host
`--dsw-alias-label-primary` token and the same 13 px/28 px geometry as the
workspace and mode chips. Its accessible name and `title` carry the fuller
reminder, so the explanation is not limited to mouse hover.

DSH only renders `conversation.hero.options` while a Session exists. On a
first-run or cold hero with no active blank Session, the host does not render
this row and the indicator is absent; it appears once the normal New Chat flow
has a blank Session.

The component re-checks at the next state boundary and at least once a minute
while a future transition exists (during the uncovered-year fallback it
re-checks every six hours). It also re-checks when the tab becomes visible or
focused, so a manual clock change is corrected promptly without a dedicated
polling loop.

In Chinese, the visible label reads “高峰时段” and the tooltip reads
“当前为高峰时段 — 非高峰费率为高峰费率的一半。”

## Chinese public-holiday coverage and annual update

Holiday exclusions are embedded for **2025, 2026, and 2027**, using the
official mainland China State Council General Office notices:

- 2025: [国办发明电〔2024〕12号](https://www.gov.cn/zhengce/content/202411/content_6986382.htm)
- 2026: [国办发明电〔2025〕7号](https://www.gov.cn/zhengce/zhengceku/202511/content_7047091.htm)
- 2027: [国办发明电〔2026〕10号](https://www.gov.cn/zhengce/content/202611/content_7085101.htm)

Only the notice's official days off are stored. Weekend make-up workdays are
not special-cased because weekends are always off-peak under this rule.

**Outside 2025–2027 the indicator stays hidden even at otherwise peak times.** That
conservative fallback prevents showing a peak marker on a future Chinese
public holiday that has not been embedded yet. To add a year:

1. Add each official full-day holiday range to `HOLIDAY_RANGES` in
   `src/client.js` (inclusive `YYYY-MM-DD` pairs, grouped by year).
2. Add boundary and holiday assertions to `tests/plugin.test.mjs`.
3. Run `npm test` in this directory.
4. Reload the linked bundle in the running profile (for example by recomposing
   its `Plugins` row), or restart DSH.

## Files

- `src/client.js` — client module, schedule, icon, and component.
- `src/index.js` — empty Host half required by the bundle patch.
- `cordis.patch.yml` — inserts the `dsh-plugin-peak-hours` row.
- `locale/en.json`, `locale/zh.json` — Plugin Manager display metadata.
- `icon.svg` — plugin-manager icon adapted from the same Heroicons geometry.
- `tests/plugin.test.mjs` — unit and manifest checks; no dependencies.

## Testing

```sh
node --test tests/plugin.test.mjs
```

The tests use Node's built-in test runner and cover UTC window boundaries,
weekends, holidays in all three covered years, uncovered-year fallback, next
transition scheduling, client slot wiring, and bundle metadata.

## Artwork attribution

The in-app chevron and the plugin-manager icon use Heroicons' MIT-licensed
chevron-double-up outline geometry. See `THIRD_PARTY_NOTICES.md`.
