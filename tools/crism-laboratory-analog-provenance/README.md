# CRISM laboratory analog reference spectra

Downloaded and prepared 2026-11-18. This collection contains 35 CSVs covering 29 of the 31 laboratory analog references in the MRO CRISM Type Spectra Library.

## Folder organization

Reorganized 2026-11-18. The spectra now live directly in mineral/phase folders under spectra/laboratory spectra. The former CRISM laboratory analogs folder has been removed. Existing mineral folders were reused where appropriate; CSV contents and filenames were preserved.

This index, manifest.json, and source_downloads are retained together in tools/crism-laboratory-analog-provenance. Paths in the manifest are relative to the GinkgoPlot workspace root; the source_archive paths remain relative to this documentation directory.

- Illite + muscovite follows the requested combined CRISM category. The LAIL02 laboratory metadata identify illite (Source Clay IMt-2), so the folder name should not be taken as evidence of a mixture.
- Prehnite + zeolite preserves both source labels without asserting a confirmed mixture.
- Hydrated silica retains the broad source identification; a specific polymorph was not assumed.
- NBPP22 is placed in Diopside and LALZ01 in Lizardite based on their explicit laboratory metadata. LAPP47B is placed in Orthopyroxene (its metadata also call it bronzite).
- 799F366 is placed in Epsomite based on the source description MgSO4-7H2O. Formula reference: https://pubs.usgs.gov/of/2003/ofr-03-395/DESCRIPT/M/epsomite_gds149.html

## Format and selection

- Each CSV follows the supplied VISOR example: two-column key/value metadata followed by Wavelength,Response. Wavelengths are in nanometers and responses are dimensionless reflectance.
- 34 spectra are fresh exports from VISOR. The original 18 VISOR metadata fields and every wavelength/response string were retained, with CRISM-reference and source provenance added.
- The GDS136 water-ice spectrum at 77 K was downloaded directly from USGS and converted to the same metadata structure. Its wavelength values were multiplied by 1000 exactly; its responses were copied without rounding.
- No smoothing, normalization, resampling, stitching, or reflectance scaling was applied. Existing stitched RELAB spectra are used as supplied by VISOR.
- RELAB entries match the exact spectrum ID and RELAB origin. This excludes similarly named Winnipeg copies.
- CRISM gives a sample ID rather than a measurement record for the USGS analogs. All matching VISOR measurement records for each named sample are included separately, explaining why there are more files than analog references. These may represent different instrument ranges or preparations; no single record is claimed to reproduce an unspecified CRISM figure.
- Native wavelength ranges are retained, including mid/far-infrared data. Some spectra cover only part of the CRISM wavelength range.
- Unknown metadata stay blank or retain the source value Unknown. Date Added to VISOR is blank for the USGS-direct water-ice file, which has a separate download date.
- The original USGS water-ice file contains a third standard-deviation column; it is preserved in source_downloads but not in the requested two-column plotting CSV.
- Existing laboratory spectra and spacecraft spectra were not overwritten.

## Reference-to-file index

