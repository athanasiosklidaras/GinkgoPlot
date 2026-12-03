# GinkgoPlot v0.2

Prepared distribution with source code and a ready-to-open app. Start with **START HERE.md**; developers can use **DEVELOPMENT.md**. Includes 2,322 spectra and 17 example plots. The ten privately supplied kaolinite heating-series spectra remain excluded.

Created by **Thanos Klidaras**, with assistance from LLMs through OpenAI's ChatGPT and from Anthropic. See [LICENSE.md](LICENSE.md) for the custom attribution license. You are encouraged to modify the code. Please delay public sharing of the bundled unpublished plots and data until the related JGR: Planets paper is published; this is a nonbinding courtesy request, not a license restriction. Third-party materials retain their own terms.

Open **GinkgoPlot.html** in Microsoft Edge or Google Chrome on Windows or macOS. First launch opens the **Acid sulfates** example; later launches restore the current browser draft when available. The 16 Paper 2 figures and the Acid sulfates startup plot are optional examples under **Saved plots and examples → Examples · Paper 2**. The app includes the Paper 2 and VISOR Al spectra libraries. **Start GinkgoPlot.cmd** is an optional Windows shortcut; opening the HTML file directly works without a command file. Node.js is not needed to use the app or refresh its spectrum library.

Tutorial (v0.2):

https://github.com/user-attachments/assets/8de65cee-fc3f-42e1-bd86-36fca6f9a416

## Build and export a plot

1. Start with **New plot**, open one of **My saved plots**, or choose an example under **Saved plots and examples**. New plots start square. Examples restore their original figure dimensions, and both width and height are editable under **Figure**.
2. Filter by category, project / collection, or group, or search for a sample. **Raw** shows the full recorded spectrum. **As plotted** applies the current wavelength window, continuum removal, normalization, and CO₂ fade. Drag the preview onto the plot or choose **Add to plot**. Dropping inside the axes of an existing stack uses the drop height to position the trace.
3. Expand any item under **Spectra** to edit the trace's vertical offset, color, width, and line style. Use **Figure** for wavelength and optional plotted y limits, processing, labels, and export size. Use **Markers** to edit wavelength markers.
4. Use **Save** to keep an editable project file, or **Save in My plots…** for a named browser save. **Export** provides a PNG at 150, 300, or 600 dpi, a CSV of the plotted values, or an editable project download. Use **Open project** to reopen a project file.

Use **Fit wavelengths** to include the full range of visible samples, **Auto-stack** to space curves based on their reflectance ranges, and **Actual ratio** to preview the figure's export proportions. Undo and redo work with the toolbar and keyboard shortcuts. **Ctrl+S** saves; **Ctrl+Shift+S** chooses a project file with Save as….

Each spectrum’s color settings include a **HEX** field accepting three or six digits, with an optional #. **Recent colors** keeps the last 16 chosen colors across plots and browser sessions. Click a swatch to apply its exact color to that spectrum.

### Save and find plots

- **Project files:** in supported Edge and Chrome browsers, **Save** opens a file picker for a new plot. Choose a new filename or select an existing `.ginkgo.json` file to replace it. Subsequent **Save / Ctrl+S** updates that same file without creating numbered downloads. **Save options → Save project file as… / Ctrl+Shift+S** chooses another file, including an existing one to overwrite. The app marks file changes as unsaved until writing finishes successfully. Opening a project with **Open project** connects it for subsequent saves. After reopening the app, open the file again to reconnect it; the restored browser draft has no file connection. New plots and examples have separate file connections, including when using Undo between plots.
- **Named browser plots:** **Save in My plots…** stores a named layout and its imported spectra under **My saved plots**. For an existing name, check **Replace saved plot**; deleting the old plot is unnecessary. When a named plot has no connected project file, **Save / Ctrl+S** updates it. **Update saved plot** updates the named browser copy even when a file is connected. Existing personal presets remain available as saved plots. Examples remain unchanged; you can save your own copy with the same name.
- **Current draft and recovery:** **Browser draft only** means the current workspace is in this browser's temporary storage. When you choose New, open another plot, or reload an example, changed work is preserved under **Recent drafts (last 20)** before the switch. Recovery drafts include imported spectra. Select a recent draft to recover it, then save it by name or to a file. Blank, untouched plots and unchanged saved plots do not add recovery entries. Undo history is separate and lasts only until the tab closes.
- **Portability and browser limits:** named plots, drafts, and imports belong to this browser and copy of the app; clearing browser data can remove them. Editable project files include settings, traces, labels, markers, processing selections, and imported spectra. In browsers without direct file saving, Save offers a named browser save, and **Save project file as… / Export → Editable project** downloads a copy. Downloaded copies cannot be overwritten directly by the app.

