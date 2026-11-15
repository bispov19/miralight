# Miralight

A universal search box for GNOME Shell. Press **Ctrl+Space**, type, press **Enter**.

Miralight finds applications, files and folders (by name and by content), settings
panels, open windows, contacts, calendar events, emoji and more. It shows the best
match first, groups results by category, previews the selected item on the right,
and answers math, unit and currency conversions right in the box.

## What it searches

| Category | Examples | Source |
| --- | --- | --- |
| Applications | `firefox`, `ff`, `vsc`, `firfox` | installed apps, incl. Flatpak; learns what you open most |
| Files, folders, documents | `recibo`, `kind:pdf prf`, `em:~/Documentos contas` | LocalSearch index (names and contents) |
| Calculator | `2+2*3`, `15% de 200`, `sqrt(16)` | built in |
| Conversion | `10 km em milhas`, `100 usd em brl` | built in; ECB currency rates |
| Settings | `bluetooth`, `som`, `wi-fi` | GNOME Settings search provider |
| Open windows | `editor`, part of a window title | running windows |
| System actions | `bloquear`, `suspender`, `reiniciar`, `desligar`, `sair` | GNOME Shell (restart/power off/log out ask for confirmation) |
| Contacts, events | a name, an event title | GNOME Contacts / Calendar (Evolution Data Server) |
| Emoji | `:coração`, `:pizza`, or 3+ letters | Unicode CLDR names in your language |
| Definitions | `define serendipity` | WordNet, English (`sudo dnf install wordnet`) |
| Clipboard history | `clip`, `clip senha` | off by default, memory only |
| Web | `g gnome shell`, `yt lofi`, `gnome.org` | opens your browser only when chosen |

Providers that are not available (an app not installed, the indexer stopped) are
skipped quietly.

## Requirements

- GNOME Shell 51
- LocalSearch (formerly Tracker Miners) for file search — installed by default on
  Fedora Workstation. Without it, file results are simply not shown.

## Install from source

```sh
git clone <this repository> ~/Projetos/miralight
cd ~/Projetos/miralight
./build.sh install      # builds and installs the zip with gnome-extensions
```

On Wayland, log out and back in once, then:

```sh
gnome-extensions enable miralight@viniciusbispo19
```

To try it without touching your session, run `./build.sh nested` and enable the
extension inside the window that opens.

## Keyboard

| Key | Action |
| --- | --- |
| Ctrl+Space | Open / close (configurable) |
| ↑ ↓, Page Up/Down | Move the selection |
| Enter | Open the selected item |
| Ctrl+Enter | Show the file in its folder (apps: open a new window) |
| Ctrl+C | Copy the file path (or the item; calculator/conversion: the number) |
| Ctrl+Shift+C | Copy the file itself, to paste it in Files |
| Ctrl+Y | Quick Look the file in GNOME Sushi (or click the preview picture) |
| Ctrl+1 … Ctrl+9 | Open result 1 to 9 directly (hold Ctrl to see the numbers) |
| Tab / Shift+Tab | Jump to the next / previous category |
| Esc | Close |

## Calculator and conversions

Type math and the answer appears at the top; **Enter copies it**.

- `2+2*3`, `(1+2)^3`, `15% de 200`, `200 + 10%`, `sqrt(16)`, `√2`, `5!`, `10 mod 3`, `sen(pi/2)`, `2x3`
- Decimal comma or point both work: `2,5*2`, `1.000,50 + 1`. Separate function arguments with `;` or `, `.
- Units: `10 km em milhas`, `5 ft em cm`, `32 f em c`, `100 km/h em mph`, `1 gib em mb`, `2 xícaras em ml`.
  Without a target (`10 km`) the most useful conversion is shown.
- Currencies: `100 usd em brl`, `R$ 50 em euros`, `100 dólares`. Rates are the European Central
  Bank reference rates (via frankfurter.dev), cached for 12 hours and refreshed in the background
  only when you type a currency conversion.

## Search filters

`kind:folder`, `kind:image`, `kind:pdf`, `kind:document`, `kind:music`, `kind:video`,
`in:~/Documents`. Portuguese also works: `kind:pasta`, `kind:imagem`, `em:~/Documentos`.
Use quotes for paths with spaces: `em:"~/Meus Arquivos"`.

## Privacy

- What you type is never sent anywhere. File search talks to the local indexer over D-Bus.
- Miralight remembers which results you open, to rank them higher next time. This stays in
  `~/.local/share/miralight/usage.json` and can be erased from the preferences.
- Network access only happens when you open a web search result, or to download currency
  exchange rates (can be turned off). The rates request is always the same full table, it never
  contains what you typed. Rates are cached in `~/.cache/miralight/rates.json`.
- Clipboard history is off by default. When on, it is kept in memory only, and text that
  password managers mark as secret is ignored.

## Limitations

- Dragging a result into another app is not possible: GNOME Shell cannot start a drag
  into Wayland apps. Use **Ctrl+Shift+C** and paste the file instead.
- Definitions are English only (WordNet); no offline Portuguese dictionary is packaged
  for Fedora.

## Shortcut conflicts

Ctrl+Space is used by some input methods (IBus, Fcitx) to switch languages. If the box
does not open, pick another shortcut in the preferences (Alt+Space or Ctrl+Alt+Space).

## Development

```
extension.js         enable/disable, keyboard shortcut
prefs.js             preferences window (Libadwaita)
ui/panel.js          the search box (built once, shown/hidden)
ui/resultList.js     pooled result rows and section headers
ui/roundedBlur.js    background blur clipped to rounded corners
search/engine.js     runs providers, cancels stale queries, ranks and groups results
search/query.js      filter parsing (kind:, in:)
ui/preview.js        preview pane (thumbnails, text, file info, Sushi)
providers/*.js       one file per kind of result, all following providers/provider.js
lib/                 fuzzy matching, usage learning, text and file helpers
```

To add a new kind of result, subclass `Provider` (see `providers/provider.js`) and add it
to the list in `extension.js`.

Logs: `journalctl -f -o cat /usr/bin/gnome-shell | grep -i miralight`

## License

GPL-2.0-or-later. See `LICENSE`.