| CRISM phase | Laboratory analog reference | CSV files |
| --- | --- | --- |
| ALUNITE | Alunite F1CC08B | [alunite_F1CC08B_18258.csv](../../spectra/laboratory%20spectra/alunite/alunite_F1CC08B_18258.csv) |
| AL_SMECTITE | Montmorillonite LAMO02 | [al_smectite_LAMO02_33898.csv](../../spectra/laboratory%20spectra/montmorillonite/al_smectite_LAMO02_33898.csv) |
| ANALCIME | Analcime GDS1 | [analcime_Analcime_gds1.1930_12263.csv](../../spectra/laboratory%20spectra/Analcime/analcime_Analcime_gds1.1930_12263.csv)<br>[analcime_Analcime_gds1.1942_14682.csv](../../spectra/laboratory%20spectra/Analcime/analcime_Analcime_gds1.1942_14682.csv) |
| BASSANITE | Bassanite GDS145 | [bassanite_Bassanite_gds145.3422_15326.csv](../../spectra/laboratory%20spectra/Bassanite/bassanite_Bassanite_gds145.3422_15326.csv)<br>[bassanite_Bassanite_gds145.3433_15631.csv](../../spectra/laboratory%20spectra/Bassanite/bassanite_Bassanite_gds145.3433_15631.csv) |
| CHLORIDE | Halite HS433 | [chloride_Halite_hs433.8876_13510.csv](../../spectra/laboratory%20spectra/Halite/chloride_Halite_hs433.8876_13510.csv)<br>[chloride_Halite_hs433.8863_14391.csv](../../spectra/laboratory%20spectra/Halite/chloride_Halite_hs433.8863_14391.csv) |
| CHLORITE | Chlorite LACL14 | [chlorite_LACL14_18888.csv](../../spectra/laboratory%20spectra/Chlorite/chlorite_LACL14_18888.csv) |
| CO2_ICE | CO2 Ice (2mm) | **Unresolved; see below** |
| EPIDOTE | Epidote GDS26 | [epidote_Epidote_gds26.7546_11745.csv](../../spectra/laboratory%20spectra/Epidote/epidote_Epidote_gds26.7546_11745.csv)<br>[epidote_Epidote_gds26.7560_11847.csv](../../spectra/laboratory%20spectra/Epidote/epidote_Epidote_gds26.7560_11847.csv) |
| FE_CA_CARBONATE | Calcite CAGR01 | [fe_ca_carbonate_CAGR01_21425.csv](../../spectra/laboratory%20spectra/calcite/fe_ca_carbonate_CAGR01_21425.csv) |
| FE_OLIVINE | Fayalite LAPO05 | [fe_olivine_LAPO05_41149.csv](../../spectra/laboratory%20spectra/Fayalite/fe_olivine_LAPO05_41149.csv) |
| FE_SMECTITE | Nontronite NCJB26 | [fe_smectite_NCJB26_22701.csv](../../spectra/laboratory%20spectra/nontronite/fe_smectite_NCJB26_22701.csv) |
| GYPSUM | Gypsum LASF41A | [gypsum_LASF41A_44472.csv](../../spectra/laboratory%20spectra/Gypsum/gypsum_LASF41A_44472.csv) |
| H2O_ICE | H2O-Ice GDS136 77K | [h2o_ice_GDS136_77K_splib05a_r9212.csv](../../spectra/laboratory%20spectra/Water%20ice/h2o_ice_GDS136_77K_splib05a_r9212.csv) |
| HCP | Pyroxene NBPP22 | [hcp_NBPP22_41348.csv](../../spectra/laboratory%20spectra/Diopside/hcp_NBPP22_41348.csv) |
| HEMATITE | Hematite GDS27 | [hematite_Hematite_gds27.9282_14206.csv](../../spectra/laboratory%20spectra/hematite/hematite_Hematite_gds27.9282_14206.csv) |
| HYDRATED_SILICA | Hydrated Si BKR1JB329C | [hydrated_silica_BKR1JB329C_24279.csv](../../spectra/laboratory%20spectra/Hydrated%20silica/hydrated_silica_BKR1JB329C_24279.csv) |
| HYDROX_FE_SULF | Ferric Hydroxysulfate | **Unresolved; see below** |
| ILLITE_MUSCOVITE | Illite LAIL02 | [illite_muscovite_LAIL02_22179.csv](../../spectra/laboratory%20spectra/Illite%20%2B%20muscovite/illite_muscovite_LAIL02_22179.csv) |
| JAROSITE | Jarosite LASF21A | [jarosite_LASF21A_44452.csv](../../spectra/laboratory%20spectra/jarosite/jarosite_LASF21A_44452.csv) |
| KAOLINITE | Kaolinite LAKA04 | [kaolinite_LAKA04_28499.csv](../../spectra/laboratory%20spectra/kaolinite/kaolinite_LAKA04_28499.csv) |
| LCP | Orthopyroxene LAPP47B | [lcp_LAPP47B_41447.csv](../../spectra/laboratory%20spectra/Orthopyroxene/lcp_LAPP47B_41447.csv) |
| MARGARITE | Margarite GDS106 | [margarite_Margarite_gds106.13356_11757.csv](../../spectra/laboratory%20spectra/Margarite/margarite_Margarite_gds106.13356_11757.csv)<br>[margarite_Margarite_gds106.13344_12198.csv](../../spectra/laboratory%20spectra/Margarite/margarite_Margarite_gds106.13344_12198.csv) |
| MG_CARBONATE | Magnesite F1CC06B | [mg_carbonate_F1CC06B_18256.csv](../../spectra/laboratory%20spectra/magnesite/mg_carbonate_F1CC06B_18256.csv) |
| MG_OLIVINE | Forsterite LASC02 | [mg_olivine_LASC02_44218.csv](../../spectra/laboratory%20spectra/forsterite/mg_olivine_LASC02_44218.csv) |
| MG_SMECTITE | Saponite LASA58 | [mg_smectite_LASA58_43861.csv](../../spectra/laboratory%20spectra/saponite/mg_smectite_LASA58_43861.csv) |
| MONO_HYD_SULF | Kieserite F1CC15 | [mono_hyd_sulf_F1CC15_18264.csv](../../spectra/laboratory%20spectra/Kieserite/mono_hyd_sulf_F1CC15_18264.csv) |
| PLAGIOCLASE | Plagioclase NCLS04 | [plagioclase_NCLS04_31004.csv](../../spectra/laboratory%20spectra/Plagioclase/plagioclase_NCLS04_31004.csv) |
| POLY_HYD_SULF | Magnesium Sulfate 799F366 | [poly_hyd_sulf_799F366_22849.csv](../../spectra/laboratory%20spectra/Epsomite/poly_hyd_sulf_799F366_22849.csv) |
| PREHNITE | Zeolite/Prehnite LAZE03 | [prehnite_LAZE03_48882.csv](../../spectra/laboratory%20spectra/Prehnite%20%2B%20zeolite/prehnite_LAZE03_48882.csv) |
| SERPENTINE | Serpentine LALZ01 | [serpentine_LALZ01_32056.csv](../../spectra/laboratory%20spectra/Lizardite/serpentine_LALZ01_32056.csv) |
| TALC | Talc GDS23 | [talc_Talc_gds23.21511_13419.csv](../../spectra/laboratory%20spectra/Talc/talc_Talc_gds23.21511_13419.csv)<br>[talc_Talc_gds23.21499_13625.csv](../../spectra/laboratory%20spectra/Talc/talc_Talc_gds23.21499_13625.csv) |

