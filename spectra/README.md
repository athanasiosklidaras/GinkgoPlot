# Spectrum files

Open a mineral, project, or instrument folder to browse its original spectrum files.

- **laboratory spectra** contains reference minerals grouped by mineral name. All individual laboratory kaolinite spectra, including the pure reference from the mixture series, are in `laboratory spectra/kaolinite`.
- **spacecraft spectra** contains CRISM type spectra, project-specific CRISM observations, and SuperCam spectra.
- **organism spectra** contains biological samples grouped by collection or source.

These folders match the **Laboratory**, **Spacecraft**, and **Organism** filters. Other folders appear under **Other**. Subfolders are groups; spacecraft and organism subfolders also become project / collection filters regardless of their names. Recorded source projects remain available. The app explains these rules under **How the library is organized** and in the selected sample's preview.

Laboratory plot labels use the group folder name, with the filename below it. Other new labels use sample metadata or filenames. CO₂ fading is selected by default for every new trace, regardless of its filename; control it under **Figure** and each trace's **Spectra** settings. Existing saved labels and explicit fade selections are preserved.

Spectra shared by Paper 2 and VISOR Al spectra are available under both project filters in GinkgoPlot.

To add spectra, paste CSV, TXT, or TSV files into `laboratory spectra/<group>`, `spacecraft spectra/<project or instrument>`, or `organism spectra/<collection or source>`, then click **↻ Refresh** inside GinkgoPlot. First choose the parent GinkgoPlot app folder containing both `GinkgoPlot.html` and `spectra`, and allow read/write access. Refresh saves the library into the HTML app and reports any errors. No Node.js or command file is required on Windows or macOS.

Once connected, Import also copies valid original files onto disk and refreshes the app. Before connecting, imports are clearly marked **Browser only** and can be lost if browser data is cleared. Browsers without folder write support can download an updated `GinkgoPlot.html` after Refresh; replace the old copy to keep that update.

Editing or deleting an example's source no longer stops library updates. Removed or changed versions are archived for existing plots and examples, while the current library shows valid files on disk. The refresh report explains skipped files and archived sources.

Use one sample per file: wavelength and reflectance in two columns, one pair per row. Comma, tab, space, and semicolon separators are supported, including decimal commas with semicolon/tab/space separators and Excel Unicode Text (UTF-16). Add a header such as `Wavelength (nm),Reflectance` or `Wavenumber (cm^-1),Reflectance` to specify units. Percent reflectance retains its original values. Blank/NaN reflectance and the no-data codes 65535 and -9999 become gaps.

Export spreadsheets and instrument formats (`.xlsx`, `.asd`, `.sed`, etc.) as two-column text first. Split multi-sample tables into separate files and transpose horizontal tables. The in-app refresh report explains why files were skipped. See **Spectrum file format** in the main README for examples and full details.