The status beside Save distinguishes an unsaved draft, changes to a file or named plot, and a completed save. **Where are my plots saved?** below the plot selector explains these options in the app. Files are written only when you save; browser draft autosave does not write your project file automatically.

Run `node tools/saving/test.mjs` for saved-state and file-write checks. `node tools/saving/browser-test.mjs` exercises browser storage and the save workflow (requires Playwright); it substitutes file pickers and uses real browser-private file handles rather than operating a native OS dialog.

Ginkgo visits occasionally while the app is idle, appearing at random panel and screen-edge positions with a random portrait or sticker. Click his small face beside **GinkgoPlot** to summon a new random image and location immediately. Use the small slider beneath his face to turn automatic visits off or on; the slider and face turn grey when visits are off. The slider stays in sync with **Ginkgo visits** under **Figure** and is remembered between launches. **Figure → Appearance and output → Show Ginkgo now** also summons him. Manual appearances work even when automatic visits are off and do not change that preference. Reduced-motion preferences turn off automatic visits and the slide animation. The build bundles all PNG artwork in `assets` so the stickers also work offline.

### Navigate and place markers

Scroll over the plot to zoom around the pointer, or use **−** and **+** above the plot. Turn on **Pan** to drag the view and turn it off to edit traces or markers again. **Reset view** shows the full figure. Navigation changes the on-screen view. Processing and exports use the limits under **Figure**.

Double-click inside the axes to add a marker. Drag a marker horizontally to change its wavelength or vertically to move its endpoints. **Markers** has settings for snapping to the nearest displayed sample wavelength and for the number of decimal places shown in wavelength labels, initially two decimal places. Older saved automatic defaults are migrated to two decimals as well. Clear the decimal field to explicitly choose automatic precision; that choice is retained in new saves. A blank marker label displays its current wavelength. Put `{wavelength}` in custom label text to include the live formatted value. Label formatting preserves the marker's exact wavelength and sampled-channel snapping.

Markers automatically shorten their displayed lines to leave room for their labels when the y-axis limits change or the view is zoomed. Automatic labels stay inside the plot. Saved endpoints are retained, so expanding the bounds restores the marker's height. Exact **Label y** positions remain fixed.

### Place labels precisely

Click a trace, label, title, or marker to select it. The selection box has Edit, Reset, and Delete icons. Spectrum traces move vertically, and their labels follow. Spectrum labels, figure and axis titles, and the CO₂ annotation can move horizontally and vertically. Selecting a spectrum also opens its settings.

Spectrum labels have a rotation handle connected to the selection box. Drag it to rotate around the center of the label. Hold Shift to snap to 15-degree increments, or enter an exact angle in **Spectra → Label position and style → Rotation (°)**.

The Reset icon restores the element's position from when its preset or project was loaded, or from when the element was added. For a spectrum label, Reset restores its rotation too. Reset keeps edited text and styling, and can be undone.

Click a spectrum label, figure or axis title, CO₂ annotation, or legend entry to edit its text, then choose **Apply**. Marker label text is edited under **Markers**. Tick values and axis lines stay fixed.

Press **Delete** or click the selection's **×** button to remove it. Deleting a spectrum removes its label too. Deleting its label independently hides the label. Use **Undo** and **Redo** beside the zoom controls, or press **Ctrl+Z** to undo and **Ctrl+Y** or **Ctrl+Shift+Z** to redo. While typing, the shortcuts edit the current field.

