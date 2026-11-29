<p align="center"><img src="icons/miralight-mark.svg" width="128" alt="Miralight icon"></p>

# Miralight

**A universal search box for GNOME Shell: apps, files, settings, calculator, conversions, emoji and more, one shortcut away.**

| Search | Calculator |
| --- | --- |
| ![Search](store/screenshots/01-search.png) | ![Calculator](store/screenshots/02-calculator.png) |

| Unit conversion | Emoji |
| --- | --- |
| ![Unit conversion](store/screenshots/03-conversion.png) | ![Emoji](store/screenshots/04-emoji.png) |

## Description

Miralight is a native GNOME Shell extension. Press Ctrl+Space, type, press Enter. It finds applications, files and folders by name and content, settings panels, open windows, system actions, contacts, calendar events, emoji and definitions, shows the best match first and groups the rest by category.

Math, unit conversions and currency conversions are answered right in the box, and Enter copies the result. A preview pane on the right shows thumbnails, text and details of the selected item.

Ranking learns from what you open, tolerates typos and understands initials. Filters such as `kind:pdf` and `in:~/Documents` narrow the search, in English and in Portuguese.

Nothing you type leaves the computer unless you open a web result. Usage history stays local and can be erased, currency downloads can be turned off, and clipboard history is off by default and kept in memory only.

---

## Em português

Uma busca universal para o GNOME Shell. Aperte **Ctrl+Espaço**, digite e aperte **Enter**: apps, arquivos e pastas, configurações, janelas abertas, ações do sistema, contatos, eventos, emoji e definições, com o melhor resultado em primeiro e uma prévia ao lado. Também calcula e converte unidades e moedas na própria caixa. O que você digita não sai do computador, a menos que você abra um resultado da web.

| Busca | Calculadora |
| --- | --- |
| ![Busca](docs/screenshots/search.png) | ![Calculadora](docs/screenshots/calculator.png) |

| Conversão | Emoji |
| --- | --- |
| ![Conversão](docs/screenshots/conversion.png) | ![Emoji](docs/screenshots/emoji.png) |

| Preferências | Sobre |
| --- | --- |
| ![Preferências](docs/screenshots/preferences.png) | ![Sobre](docs/screenshots/about.png) |

---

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
git clone https://github.com/bispov19/miralight.git ~/Projetos/miralight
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
prefs/aboutPage.js   About page of the preferences
providers/*.js       one file per kind of result, all following providers/provider.js
store/               publication sheet: icon, screenshots and texts
lib/                 fuzzy matching, usage learning, text and file helpers
```

To add a new kind of result, subclass `Provider` (see `providers/provider.js`) and add it
to the list in `extension.js`.

Logs: `journalctl -f -o cat /usr/bin/gnome-shell | grep -i miralight`

## Créditos / Credits

**Miralight** foi criada e é mantida por **Vinícius de Souza Bispo** — [github.com/bispov19](https://github.com/bispov19).
Repositório original: [github.com/bispov19/miralight](https://github.com/bispov19/miralight).

**Atribuição obrigatória:** é uma condição da [licença](LICENSE), não um pedido. Quem distribuir ou disponibilizar uma cópia, um fork, uma versão modificada ou outro projeto com partes substanciais da Miralight deve:

1. manter o aviso `Copyright (c) 2026 Vinícius de Souza Bispo`, os cabeçalhos dos arquivos e o texto da licença;
2. mostrar no README (e na tela "Sobre", se houver) exatamente este crédito, com o link:

   ```
   Based on Miralight by Vinícius de Souza Bispo
   https://github.com/bispov19/miralight
   ```

3. avisar que modificou o código, se for o caso, e não se apresentar como a Miralight original.

Sem cumprir essas condições, não há permissão de uso do código. Quem só usa a extensão no próprio computador não precisa fazer nada.

**Miralight** was created and is maintained by **Vinícius de Souza Bispo** — [github.com/bispov19](https://github.com/bispov19).
Original repository: [github.com/bispov19/miralight](https://github.com/bispov19/miralight).

**Attribution required:** this is a condition of the [license](LICENSE), not a request. Anyone distributing or making available a copy, a fork, a modified version or another project containing substantial portions of Miralight must:

1. keep the `Copyright (c) 2026 Vinícius de Souza Bispo` notice, the file headers and the license text;
2. show in the README (and on the "About" screen, if any) exactly this credit, with the link:

   ```
   Based on Miralight by Vinícius de Souza Bispo
   https://github.com/bispov19/miralight
   ```

3. state that the code was modified, if so, and not be presented as the original Miralight.

Without meeting these conditions, there is no permission to use the code. If you only use the extension on your own computer, you do not need to do anything.

## Licença / License

[MIT com atribuição obrigatória / MIT License with Attribution Requirement](LICENSE) (`LicenseRef-MIT-Attribution`) — Copyright (c) 2026 Vinícius de Souza Bispo

> **Nota:** não é a licença MIT pura. Ela tem condições adicionais, por isso o GitHub pode mostrá-la como "Other".
>
> **Note:** this is not the pure MIT License. It has additional conditions, so GitHub may show it as "Other".