## Exact references not obtained

### CO2_ICE: CO2 Ice (2mm)

No downloadable numerical file for this exact 2 mm reference was located. The citation reports absorption/transmission measurements; a reflectance spectrum cannot be reconstructed from the citation alone. A different CO2-ice measurement found in VISOR was not substituted.

Reference: Hansen (1997), Spectral absorption of solid CO2 from the ultraviolet to the far-infrared. https://doi.org/10.1016/S0273-1177(97)00820-X

### HYDROX_FE_SULF: Ferric Hydroxysulfate

The CRISM label provides a publication but no sample/spectrum identifier or numerical-data URL. No exact numerical laboratory spectrum was located. Later ferric-hydroxysulfate measurements are available but were not substituted for the 2010 reference.

Reference: Lichtenberg et al. (2010), Stratigraphy of hydrated sulfates in the sedimentary deposits of Aram Chaos, Mars. https://doi.org/10.1029/2009JE003353

These two references remain missing; this collection is not a complete 31-reference set. No spectra were digitized from figures or generated from optical constants.

## Data inventory

| File | Points | Minimum wavelength (nm) | Maximum wavelength (nm) |
| --- | ---: | ---: | ---: |
| alunite_F1CC08B_18258.csv | 2629 | 300.0 | 25920.7 |
| al_smectite_LAMO02_33898.csv | 2283 | 300.0 | 25920.7 |
| analcime_Analcime_gds1.1930_12263.csv | 478 | 221.1 | 2976.0 |
| analcime_Analcime_gds1.1942_14682.csv | 3708 | 1389.48 | 216006.0 |
| bassanite_Bassanite_gds145.3422_15326.csv | 478 | 221.1 | 2976.0 |
| bassanite_Bassanite_gds145.3433_15631.csv | 3380 | 1523.41 | 216006.0 |
| chloride_Halite_hs433.8876_13510.csv | 2751 | 1868.84 | 216006.0 |
| chloride_Halite_hs433.8863_14391.csv | 478 | 221.1 | 2976.0 |
| chlorite_LACL14_18888.csv | 2314 | 300.0 | 25920.7 |
| epidote_Epidote_gds26.7546_11745.csv | 478 | 221.1 | 2976.0 |
| epidote_Epidote_gds26.7560_11847.csv | 478 | 221.1 | 2976.0 |
| fe_ca_carbonate_CAGR01_21425.csv | 2059 | 300.0 | 25920.7 |
| fe_olivine_LAPO05_41149.csv | 2314 | 300.0 | 25920.7 |
| fe_smectite_NCJB26_22701.csv | 3072 | 300.0 | 25920.7 |
| gypsum_LASF41A_44472.csv | 2283 | 300.0 | 25920.7 |
| hcp_NBPP22_41348.csv | 2289 | 300.0 | 25920.7 |
| hematite_Hematite_gds27.9282_14206.csv | 474 | 248.1 | 2976.0 |
| hydrated_silica_BKR1JB329C_24279.csv | 5579 | 300.0 | 28648.0 |
| illite_muscovite_LAIL02_22179.csv | 2299 | 300.0 | 25920.7 |
| jarosite_LASF21A_44452.csv | 2299 | 300.0 | 25920.7 |
| kaolinite_LAKA04_28499.csv | 2283 | 300.0 | 25920.7 |
| lcp_LAPP47B_41447.csv | 2367 | 300.0 | 25920.7 |
| margarite_Margarite_gds106.13356_11757.csv | 3508 | 1389.48 | 24923.8 |
| margarite_Margarite_gds106.13344_12198.csv | 479 | 213.1 | 2976.0 |
| mg_carbonate_F1CC06B_18256.csv | 2511 | 300.0 | 25920.7 |
| mg_olivine_LASC02_44218.csv | 2296 | 300.0 | 25920.7 |
| mg_smectite_LASA58_43861.csv | 2283 | 300.0 | 25920.7 |
| mono_hyd_sulf_F1CC15_18264.csv | 2343 | 300.0 | 25920.7 |
| plagioclase_NCLS04_31004.csv | 2314 | 300.0 | 25920.7 |
| poly_hyd_sulf_799F366_22849.csv | 2950 | 300.0 | 24923.7 |
| prehnite_LAZE03_48882.csv | 2283 | 300.0 | 25920.7 |
| serpentine_LALZ01_32056.csv | 2314 | 300.0 | 25920.7 |
| talc_Talc_gds23.21511_13419.csv | 3759 | 1370.74 | 216006.0 |
| talc_Talc_gds23.21499_13625.csv | 474 | 221.1 | 2976.0 |
| h2o_ice_GDS136_77K_splib05a_r9212.csv | 239 | 859.0 | 2976.0 |

