# English blog evidence and publication notes

Editorial revision 2026-12-29. This is not a test date. Both drafts use the RealTimeSoundMeter team byline. Add datePublished to each Article on first public release using that actual date, and synchronize the visible publication date and list cards then. Preserve the Dell article publication and test date of December 22. No production release is part of this change.

## Microphone input volume

Use EVIDENCE.md and observations.csv F2-A through F2-F only. These are separate historical Firefox 162.0 runs with Windows 11, Intel Smart Sound Technology microphone array, enhancements off, processing_off requested, offset 110, external pink noise and the iPhone NIOSH app. Exclude cumulative snapshots and the Chrome H series. Input positions 54, 75, 85, 90, 95, 100 map to valid seconds 42.368, 37.803, 36.608, 32.811, 45.269, 34.731. Use web_avg minus niosh_laeq, each at recorded precision. Browser span 81.5 − 51.8 = 29.7. Phone span 65.0 − 64.5 = 0.5. The SVG maps x = 88 + 12.7 × (input − 54), y = 505 − 9 × (level − 45). Connecting lines do not represent additional measurements.

## Troubleshooting

D5 is a manual observation without synchronized speech events. D3, E3-B, F1-A and F1-B below_counter / frames are 631/730, 0/1288, 647/805 and 0/780. E1 snapshots overlap and E2 capture modes differ. No speech detection or browser defect inferred. See QA.md for J1/J3/J4. Display coverage measures time, not historical frame counts. J3 included speech and 49.024 seconds below range. J1 and J4 differ by 0.5 dB under different conditions. Historical D/E/F/J observations use 110. The signal path is conceptual. Microsoft, MDN and CDC links explain controls and the comparison app, not our observations.

## Follow-up

See data/validation/2026-12-field-comparison.csv (Dell, background +6.6) and DEFAULT_ACCURACY_REVIEW.md (N1, 34.7 vs 39.3 at test offset 120). Neither is a matched replication. The default is now 120. No independent device holdout, laboratory calibration, universal setting or endorsement. No simulated readings appear in the articles.
