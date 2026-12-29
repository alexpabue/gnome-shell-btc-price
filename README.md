# Bitcoin Price (EUR / USD) — GNOME Shell Extension

A lightweight GNOME Shell (45–50) top bar extension that shows a minimalist symbolic Bitcoin icon (`₿`) and the live BTC price in euros (`€`) or US dollars (`$`) using CoinGecko's public API.

## Features
- Minimalist symbolic `₿` icon (adapts automatically to light and dark top bars)
- Green/red price coloring: compares each update against the previous fetched price (falls back to 24h change on initial load)
- Switch between **EUR (€)** and **USD ($)** directly from the dropdown menu (persisted with GSettings, instant switch using cached data)
- Auto-refreshes every 60 seconds (`REFRESH_INTERVAL_SECONDS` in `extension.js`)
- Dropdown shows 24h change, last updated time, fetch errors (if any), currency selector, and **Refresh now**

## Installation

### From a release zip
```bash
gnome-extensions install --force btc-price@alexpabue.github.io.shell-extension.zip
```

### From source
```bash
git clone https://github.com/alexpabue/gnome-shell-btc-price.git \
  ~/.local/share/gnome-shell/extensions/btc-price@alexpabue.github.io
glib-compile-schemas ~/.local/share/gnome-shell/extensions/btc-price@alexpabue.github.io/schemas/
```

Reload GNOME Shell:
- **Wayland:** log out and back in
- **X11:** press `Alt+F2`, type `r`, and press `Enter`

Enable the extension:
```bash
gnome-extensions enable btc-price@alexpabue.github.io
```

## Build the extension zip (for `extensions.gnome.org`)
*(GNOME 44+ and `extensions.gnome.org` compile GSettings schemas automatically, so omit `gschemas.compiled` from the upload zip.)*
```bash
zip -r btc-price@alexpabue.github.io.shell-extension.zip \
  metadata.json extension.js stylesheet.css icons/ schemas/org.gnome.shell.extensions.btc-price.gschema.xml LICENSE
```

## Uninstall
```bash
gnome-extensions disable btc-price@alexpabue.github.io
rm -rf ~/.local/share/gnome-shell/extensions/btc-price@alexpabue.github.io
```

## License
[GPL-3.0-or-later](LICENSE)