Drag selected elements to reposition them, or use the arrow keys after selecting. Hold Shift when using the arrow keys for a smaller step. Press **Esc** to cancel an active drag or rotation, or dismiss the text editor. When an automatic y limit would shift the frame after moving a trace, GinkgoPlot holds the limit so the trace stays where you dropped it. **Auto y** restores automatic scaling.

Expand **Label position and style** on a spectrum or marker. Enter **Label x** in microns and **Label y** in plotted reflectance units for an exact anchor. The horizontal alignment controls which side of the label sits on x, and y anchors the bottom of the label. Leave the coordinates blank to use the preset anchors. Spectrum labels follow the first plotted point including the trace's vertical offset. Marker labels follow the marker center and upper endpoint, adjusted to fit within the plot. The y padding shifts the automatic anchor by the amount entered. Each label can also have its own size, color, rotation, and visibility.

### Arrange the legend

Under **Figure → Legend**, enable the legend and choose inside placement or outside on the right. Outside placement expands the exported figure while preserving the plot's physical width. Horizontal and vertical positions are measured as percentages from the full figure's top-left corner and constrained to the chosen area. You can also drag the legend or use the keyboard arrow keys after selecting it.

Each spectrum has separate legend text and an **Include in legend** checkbox in the legend settings. Blank legend text follows the spectrum label. Click an entry on the plot to edit it directly. The project and preset formats retain legend text, placement, and position.

## Smooth spectra

Under **Plot settings → Spectra → Smooth spectra**, choose a spectrum, a source folder (including its subfolders), or all plotted spectra. Set one or two ordered mean/median passes with odd widths from 3 to 101 samples, then click **Apply smoothing**. Smoothing starts disabled. Both passes disabled removes smoothing. Windows shorten at endpoints and do not cross missing data or detector boundaries. Smoothing runs after convolution, before crop/continuum/normalization, and is retained in saves and Undo/Redo. Parameters continue to use original data.

Under **Calculate parameters**, **Export calculated parameter results to .csv** exports visible spectra with calculated parameters using their full plot labels and one column per parameter. Values use full precision; unavailable results are N/A and uncalculated cells are blank.

The default CO₂ fade interval is **1.94–2.11 µm**. Existing saved plots keep their stored settings.

## Convolve or resample spectra

At the top of **Plot settings → Spectra**, choose **Convolve to**, then select a plotted spectrum or
**All visible spectra**. Click **Convolve** (or **Resample** for CRISM/OMEGA).
The spectrum selector also follows a trace or label selected on the plot.
Each spectrum's settings have a **Convolve…** shortcut.

- **Mastcam-Z · Original (Melissa Rice)** uses the supplied IDL routine's heritage
  responses and band definitions, with credit to Melissa Rice and collaborators.
- **Mastcam-Z · Measured** uses the measured calibration responses published by
  Hayes et al. (2021). Separate left/right and Bayer responses are retained.
- **CRISM** and **OMEGA** resample onto the selected channel grids supplied for
  GinkgoPlot, preserving detector joins and excluded channels. These options
  match channel wavelengths; they do not simulate instrument spectral response.

For Mastcam-Z, choose both cameras, left, or right, and optionally include Bayer
RGB. No solar weighting is applied. **Method and credit** explains the response
definition. The measured method uses response-only centroid wavelengths.

**Replace prior spectrum** is checked by default. Uncheck it to add a derived
trace alongside the prior spectrum. New convolved spectra use a dashed line in
the prior spectrum's color, without channel dots; line style remains editable.
Their labels append `[ZCAM-convolved]`, `[OMEGA-convolved]`, or `[CRISM-convolved]`.
**Restore source spectrum**
in a derived trace's settings returns to the original data. Switching methods
always processes the original source. All changes support Undo/Redo.

Calculations use the full source spectrum before the figure's wavelength crop,
continuum removal, normalization or offsets. Both Mastcam-Z methods interpolate
across internal missing samples and detector gaps, including the gap affecting
CRISM's R6 calculation. They never extrapolate beyond the source wavelength
range. A filter is available only when its full main bandpass (FWHM) is within
that range. Weak response tails outside the range are omitted and the supported
response is renormalized. Partial-range spectra return only supported filters;
spectra wholly outside the Mastcam-Z range (such as the supplied SuperCam
spectra) cannot be convolved. An isolated supported filter appears as a short
dash. Original-data coverage and quality flags remain available in CSV exports.
CRISM/OMEGA channel resampling continues to preserve detector gaps. Hidden traces
are excluded from the batch operation.