Total: 74526 samples in 35 CSV files. Machine-readable source URLs, checksums, original identifiers, and unresolved-reference details are in manifest.json.

Raw downloads are retained in source_downloads: the VISOR export ZIP, the original water-ice ASCII file (including uncertainties), and the USGS sample documentation. ZIP contents are not loaded separately by GinkgoPlot.

## Sources and attribution

- VISOR: https://westernreflectancelab.com/visor/ . Please acknowledge VISOR and the original spectral data providers, as described at https://westernreflectancelab.com/visor/about/ .
- RELAB: https://sites.brown.edu/relab/relab-spectral-database/ . Use of RELAB spectra in research should acknowledge the original investigator(s) and the NASA RELAB facility at Brown University. Original investigator names are not supplied by these VISOR exports; check the original RELAB sample records when preparing publication acknowledgments.
- USGS Digital Spectral Library splib05a: Clark et al. (2003), USGS Open-File Report 03-395. https://pubs.usgs.gov/of/2003/ofr-03-395/ .
- MICA reference assignments: Viviano-Beck et al. (2014), doi:10.1002/2014JE004627; MRO-M-CRISM-4-TYPESPEC-V1.0. https://crismtypespectra.rsl.wustl.edu/ .

## RELAB copyright and permission notice

The following notice is reproduced from the RELAB spectral database page. It accompanies RELAB data in this collection; each RELAB CSV also contains the copyright notice and rights URL.

Copyright 2014, Brown University, Providence, RI.; All Rights Reserved

Permission to use, copy, modify, and distribute any of these data and their documentation for any purpose other than its incorporation into a commercial product is hereby granted without fee, provided that the above copyright notice appear in all copies and that both that copyright notice and this permission notice appear in supporting documentation, and that the name of Brown University not be used in advertising or publicity pertaining to distribution of the data without specific, written prior permission.

BROWN UNIVERSITY DISCLAIMS ALL WARRANTIES WITH REGARD TO THESE DATA, INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR ANY PARTICULAR PURPOSE. IN NO EVENT SHALL BROWN UNIVERSITY BE LIABLE FOR ANY SPECIAL, INDIRECT OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THESE DATA.
