# GinkgoPlot v0.2 validation

Validated locally on December 3, 2026 using Node.js 24.22.3, Playwright 1.62.1, and Microsoft Edge on Windows.

- Eight numerical/unit/regression suites passed, covering spectrum parsing and smoothing, library refresh and exclusions, project saving, convolution, and calculated parameters.
- Eight browser suites passed: v0.2 features, spectra, library, refresh, markers, saving, convolution, and parameters. The convolution test was rerun after adding file-buffer inputs and explicit waits for asynchronous workspace switches.
- Fresh browser startup opens Acid sulfates. Settings, all five spectrum rows, and all five markers match the author's exported saved plot exactly (apart from regenerated UI keys and the bundled example name/id). Existing drafts continue to restore.
- Smoothing scopes, ordered passes, widths, disabling, undo/redo, persistence, and calculated-parameter CSV tables were checked in the browser. Startup and both updated settings panels were visually inspected.
- Release audit: 2,322 live spectra, 17 examples, 55 frozen example sources, no archived source history, and ten restricted kaolinite heating-series sources excluded. No restricted source data was found in files, originals, frozen examples, archives, or provenance.
- LICENSE.md is included in the source distribution and embedded in the standalone HTML. It credits Thanos Klidaras, acknowledges LLM assistance from ChatGPT and Anthropic, and makes the publication-delay request nonbinding. Third-party notices remain intact.

This handoff is a ready-to-share folder with a file-checksum manifest. ZIP creation was stopped at the author’s request; no ZIP is supplied. `npm run manifest:release` audits the existing HTML and refreshes the manifest without creating a ZIP. Browser tests use private browser contexts and substitute file pickers for save/refresh checks. They do not certify native picker behavior on every OS. Windows/Edge was tested; macOS and other browser combinations were not independently tested here.
