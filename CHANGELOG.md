# ARCANEO Changelog

## 2.0.1

- Permit later builds within Foundry VTT V14 (minimum and verified: 14.371; maximum: 14). Later builds have not been verified. D&D5e compatibility remains restricted to 6.1.2.
- No functional or visual changes.

## 2.0.0

First public release of the V14 line, tested with Foundry VTT 14.371 and D&D5e 6.1.2. The approved 1.0.10 candidate becomes 2.0.0 with no functional changes. A dedicated V14 manifest and versioned download preserve the existing V13 line.

### Image handling (from candidate 1.0.10)

- Local images up to 10 MiB; authorized remote images up to 5 MiB. Inline data URLs remain limited to 2 MiB.
- A 20 MiB aggregate budget for distinct raster image bytes before Base64 encoding.
- Existing format checks, request limits, deduplication, placeholder diagnostics, privacy protections and offline viewing are preserved.

### Character data and privacy (from candidates 1.0.7–1.0.9)

- Corrected saving throws, tool proficiencies, senses, attunement, hidden effects and spell/activity details.
- Unidentified inventory items show a sanitized public alias, description and quantity without fetching private icon assets or exposing private properties. A generic placeholder is used.
- Identification changes during export are checked; hidden effect assets are excluded and unreferenced images are pruned.
- Authorized remote images are enabled by default for raw.githubusercontent.com in new configurations; existing saved preferences are preserved.
- Spell references are rendered as static readable text. Explicit zero damage for Unarmed Strike is represented correctly.
- Standalone HTML navigation, visual identity and offline behavior are retained.

### Verification

230 automated Node checks passed on the candidate and were repeated for 2.0.0. Targeted real-world export testing was performed on the functionally identical 1.0.10 candidate. The V13 line remains separate.
