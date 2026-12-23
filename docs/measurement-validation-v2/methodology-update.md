<!-- Within Online Sound Meter, before Hearing Test -->

### Microphone initialization

When a new microphone stream starts, we let it settle for about 300 milliseconds. We count whole audio blocks. At 48 kHz with 2,048 samples per block, eight blocks take about 341 milliseconds. We exclude those blocks from measured time, Leq, minimum and maximum, then clear the smoothing history before recording measurements. A transient that lasts longer can still affect the result.

Reset starts a fresh set of statistics while the microphone stays open. If initialization is still underway, Reset lets it finish. Reset does not calibrate the microphone.

### How we verify the calculations
<!-- id="digital-reference-checks" -->

We feed repeatable digital samples directly into the calculation, bypassing the microphone. Each regular test uses 12 blocks of 2,048 samples at either 44.1 or 48 kHz. For sine waves, the nominal RMS amplitude is 0.01 of full scale. We add the analytical A-weighting correction at the tone frequency and the 110 dB test offset to the input level in dBFS.

For pink and white noise we use a fixed seed (123456789). A separate calculation in the same project uses a Blackman window and a Fourier transform to estimate A-weighted energy. These internal checks cannot establish the microphone’s sensitivity.

Two additional checks run at 48 kHz. One verifies that initialization samples stay out of the minimum. The other uses ten blocks at a nominal 40 dB followed by ten at 80 dB. Averaging their energies and converting back to decibels gives 76.98 dB on this scale.

[See the digital results](/validation#digital-signal-verification) · [See the startup observations](/validation#startup-stability)
