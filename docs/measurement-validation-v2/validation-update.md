<!-- Insert after Published field comparisons and before Protocol (SOP). IDs belong on the actual headings. Use the existing page H1 and navigation. -->

## Digital signal processing verification
<!-- id="digital-signal-verification" -->

Do Chrome and Firefox give the same answer when they receive the same digital samples? In our December 2026 checks, all 20 results matched between browsers at the precision shown in the exports. Each browser passed 20 checks, for 40 executions in total.

These checks bypass the microphone. **The largest difference from the sine-wave reference was 0.278 dB. That figure describes the digital calculation only.** It gives no accuracy guarantee for a room measurement.

### Frequency response

We compared the meter’s estimates with the input level plus the analytical A-weighting correction at each frequency and the 110 dB offset. The table shows absolute differences in dB. Both browsers returned the same displayed differences.

| Frequency | 44.1 kHz | 48 kHz | Allowed difference |
|---|---:|---:|---:|
| 100 Hz | 0.221 | 0.278 | 1.5 |
| 500 Hz | 0.001 | 0.002 | 1.5 |
| 1,000 Hz | 0.001 | 0.001 | 0.5 |
| 4,000 Hz | 0.000 | 0.000 | 1.5 |
| 8,000 Hz | 0.000 | 0.000 | 1.5 |

The meter estimates energy in frequency bands. A pure tone can spread across several bands when analyzed in short blocks. Our software tests allow for this approximation. A displayed 0.000 means the difference rounded to zero at three decimal places.

### Other checks

| Input | Rates in kHz | Check | Chrome | Firefox |
|---|---|---|---|---|
| Fixed-seed pink and white noise | 44.1 and 48 | Digital A-weighted energy within 1.0 dB of a separate reference implementation | Pass | Pass |
| Digital silence | 44.1 and 48 | Marked invalid | Pass | Pass |
| Near-zero startup samples | 44.1 and 48 | No reportable level | Pass | Pass |
| Startup transition | 48 | No minimum recorded during warmup | Pass | Pass |
| Two successive power levels | 48 | Energy average within 1.5 dB of reference | Pass | Pass |

For each browser we ran nine checks at each sample rate and two additional checks at 48 kHz. The two-level signal had ten equal-length blocks at each of two levels. Its energy average was 76.98 dB on the meter’s scale. [How we calculated the references](/methodology#digital-reference-checks).

[Download all 40 digital test results (CSV)](/data/validation/2026-12-dsp-verification.csv)

In the CSV, result_type distinguishes digital A-weighted levels in dBFS, estimates including the offset, and status checks. Status checks use exact labels, so numerical error and tolerance are blank. The test engine calculates differences before rounding the expected and actual columns. The exported RMS and input dBFS describe the input sample block, while Leq covers the session.

## Cross-browser microphone comparison
<!-- id="cross-browser-comparison" -->

With live audio, the readings diverged. We used the built-in Realtek microphone on one Dell computer running Windows 10 and compared it with the NIOSH Sound Level Meter app on an iPhone 12 Pro. We used the default offset of 110 and an external source for pink noise. Both browsers reported echo cancellation, automatic gain control and noise suppression disabled. These settings alone cannot establish that the signals reaching the browsers were identical.

### Before the startup warmup was added

The browsers ran separately. Each row has its own phone reading. Difference means the website average minus the phone LAeq. Positive values mean the website read higher.

| Run | Browser as reported | Sound | Phone LAeq (dBA) | Website Avg (dBA) | Difference (dB) |
|---|---|---|---|---|---|
| A1 | Chrome 157.0.0.0 | Room background | 47.8 | 58.2 | +10.4 |
| A2 | Firefox 146.0 | Room background | 48.1 | 62.8 | +14.7 |
| B1 | Chrome 157.0.0.0 | Pink noise near 60 dBA | 58.9 | 63.7 | +4.8 |
| B2 | Firefox 146.0 | Pink noise near 60 dBA | 58.2 | 68.0 | +9.8 |
| C1 | Chrome 157.0.0.0 | Pink noise near 70 dBA | 70.1 | 73.3 | +3.2 |
| C2 | Firefox 146.0 | Pink noise near 70 dBA | 69.8 | 77.0 | +7.2 |

The largest differences were in room background measurements. On this setup, a single offset chosen to match the louder pink noise would still leave a substantial gap in the quieter room. [Check your own alignment](/accuracy).

[Download six microphone comparisons (CSV)](/data/validation/2026-12-browser-comparison.csv)

### Continued capture after the warmup update
<!-- id="continuous-measurement" -->

We kept pink noise playing near 70 dBA. In each browser we started the microphone once and reset the statistics twice without stopping capture. Each row represents a fresh average. We aimed for about 30 seconds per round. The final logs show 36.011 seconds of valid audio in Firefox and 35.200 seconds in Chrome.

| Run | Browser | Round | Phone LAeq (dBA) | Website Avg (dBA) | Difference (dB) |
|---|---|---|---|---|---|
| E1 | Firefox | Initial | 70.1 | 78.8 | 8.7 |
| E2 | Firefox | First reset | 70.1 | 76.4 | 6.3 |
| E3 | Firefox | Second reset | 70.1 | 76.1 | 6.0 |
| E4 | Chrome | Initial | 70.5 | 75.1 | 4.6 |
| E5 | Chrome | First reset | 70.5 | 75.1 | 4.6 |
| E6 | Chrome | Second reset | 70.5 | 75.2 | 4.7 |

The gap between the two website readings narrowed from 3.7 to 0.9 dB. The final readings were still 6.0 dB and 4.7 dB above their respective phone readings. **Agreement between browsers does not establish absolute accuracy.**

Elapsed time and resets changed together. We cannot tell whether resetting caused the change or whether the input settled over time. The later logs also report a different Firefox version (162.0, compared with 146.0 earlier). These sessions cannot isolate the effect of a software change. We have no evidence that a fixed correction for all Firefox users would work.

[Download the six continuous-capture rounds (CSV)](/data/validation/2026-12-continuous-measurement.csv)

## Microphone startup stability
<!-- id="startup-stability" -->

An early Firefox session showed a minimum of −97.6 dB even though its average was 60.4 dBA. Filtering values outside the display range still allowed an 8.2 dB transition into the minimum in a later run. We then separated microphone initialization from the measurement period.

| Firefox observation | Displayed minimum (dB) |
|---|---:|
| Original session | −97.6 |
| Range filter only | 8.2 |
| Warmup run 1 | 59.5 |
| Warmup run 2 | 59.9 |
| Warmup run 3 | 60.0 |

In run 1, diagnostics captured a −97.85 dB estimate during the first 341.3 ms. Three unusual blocks occurred during initialization. Formal measurement began with block nine, and the displayed minimum was 59.5 dB. The two earlier observations came from different sessions. These numbers illustrate which samples entered the minimum, not how accurately the room level was measured. A longer startup transient could still affect a reading.

[Download the five startup observations (CSV)](/data/validation/2026-12-startup-stability.csv)

### How to read the field data

We used the displayed values to calculate differences. CSV columns marked diagnostic retain extra precision when available. Blank fields mean unavailable or inapplicable. The phone was a comparison device. Microphone placement, device processing and the room can all affect the result. The field observations came from one computer and do not constitute a certification or an endorsement by NIOSH. They are separate from the repeatability protocol below.