Drafts, saved presets and editable projects retain the processing selection and
its profile version. CSV exports include channel/detector IDs, coverage, quality,
unscaled reflectance and method credit alongside the plotted values. Editable
projects now use version 2; the app continues to open version 1 projects.

Scientific definitions, source data and rebuilding instructions are in
`tools/convolution/README.md`.

## Browse and add spectra on disk

Use **Browse folders** to jump to any folder under `spectra`, or open subfolders from the results list. Search narrows the preview list within the selected folder and its descendants. **Add all spectra in this folder** adds the full folder and its subfolders in one undoable step, even with an active search. Choose **All library spectra** to return to category, project / collection, and group filters.

Under **Plot settings → Spectra**, **Clear offsets** sets every trace’s vertical offset to zero and moves its label by the same amount. **Undo** restores the previous stack.

The three main folders match the app's category filters: **laboratory spectra → Laboratory**, **spacecraft spectra → Spacecraft**, and **organism spectra → Organism**. Spectra in other folders appear under **Other**, and **All** includes every category. **Browser only** shows temporary browser imports, which also appear in their category when their source folder is known. Legacy `laboratory` and `non-laboratory` folder layouts remain recognized as Laboratory and Spacecraft. The expandable **How the library is organized** explanation and each sample's preview show how these rules apply.

The first subfolder inside a category is a **group**. Laboratory spectra use that folder name as their default plot label, with the filename below it. For example, `laboratory spectra/Mike's samples/sample.csv` is labeled `Mike's samples` and `(sample)`. Spacecraft and organism subfolders also create project / collection filters using their full names: `spacecraft spectra/Hargraves`, `spacecraft spectra/Paper3 CRISM`, and `organism spectra/Grass` all work. No `Paper N` prefix is required. Recorded source projects remain available alongside folder-derived filters. Ungrouped files remain browsable in their category.

For other categories, new spectrum names and plot labels use the recorded source's suggested sample name, then the file's `Sample Name` metadata, then the filename without its extension. A distinct filename is appended to the plot label to identify the sample. Existing presets, projects, and drafts retain their saved labels, and labels remain editable under **Spectra**.

**CO₂ fade is independent of filenames and categories.** Every newly added trace has **Apply CO₂ fade when enabled** checked. Enable **Figure → Fade residual atmospheric CO₂** to fade the selected wavelength interval on those traces. The Figure panel reports how many visible spectra are selected, and **Enable CO₂ fade for all plotted spectra** turns on fading and selects all existing traces in one undoable step. Uncheck individual traces under **Spectra** to exclude them. Existing saved projects retain explicit checkbox settings. This is a display effect; spectral parameter calculations and unscaled source reflectance are unchanged.

### Refresh the spectrum library

Click **↻ Refresh** beside **Spectrum library**. On first use, choose the **GinkgoPlot app folder** containing both `GinkgoPlot.html` and `spectra`, and allow read/write access. The browser remembers that folder when permitted. Subsequent Refresh clicks reread `spectra`, update the visible library, and save the embedded library into `GinkgoPlot.html`. No Node.js, terminal, or separate updater command is required. You can add or edit CSV, TXT, or TSV files in any spectrum subfolder and click Refresh to see them immediately.

The refresh dialog reports added, changed, removed/unreadable, and skipped files, with individual reasons and format notices. **Last refresh report**, under **Refresh and import storage**, reopens it. Invalid files do not stop valid spectra from loading. If saving the updated app fails, the previous app file and visible library remain intact. **Choose library folder…** in the same section connects a different copy of the app.

When connected, **Import → CSV or text files / Spectra folder** copies valid original files to the selected **Browse folders** location, or to `spectra/added spectra` when no folder is selected. Recognized category folders in an imported folder tree retain their structure. Import then refreshes and saves the embedded library. Identical existing files are reused; different files with the same name receive a numbered filename, with a notice, to preserve the original. These imports survive clearing browser data because both source files and the library in `GinkgoPlot.html` are on disk.

