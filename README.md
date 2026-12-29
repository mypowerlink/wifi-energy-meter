# MyPowerLink Wi-Fi Energy Meter

English documentation and Bluetooth setup pages for the MyPowerLink Wi-Fi Energy Meter (Basic, Basic+, Lite, Pro).

| Path | Content |
|------|---------|
| `docs/` | User and interface documentation (Markdown) |
| `web/` | Bluetooth setup pages (`index.html` is the entry) |
| `source/` | Setup page source and `build.py` |
| `LICENSE` | MIT license for this repository |
| `THIRD-PARTY-LICENSES.txt` | Third-party software notices |

Start with [docs/01-quick-start.md](docs/01-quick-start.md) or the [documentation index](docs/README.md).

## Models

| Model | Setup page | Bluetooth service |
|-------|------------|-------------------|
| Basic / Basic+ | `web/ble-plain.html` | `A002` (plaintext) |
| Lite / Pro | `web/ble-secured.html` | `A003` (encrypted) |

## Hosting the setup pages

- Put the whole `web/` folder on any static web server. **HTTPS is required** (browsers allow Web Bluetooth only on HTTPS or `localhost`).
- The pages load nothing from the internet, have no backend and upload no data.
- Chrome / Edge on Android and computers; iPhone / iPad are not supported.
- Local try-out: run `python3 -m http.server 8765` in `web/` and open `http://localhost:8765/`.
- Some browsers block Bluetooth for files opened directly from disk.
- The same `web/` folder can be published with GitHub Pages (or any static host) as-is. Relative links work from a project subpath such as `/wifi-energy-meter/web/`.

## Building the setup pages

```bash
python3 source/build.py web
```

The build needs Node.js. `npx` fetches esbuild. The secured page embeds `@noble/curves`, `@noble/hashes` and `@noble/ciphers` (MIT); keep `THIRD-PARTY-LICENSES.txt` with any copy.

## License

This repository is released under the MIT License. Copyright (c) 2026 MyPowerLink. See [LICENSE](LICENSE). Third-party libraries keep their own MIT notices.
