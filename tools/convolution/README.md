# Spectrometer profiles and numerical methods

The app bundles these profiles in `lib/instruments.mjs`. No IDL, Python, network,
or installed packages are required to run GinkgoPlot. Solar weighting is never
applied. All calculations use microns internally and preserve negative input
reflectances.

## Mastcam-Z: original method (Melissa Rice)

Credit: Melissa Rice, with adaptations by Ryan Anderson, Briony Horgan and
collaborators, as recorded in the supplied IDL routines. The supplied
`mcz_filters_convolve_v2.pro` is the reference definition. This is the heritage
Mastcam response approximation, not measured Mastcam-Z calibration.

`sources/legacy.json` contains the arrays converted from the ten supplied IDL
`.sav` files, including each original file's SHA-256. Responses are interpolated
onto the original 300–1100 nm grid with 5 nm steps. The 445 nm tails are set to
0.00015 outside 400–500 nm. The 600 and 975 nm responses use the original circular
shifts of the 805 nm curve by -41 and +35 samples. Centers follow v2, including
1013 nm for the reddest band (the older procedure labels it 1012 nm).

Integration uses composite five-point Newton–Cotes (Boole's rule), consistent
with IDL's documented `INT_TABULATED` rule on this equally spaced grid:
https://www.nv5geospatialsoftware.com/docs/INT_TABULATED.html

The combined output has eleven distinct narrowband responses plus three Bayer
responses. Left/right selection uses the six narrowband responses for that
camera, with the shared heritage 805 nm/Bayer response available to either.
The Bayer checkbox is independent of the camera selector.

The app preserves negative reflectances instead of replacing them and does
not smooth spacecraft measurements. Both Mastcam-Z methods interpolate across
internal gaps but require the full main bandpass to lie inside the measured
source range. No endpoint extrapolation is used.
Numerical agreement with an actual IDL
execution has not been established; this is a documented port, not a claim of
bit-for-bit equivalence.

The standalone SciPy 1.15.3 IDL reader in `sources/idl_reader.py` retains its MIT
copyright/license notice (Thomas P. Robitaille). It is used only for one-time
conversion. Reconvert with the bundled Python and NumPy if needed:

    python tools/convolution/convert-legacy.py PATH_TO_MASTCAM_FOLDER

## Mastcam-Z: measured response

Hayes, A. G., Corlies, P., Tate, C., et al. (2021), *Pre-Flight Calibration of the
Mars 2020 Rover Mastcam Zoom (Mastcam-Z) Multispectral, Stereoscopic Imager*, Space
Science Reviews 217, 29. https://doi.org/10.1007/s11214-021-00795-x

Data: the 84 `MastcamZ_Throughput_{InBand,OutBand}_{L,R}{0..6}_{r,g,b}_V1.csv`
tables in Supplement 3, retained verbatim under `sources/measured`. Spectral
throughput code and channel-selection documentation by Paul Corlies and
collaborators are in Supplement 2, also retained for provenance. Article and
supplements: https://authors.library.caltech.edu/records/5rw8z-1ph73
License: CC BY 4.0, https://creativecommons.org/licenses/by/4.0/ .

Archives downloaded from:

- https://static-content.springer.com/esm/art%3A10.1007%2Fs11214-021-00795-x/MediaObjects/11214_2021_795_MOESM2_ESM.rar
- https://static-content.springer.com/esm/art%3A10.1007%2Fs11214-021-00795-x/MediaObjects/11214_2021_795_MOESM3_ESM.rar

SHA-256:

- Supplement 2: `d47dccf7c99477489f5057862d580b810db01a68fbe9ad7cedeb8a6d0752b39c`
- Supplement 3: `0b840c5efa8cb4759f728a0c8ccd1ac4a5f3d2ff91d0497fb6b3bd152fc1d3cb`

Adaptations: merge in/out-of-band samples, preferring in-band values at matching
wavelengths; discard nonfinite response samples; clip negative response noise
to zero. Peak-normalize the selected Bayer responses and average them for a
narrowband filter. Follow the supplemental notebook's selections: L1 and R1–R6
use RGB, L2–L4 red only, L5 green only, and L6 blue only. L0 and R0 retain
separate RGB channels. The resulting combined set contains eighteen channels
(twelve narrowbands plus six Bayer responses), retaining both 800 nm cameras.
Solar filters L7/R7 are excluded.

Centers are the centroids of the response-only curves, not the paper's
solar-weighted effective wavelengths. Their values therefore differ from
published solar-weighted centers. Both source reflectance and response are
piecewise linear. The integral of their product is evaluated exactly over the
union of source/response knots. No solar or photon-energy weighting is added.

## CRISM and OMEGA

These profiles perform **linear channel resampling**, not finite-bandpass
instrument simulation. The exact selected spectral rows of the two supplied
Alluvial fans references define the grids (489 CRISM and 332 OMEGA channels).
The input `Band support JSON` describes 352 OMEGA channels, including excluded
channels, and is used only to recover detector identities, not to add channels.
Source paths are recorded in each profile. Channel IDs are profile-local IDs,
not claims about original detector pixel/channel numbers.

CRISM uses the selected S-detector wavelengths through 1.01018 microns and
L-detector wavelengths from 1.04720 microns. OMEGA retains V, C and L identity,
including the C/L overlap. Plotting, interpolation and exports preserve these
segments. Known exact grids in older imports can recover this identity.

## Interpolation, coverage and display processing

Both Mastcam-Z methods form a continuous piecewise-linear spectrum from finite
source samples, bridging internal missing samples and detector joins, including
the CRISM gap affecting R6. They never extrapolate beyond the minimum/maximum
finite source wavelength. At least two distinct finite source wavelengths are
required. Exact duplicate wavelengths use their mean reflectance.

A filter is eligible only if its entire main bandpass lies within the measured
source bounds. The main bandpass is the FWHM interval: find the outermost samples
at or above half the peak response, then linearly interpolate the half-maximum
crossings on either side. This avoids using tiny out-of-band tails to reject a
filter. Eligible filters integrate only the supported part of the response,
renormalizing by that supported response. No values are invented outside the
source wavelength range. Partial-range spectra return supported filters and
nulls for the others. Completely out-of-range spectra, including the supplied
SuperCam spectra, cannot be convolved; the UI retains the prior spectrum and
reports why no filters are supported.

Original-data response coverage remains a diagnostic in CSV exports: it measures
how much response the original segmented spectrum supported before gap filling.
It is separate from the FWHM eligibility check. Quality flags distinguish
`outside-source-range` (unavailable), `gap-interpolated` and `truncated-response`.
Source spacing larger than half the
filter FWHM also produces a coarse-source notice; this is a sampling check,
not a determination of the source instrument's spectral resolution.

CRISM/OMEGA channel resampling keeps its previous rules: no extrapolation;
explicit missing samples and gaps wider than three times a detector run's median
spacing break interpolation. Overlapping source detectors are considered
ambiguous unless source and target have matching instrument/detector identities.
Unsupported resampled channels remain null. Channel resampling explains that it
cannot recover finer spectral detail.

Convolution starts from the original stored source, even when a derived trace
is selected. Cropping, continuum removal, normalization and offsets occur
afterward. Changing the view/window cannot truncate the convolution input.
Derived traces share the original source ID and retain a validated, versioned
operation on the plot row; undo/redo, drafts and presets preserve it. Editable
projects use format version 3 with optional spectral parameter selections; the
updated app also opens version 1 and 2 projects.
Profile versions include a SHA-256 content suffix so rebuilding changed
response tables or channel grids cannot silently reuse an earlier version.
Previous Mastcam-Z versions using the 99.5% rejection policy or unrestricted
extrapolation migrate to these bounded interpolation rules when saved projects,
drafts or presets are opened. Other unknown profile versions fail explicitly.

CSV includes plotted and unscaled reflectance, profile/method/version, channel,
detector, response coverage, quality and credit. Missing reflectances remain
blank. Lines use separate detector segments and break at gaps. An isolated valid
channel is shown as a short horizontal line, without a circular marker. New convolved
traces default to dashed lines in the prior spectrum's color, without channel
markers, and retain the normal line-style controls. Labels append
`[ZCAM-convolved]`, `[OMEGA-convolved]`, or `[CRISM-convolved]`. Convolution
controls are at the top of Plot settings → Spectra. **Replace prior spectrum**
is checked by default; uncheck it to add a separate trace.

## Rebuild and verify

    node tools/convolution/build-profiles.mjs
    node tools/build.mjs
    node tools/convolution/test.mjs

Tests use Node's built-in assertions. Use a modern Node version (the Codex
bundled runtime is suitable). The optional browser test uses Playwright and an
installed Edge with an isolated temporary profile:

    node tools/convolution/browser-test.mjs PATH_TO_PLAYWRIGHT_PACKAGE

It checks the actual standalone HTML, selected/batch actions, subsets,
undo/redo, source restore, persistence, project reopen, CSV/PNG exports and
narrow-layout overflow. Screenshots are saved under `test-output`.
