<!-- Replace only the body of the existing Online Sound Meter section. Keep all other tools, privacy section and links. -->
### How microphone audio reaches the meter

The browser supplies digital microphone samples through the Web Audio API. We request capture with automatic gain control, echo cancellation and noise suppression disabled. Support varies. If the requested settings are unavailable, capture may fall back to browser defaults. Hardware and operating system processing can still affect the signal.

### From audio samples to Avg (Leq)

We estimate the mean square of the audio samples and use their frequency spectrum to estimate an A-weighting correction. Applying the ratio of weighted to unweighted spectral power gives an estimate of A-weighted digital power for each valid block. This browser implementation approximates frequency weighting.

For a session with valid audio, the calculation can be summarized as

**Estimated LAeq = 10 log₁₀[Σ(Pᵢ × Δtᵢ) / ΣΔtᵢ] + C**

Pᵢ is the estimated A-weighted digital power of a valid block. Δtᵢ is its duration in seconds. C converts the digital level to an estimated sound level using the default or user alignment. The default offset of 110 dB was selected empirically. It is not a microphone sensitivity specification. [How to check alignment](/accuracy).

### Live display and incomplete audio

The display smooths short-term power. The session average accumulates energy over valid audio time independently of the displayed numbers. Missing audio contributes neither a zero reading nor valid measurement time. If sound occurs during a gap, the meter cannot reconstruct it.

Reset begins a fresh set of statistics without changing alignment. A change of alignment during measurement separates the next round from earlier readings. [See field results and the repeatability protocol](/validation).
