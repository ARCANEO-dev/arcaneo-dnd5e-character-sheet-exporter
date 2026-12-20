# ARCANEO – DnD5e Character Sheet Exporter 2.0.1

Export D&D5e character sheets from Foundry Virtual Tabletop as standalone HTML documents for offline reference.

## Compatibility

| Component | Tested version |
| --- | --- |
| Foundry VTT | 14.371 |
| D&D5e system | 6.1.2 |
| Node.js (server test environment) | 24.24.0 |

The module runs in the browser and requires no additional module dependencies. Foundry VTT compatibility is allowed from build 14.371 through the V14 generation; only build 14.371 has been verified. Later V14 builds are not yet tested. The D&D5e system remains restricted to version 6.1.2. The V13 release remains on the `main` branch; V14 releases use `v14`.

## Installation

1. From Foundry Setup, open **Add-on Modules → Install Module**.
2. Enter this manifest URL:

   `https://raw.githubusercontent.com/ARCANEO-dev/arcaneo-dnd5e-character-sheet-exporter/v14/module.json`

3. Install the module and enable it in your world.
4. Open a character sheet you own (or as GM) and select **ARCANEO Export Shareable Sheet (HTML)** in its header controls.

The V14 manifest is also the update channel for future compatible V14 releases.

For manual installation, shut down Foundry, back up your installed module outside `Data/modules`, and extract the release ZIP into `Data/modules/arcaneo-dnd5e-character-sheet-exporter`. The `module.json` file must be at the root of that directory. V13 and V14 share a module ID and cannot coexist within the same User Data directory.

## Offline viewing and privacy

The export is a reference sheet, not a backup that can be imported into Foundry. Text, styles, navigation and supported images are embedded in the HTML. Viewing the file does not require network access. The GitHub and Patreon links in the footer navigate externally only when explicitly clicked.

An unidentified item shows only its public alias and description (if set), plus a valid quantity; otherwise a generic name is used. A placeholder replaces the original icon to avoid revealing its identity. Private item details, hidden system effects and private biography content are excluded. Exported descriptions are filtered; embedded commands are not executed. The exporter rechecks relevant visibility state before saving and retains only referenced image assets.

Anyone with the HTML file can read its contents. Review any secrets or personal information placed in public fields, and any visibility behavior introduced by other modules, before sharing.

## Remote images

For new configurations, **Remote images** is enabled and the only authorized host is `raw.githubusercontent.com`. Existing saved preferences are preserved. GMs can disable remote downloading or edit the list of exact authorized hosts under **Configure Settings → Module Settings → ARCANEO**.

- Remote images are downloaded only during export, when already associated with exportable content. Remote URLs must use HTTPS and an authorized exact hostname; the browser must allow CORS. Redirects, credentials in URLs, query strings, fragments and wildcard hosts are not allowed.
- Remote requests omit credentials and referrers. The remote host can still see the requested path, IP address, request time and typically the browser Origin header. Do not include private information in remote image paths.
- Supported remote formats are static PNG, JPEG and WebP. Remote dimensions are limited to 4,096 pixels per side and 4,194,304 pixels in total. Local support also includes GIF and AVIF.

| Image source | Maximum size |
| --- | ---: |
| Foundry local image | 10 MiB |
| Authorized remote image | 5 MiB |
| Inline data URL | 2 MiB |
| Total distinct raster image data per sheet | 20 MiB |

Base64 encoding adds approximately one third to the raster size. The total image budget does not cap the final HTML size or peak memory use. Images may be replaced with placeholders because of format, availability, size, timing or security restrictions; the footer reports aggregate reasons.

Host authorization does not grant permission to reproduce or redistribute images. Only use content you own or are authorized to share.

## Links

- [GitHub repository](https://github.com/ARCANEO-dev/arcaneo-dnd5e-character-sheet-exporter)
- [Patreon](https://www.patreon.com/ARCANEO)
- [Foundry package page](https://foundryvtt.com/packages/arcaneo-dnd5e-character-sheet-exporter)
- [Changelog](CHANGELOG.md)

## License

Software © 2026 ARCANEO. All rights reserved. See [LICENSE.txt](LICENSE.txt).

ARCANEO is an unofficial independent module. Third-party content remains subject to its own rights and licenses; the software license does not grant rights to exported third-party material.