Before connecting a writable folder, Import is explicitly **browser-only**: browser data clearing can remove those samples. Save an editable project to keep the temporary samples used in that plot. Connecting a folder does not silently migrate older browser-only imports; re-import their original files while connected to add them to disk. Named browser plots and drafts remain browser storage, regardless of the spectrum library's location.

If the browser cannot write local folders, Refresh lets you select the app folder and displays the refreshed library for the session. **Download updated GinkgoPlot** then saves an HTML copy with the refreshed library; replace your old `GinkgoPlot.html` with that download to make the update permanent. The report explicitly explains this step. The original spectrum files stay on disk. The separate Windows updater command has been replaced by in-app Refresh.

### Edited or removed spectrum files

Editing or deleting a source file no longer prevents library updates. Each data version has its own content-based ID. Valid edited files appear as the current version; removed or unreadable files disappear from the live library. The app retains archived copies for existing plots and the original Paper 2 examples, with a notice when an archived copy is used. This preserves the example's original data rather than silently substituting changed values. A missing example with no available archive is disabled and reported without blocking the rest of the library. Archived copies do not appear as extra live-library samples.

The app also supports selecting or dropping individual files and using **Import → Spectra folder**. In-app imports used in a plot travel with the exported project. Import results stay available below the library filters, with the filename and reason for every skipped file or format notice. The preview also shows format notices for the selected spectrum.

Run `node tools/library/test.mjs` for library organization and saved-setting regression checks. `node tools/library/browser-test.mjs` checks category filters, laboratory folder labels, imported projects, and CO₂ fading in Edge (requires Playwright).

### Spectrum file format

Use **one sample per CSV, TSV, or TXT file**, with **one wavelength and reflectance pair per row** and at least two distinct, positive wavelengths. For example:

```csv
Wavelength (nm),Reflectance
400,0.24
500,0.31
600,0.28
```

- **Separators and encoding:** comma, tab, space, or semicolon; UTF-8 (with or without BOM) and UTF-16, including Excel's **Unicode Text** export. Semicolon-, tab-, and space-separated files can use decimal commas, e.g. `400,0;0,24`. Thousands separators are not supported.
- **Headers and column order:** a header is optional. Use `Wavelength (nm)`, `Wavelength (µm)` (also `um`), or `Wavenumber (cm^-1)` to specify the horizontal axis. Labeled reversed columns such as `Reflectance,Wavelength (nm)` are reordered with a notice. Without an axis header, wavelength is assumed to be first and reflectance second; values above 20 are interpreted as nm, otherwise µm. This inference cannot reliably identify reversed columns or wavenumbers, so add an explicit header for those files. Suspicious unlabeled ranges produce a diagnostic.
- **Wavenumbers:** a labeled cm⁻¹ column is converted using wavelength in µm = 10,000 / wavenumber. Do not leave wavenumbers unlabeled. Other axis units require conversion before import.
- **Reflectance:** fractions and percentages retain their original numeric values; no automatic division by 100. Newly added traces and **Auto-stack** use the processed reflectance ranges for spacing. Convert percentages to fractions before mixing scales if you want comparable reflectance values or parameter results.
- **Missing data:** blank reflectance, `NaN`, `null`, `NA`, `N/A`, `nodata`, `65535`, and `-9999` are treated as gaps. Other numeric values, including negative reflectance, are preserved. Replace any other instrument-specific missing-value codes with `NaN` before import. Files containing only missing reflectance are rejected.
- **VISOR exports:** metadata before the `Wavelength,Response` table is retained, including sample name, instrument, and detector support.
- **Multiple samples or transposed tables:** export each sample as a separate two-column file. Additional columns are rejected rather than silently discarded; transpose tables with wavelengths across a row before importing. The original checksum-identified Paper CRISM library files retain their historical first-two-column interpretation, with a notice about omitted columns.
- **Excel and instrument files:** `.xlsx`, `.xls`, `.asd`, and `.sed` are not read directly. Export wavelength and reflectance from Excel or the instrument software as CSV, TSV, or TXT. Changing the filename extension does not convert the file.

