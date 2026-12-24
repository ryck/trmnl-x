# Changelog

What changed in how trmnl-x works, newest first and grouped by day. Docs, screenshots and other internal changes are left out.

## 2026-12-24

### Added

- `blocks` in `config.json` turns any block off with `{"<name>": {"enabled": false}}`. Disabled blocks aren't fetched, columns left empty disappear, and an unknown name prints a warning with the valid ones.
- The live preview has the trmnl-x favicon, with a red accent.
- The Outside page's weather row has the weather icon over its description, the temperature beside it at the icon's height, and tonight's moon phase over its name at the right. Turn the moon off with the `moon` block.

### Fixed

- People's names and bin names with `&` or `<` show as written instead of breaking the page.
- A bins section without `holidayExceptions` or `cutoffHour` no longer stops the render.
- Mounting a `config.json` that doesn't exist on the host (Docker then mounts an empty directory) explains what happened instead of printing a stack trace.

## 2026-12-20

### Added

- `holidays` in `config.json` picks up to two bank holiday calendars for any country and region, from Nager.Date. It defaults to England (`GB-ENG`).
- The Family page lists this month's bank holidays, with their day and name, under the calendar: up to 6, upcoming ones first, with past ones struck through. A holiday in both calendars gets one combined marker.

### Changed

- `spainRegion` is replaced by `holidays`, and UK holidays come from Nager.Date instead of gov.uk. To keep UK and Spanish holidays, list both calendars, as [`config.example.json`](https://github.com/ryck/trmnl-x/blob/main/config.example.json) does.
- Missing data shows as a boxed message with an icon and what to check, in black rather than small grey text, and an empty bus or train list says so plainly. Without weather, the Outside page shows one large message instead of a near-empty page.
- Realtime Trains errors say what to fix, e.g. "Check trains.token in config.json" for a rejected token.

### Fixed

- A config without a `trains` section renders without the trains list instead of failing.

## 2026-12-19

### Changed

- `config.json` is read from the project folder instead of `~/.config/trmnl/config.json`. Move yours with `mv ~/.config/trmnl/config.json .`, or set `TRMNL_CONFIG` to keep it where it is.
- In Docker, mount `config.json` at `/app/config.json` instead of `/home/node/.config/trmnl/config.json`. The [`compose.yaml`](https://github.com/ryck/trmnl-x/blob/main/server/compose.yaml) is updated.

### Fixed

- A missing or invalid `config.json` prints what to do instead of a stack trace.

## 2026-12-18

### Fixed

- Trains fall back to the last good copy when Realtime Trains fails, and every API call times out after 10 seconds. ([1442d4a](https://github.com/ryck/trmnl-x/commit/1442d4a))
- Bus stop and train station names are HTML-escaped. ([4debc04](https://github.com/ryck/trmnl-x/commit/4debc04))

## 2026-12-17

### Added

- The dashboard renderer and BYOS server for the TRMNL X: Home, Family and Outside pages, cut to 16 greys and served to the device. ([1402537](https://github.com/ryck/trmnl-x/commit/1402537))
- The live preview shows page icons, the render status and a fake device chip. ([e7c9559](https://github.com/ryck/trmnl-x/commit/e7c9559))
- Compliments are weighted by date, birthdays, time of day, weather and holidays, and can be added to or replaced from `config.json`. ([3356065](https://github.com/ryck/trmnl-x/commit/3356065))
