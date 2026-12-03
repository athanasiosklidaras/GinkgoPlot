# Spectral parameters

`lib/parameter-catalog.mjs` is the checked-in browser snapshot of the 138 rows in
`Spectral parameters for Mars V2.xlsx`. All 125 Y entries have explicit recipes.
The 13 N entries are retained in the catalogue and spreadsheet, and are not offered
as calculations. Nothing evaluates spreadsheet formula text as executable code.

The catalogue records the workbook SHA-256, row numbers, instrument designs,
definitions, source attributions, provisional status, units and caveats. It also
contains the exact OMEGA algorithm-v2 physical channel selections, reference axes
and accepted repair-anchor IDs from `omega_mosaic_linear_recipe.json`. Browser
channel IDs are profile-local; frozen selections are matched by detector and
actual wavelength within 0.02 nm, rather than equating those two ID systems.

## Science implementation

`lib/parameters.mjs` operates on immutable source spectra and caches by source
object, instrument and parameter. The app stores active selections and relative
label offsets on each plot row, alongside its independently chosen displayed
convolution. Display processing occurs after the parameter inputs have been
obtained. Results are derived again on project load, with saved recipe versions
checked before evaluation. Input scale is retained without attempting to infer
whether a spectrum is I/F, absolute reflectance, percent reflectance or a ratio.

CRISM recipes follow the V2 targeted/H branch and the workspace's CAT 7.4
transcription in `src/mars_spectra/crism_summary.py`. Native median kernels are
fixed before inspecting sample availability. Every requested member is required;
kernel centres are within 8 nm of their nominal targets. CAT's inclusive
half-width convention is retained: a width argument of 10 uses 11 samples.
Actual selected channel wavelengths determine continuum weights. Integrals use
nearest native endpoint channels and their full increasing sequences, with no
shortening around missing values. RPEAK1 uses a scaled fifth-degree least-squares
fit, 2001 model samples and CAT's first-local-maximum fallback when the fitted
maximum is at or above 900 nm. CRISM BDI continua retain CAT's ranked short quartile
and IDL upper-middle long reflectance, at ordinary median wavelengths.
Four V2 coverage guards (BDI1000VIS, BDI1000IR, VAR and R3920) remain unavailable
on the current 489-channel CRISM plotting profile. The R440, RBR and BD530_2
calculations use a separate 490-channel calculation grid, adding detector row 195
at 429.63 nm from `CDR6_1_0000000000_SW_S_1.TAB`. The full five-channel R440 kernel
is 429.63, 436.13, 442.63, 449.14 and 455.64 nm, centred on 442.63 nm. Its other
four entries match the delivered profile exactly. Samples are obtained directly
from the original source with the convolution module's existing detector, gap
and interpolation rules. Every kernel member is required; no extrapolation,
kernel shrinking or shifted centre is allowed. An input truncated at 436.13 nm
therefore remains unavailable, while a continuous source covering the window
can be calculated. Other recipes and displayed channels retain their original
grids. The earlier V2 profile-only caveats are superseded for these three entries
in the live Parameter details. The source workbook is retained as the imported
catalogue snapshot.

The original calibration table and its PDS label are retained under `sources`.
`lib/parameter-blue-kernel.mjs` records their channel identities and table SHA-256.
Rebuild this metadata with `python tools/parameters/build-blue-kernel.py PATH_TO_SW_TABLE`.
Blue-parameter CSV rows identify their separate calculation profile. The engine
revision was increased to js2, so saved calculations must be explicitly refreshed.

OMEGA recipes follow the frozen `StrictCalculator` in
`compute_mosaic_omega_parameters.py`, algorithm version 2. Every frozen member is
required after bounded repair. Only finite, originally accepted samples on the
same detector can bracket a repair, with maximum bracket 65 nm; repaired points
never become anchors. Accepted edge channels and the original master anchor
selection are retained. Kernel reflectances and continuum wavelength anchors
use ordinary medians. Parameter-specific differences include:

- BDI1000IR: 17 C channels at 1026.39–1256.10 nm; ranked short quartile at
  zero-based index floor(0.75N), upper-middle long reflectance at floor(N/2),
  natural cubic spline followed by composite five-point Newton–Cotes quadrature.
- BDI2000: the exact 52-channel 1657.87–2394.70 nm selection, excluding physical
  IDs 78 and 88; linear 75th percentile, ordinary long median, trapezoidal integral.
- Both integrals use micrometres on the integration axis. Spline quadrature does
  not change the linear gap-repair policy.

The twelve existing eligible additional recipes follow
`src/mars_spectra/additional_parameters.py`, routed according to V2. HCP windows
retain the 60% positive-sample rule for CRISM, the permitted 1540 nm chord fallback,
and the complete-positive-window requirement for OMEGA. IBD_Left and IBD_Right
are signed unweighted sums; the first deepest channel resolves ties and is
included in both sums. BDa2200 and BDa2300 retain their literal sums of single
channel reflectances, with no substituted continuum or spatial median.
The ZCAM-named ratios retain their exact CRISM wavelengths and require a positive
denominator. No true Mastcam-Z parameter recipe is introduced by those names.

Undefined denominators and non-finite results return N/A. Finite negative values
and actual zeros are retained unless a specific recipe requires positive inputs.
Native resampling and OMEGA repair are reported separately. Coarse-source warnings
compare the original median sampling step with the native target spacing near
the required samples (warning above 1.5 times that spacing). This is a sampling
diagnostic, not an estimate of instrumental resolving power or a rejection gate.
Overlapping input detectors follow the existing convolution module's explicit
instrument/detector routing; ambiguous overlaps are not averaged silently.

## Rebuild and validation

The normal offline app build uses the checked-in catalogue:

    node tools/build.mjs
    node tools/parameters/test.mjs
    node tools/convolution/test.mjs

To regenerate the catalogue from the reviewed workbook and existing reference
directory, use a Python environment with openpyxl:

    python tools/parameters/build-catalog.py --reference PATH_TO_WATERSHED_ANALYSIS

The builder reads typed workbook values and literal reference constants; it does
not run the source pipelines or modify the workbook. Parameter versions include a
catalogue fingerprint, the engine's `js2` numerical revision, both instrument
grid hashes and the blue calibration table hash. Bump the engine revision when changing numerical behaviour and the
builder's `parameters-v1` prefix for a new recipe generation. Changed channel
profiles invalidate saved parameter selections automatically. Existing projects
therefore cannot silently adopt a revised recipe or instrument grid.

`reference-fixtures.json` contains 116 independent numerical reference outputs
and SHA-256 fingerprints of the Python reference files. Regenerate with:

    python tools/parameters/make-fixtures.py --reference PATH_TO_WATERSHED_ANALYSIS

That tool extracts the existing numerical recipe bodies without running their
file-processing entry points. It uses NumPy dense linear algebra for natural
spline quadrature, independently of the browser's tridiagonal solver. It checks
51 core OMEGA, 53 supported core CRISM and 12 additional reference recipes.
BDa formulas, guards, flat/negative/zero inputs, repair limits, detector overlap,
coarse sampling, fitting, formatting and persistence have separate tests.
Agreement is with these documented Python references, not an actual IDL runtime.

The optional browser test uses Playwright and isolated headless Edge:

    node tools/parameters/browser-test.mjs PATH_TO_PLAYWRIGHT_PACKAGE

It exercises the built standalone HTML: search, scope, N/A diagnostics, independence
from display processing, label dragging/reset/removal, precision, exports,
projects, drafts, user presets, undo/redo, outside legends and narrow layouts.
Screenshots are saved under `tools/parameters/test-output`.