Refresh reports unsupported spectrum files and parsing failures individually, loads the valid files, and explains which files were skipped. Documentation, images, archives, and Windows folder-settings files are ignored. Failed app-file writes leave the previous `GinkgoPlot.html` intact.

Run `node tools/spectra/test.mjs` for the spectrum-format and updater regression checks.

## Calculate spectral parameters

Open **Plot settings → Calculate parameters**. Search by parameter name,
instrument or mineral description, and select one or more parameters. Choose
**Selected spectrum** or **All visible spectra**, then click **Calculate**.
The menu includes the 125 entries marked Y in **Spectral parameters for Mars V2.xlsx**.
The 13 entries marked N remain in the spreadsheet and are excluded from the menu.

Calculations always start from the full original spectrum, using a temporary
CRISM- or OMEGA-sampled copy as specified by the recipe. The displayed convolution,
wavelength window, continuum removal, normalization, offsets and CO₂ fade do not
change parameter values. Values retain the input's reflectance scale. No solar,
atmospheric or photometric correction is added.

Results appear in columns outside the right plot border, with parameter names
and units above them. Each value uses its spectrum's colour and initially follows
the rightmost visible point. Drag a value vertically or use **Results and diagnostics →
Label vertical adjustment** to separate overlapping labels. Selecting a result
supports vertical arrow-key movement, Reset to automatic placement and Delete.
Changing a spectrum's position, appearance or displayed processing updates label
placement without changing its calculated value. Columns expand the figure while
preserving the plot's physical width and can coexist with an outside legend.

The default is three significant figures with signed positive values. Small
values use scientific notation. Band depths remain fractions, not percentages.
Set **Significant figures** to change labels, or export full precision with
**Export → Parameter results**. The CSV includes instrument, units, availability,
recipe and profile versions, resampling/repair diagnostics and quality notes.
Parameter CSV export uses visible spectra even when their curves fall outside
the current wavelength window.

**Results and diagnostics** explains N/A results and provisional calculations.
The four guarded CRISM parameters (BDI1000VIS, BDI1000IR, VAR and R3920)
remain selectable but return N/A with the current channel profile.
Their required native channels are absent; their kernels and integration
intervals are never shortened or shifted to force a value. R440, RBR and BD530_2
use a separate calculation grid that includes the calibration-verified 429.63 nm
channel. All five blue-kernel samples must be supported by the original spectrum.
This allows continuous laboratory and organism spectra to be calculated without
altering the displayed CRISM channel selection or extrapolating truncated inputs.
Frozen OMEGA algorithm
v2 uses the exact saved detector/channel members and bounded within-detector
linear repair up to 65 nm, with no extrapolation. Experimental parameters provide
numeric values with flags, without mineral classifications or detection thresholds.
The two `ZCAM_*_ratio` entries are CRISM-channel proxies and do not use Mastcam-Z
filter response curves.

Remove an individual result in the diagnostics panel or use **Clear parameters**
to remove all results. These changes support Undo/Redo. Active selections, label
adjustments and precision survive drafts, presets and editable projects. Projects
now use format version 3; versions 1 and 2 remain readable. A saved parameter with
a different recipe version displays N/A until explicitly recalculated.

## Rebuild the app

This developer workflow requires Node.js and is only needed to rebuild the app's code, styles, or example definitions. Ordinary spectrum changes use the in-app Refresh button.

Run `node tools/build.mjs` in this folder. Examples are defined in `tools/presets.json`; their original source data is frozen in `tools/example-spectra.json.gz`. The build uses the same spectrum parser and catalog engine as in-app Refresh, and retains prior source versions. The records in `tools/spectrum-sources.json` use checksums to preserve source information and spectrum IDs across moves and renames. To copy an updated VISOR collection from its original folder structure into `spectra`, run `node tools/copy-source-spectra.mjs "path to VISOR Al spectra"` first.

`node tools/library/refresh-test.mjs` checks edits, deletions, archives, and failed writes. `node tools/library/refresh-browser-test.mjs` exercises Refresh, disk imports, persistence, error dialogs, and the download fallback in Edge with browser-private test files (requires Playwright). Actual OS folder pickers are substituted in that automated test.
