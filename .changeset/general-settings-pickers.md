---
"@emdash-cms/admin": minor
---

Makes the date format and timezone in **Settings → General**, and the title separator in **Settings → SEO**, easier to choose.

- **Date Format** is a list of common formats, each shown with an example date. **Custom format** keeps the text field for any other pattern, and a saved pattern outside the list opens as a custom format. A custom pattern that date-fns can't format now shows a warning that themes formatting dates with date-fns will fail on it; it still saves, for themes that format dates another way.
- **Timezone** opens a list with a search field at the top. Each timezone shows its current UTC offset, and the search matches the city or the offset, for example `sao paulo` or `-03:00`. A valid timezone alias that is not in the list, such as `Etc/GMT`, can still be found by typing its full name.
- **Title Separator** is a list of common separators (`|`, `–`, `—`, `·`, `/`), each shown between an example page title and site name, plus **Theme default** (empty) and **Custom separator** for anything else. A saved separator outside the list opens as a custom separator.
