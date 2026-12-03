# Developer setup

Use Node.js 24.x (the preparation environment uses Node 24.22.3). End users do not need Node.

```text
npm ci
npm run build
npm test
```

Open the generated GinkgoPlot.html to try a code change. Browser tests use the existing Playwright/Edge test setup:

```text
npm run test:browser
```

These tests require Microsoft Edge to be installed. Browser/OS portability changes and GitHub Actions are not part of v0.2 preparation. Numerical tests and ordinary app builds need no Python. Optional scientific-data regeneration scripts use NumPy/openpyxl and, for parameter recipes, the external reference project described in tools/parameters/README.md. The frozen generated science modules and numerical fixtures are included, so that regeneration is not required to modify the UI or rebuild the app.

## Source map

- app.mjs: UI and application state.
- lib/: plotting, spectrum parsing, library refresh, project storage, convolution, and parameters.
- styles.css and tools/app-template.html: appearance and standalone shell.
- tools/build.mjs: builds the standalone HTML.
- tools/presets.json: example plots; tools/example-spectra.json.gz: their frozen original sources.
- tools/spectrum-sources.json: curated source provenance.
- spectra/: allowed raw spectrum files.

## Clean releases

```text
npm run release
```

This starts a clean build, audits live spectra, embedded originals, archived originals, frozen examples, and provenance against release-policy.json, writes RELEASE-MANIFEST.json with per-file SHA-256 checksums, and creates dist/GinkgoPlot-v0.2.zip plus its SHA-256 file. It does not inherit data from an existing generated HTML. A clean build uses a fixed report timestamp so repeated clean builds produce identical HTML on the same toolchain.

`npm run verify:release` audits an already-built app. `npm run build:working` retains the usual local library history and should not be used to prepare a distribution. Generated HTML, packages, logs, screenshots, and local working imports are ignored by Git. Curated scientific fixtures and source data remain tracked. Keep personal data and plots in a separate working release folder.

The exclusion policy contains identifiers and fingerprints, not restricted spectral values. It blocks the ten omitted sources by name, file checksum, or normalized wavelength/reflectance checksum, including renamed copies and archived data. Keep that policy in v0.2. If the approved library changes for a future release, update the release version and expected spectrum count deliberately. Existing third-party attribution and font notices are retained.

To audit an existing built folder and write its checksum manifest without creating a ZIP, run `npm run manifest:release`.
