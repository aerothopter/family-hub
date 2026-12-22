# Family Hub

A portrait, touch-first family dashboard for Home Assistant, built for a 1080 x 1920 wall display.

One JavaScript module containing:

- `custom:family-hub` dashboard strategy: builds an Overview plus one view per `person.*` entity.
- `family-calendar-card`: many calendars, Day / 3 days / Week / Month, events expand in place.
- `family-hub-view` (top bar with clock and weather, photo bar) and `family-hub-tabs`.

Colors use Material Design 3 variables (pair with Material You Theme).

## Install

HACS > ⋮ > Custom repositories > this repo, type **Dashboard**. Download, then refresh the browser.

## Dashboard config

```yaml
strategy:
  type: custom:family-hub
  kids:
    - person.sam
    - person.hayley
  family_calendar: calendar.sheriandzach   # shared fallback calendar
  exclude:
    - person.kiosk                          # hide the kiosk login's person
```

Per person `<slug>` (from `person.<slug>`): `calendar.<slug>`, `todo.<slug>` (adults). Shared lists: `todo.family_todo`, `todo.groceries`.
