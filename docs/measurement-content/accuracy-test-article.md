# How close were our online decibel meter readings to the NIOSH app?

By the RealTimeSoundMeter team · Tested December 22, 2026

During a minute of conversation, our browser meter read 64.6 dBA and the NIOSH Sound Level Meter app read 65.3 dBA. When we measured the room background, the gap widened to 6.6 dB. What explains the difference? Our setup gives us a useful comparison, but it also leaves an important question open. The microphones were about a meter apart, so they could have picked up different sound levels.

## Why we tested music on the measuring computer

A reader listening to a singer described a frustrating problem. Their phone showed levels around 50–65 dB while the browser reading repeatedly dropped to zero and jumped to about 80 dB. A single average could hide those swings. We decided to look at both the session average and the behavior of the live display.

Early tests gave us another reason to examine the audio processing. During one pink noise run the phone showed 70.2 dBA and the earlier website showed 55.7 dB. We used these early observations to investigate the meter. The measurement method changed during development, so comparing those numbers directly with the final results would give a misleading impression of the improvement.

## What we changed before the final comparison

The browser now requests that echo cancellation, automatic gain control and noise suppression be switched off where supported. These features can change the signal that reaches the meter. Device hardware and drivers may still process the audio.

We revised the A-weighting calculation, changed the session average to accumulate sound energy over valid audio time and separated missing audio from measured sound. We also added a reset control so earlier sounds can be cleared before starting a new comparison. [Read how the meter works](/methodology).

We used earlier comparisons on this same Dell computer to choose the default offset of 110 for the release candidate. This gives the computer a role in both tuning and evaluation. An independent test on another computer could give quite different results.

## How we compared the readings

On December 22, 2026, we tested a local Phase 4B build in 64-bit Chrome 157.0.8103.79 on a Dell computer running Windows 10. We compared the computer’s built-in microphone with the built-in microphone of an iPhone 12 Pro running the NIOSH Sound Level Meter app.

An Android phone played the external music and the pink noise audio file. The Dell played the song with female vocals. The approximately one-meter distance was between the two microphones. We did not record exact distances from each sound source.

We compared the app’s LAeq with the website’s Avg (Leq), an estimate of the A-weighted equivalent sound level over each session. These are session readings. A live number seen in the middle of a song may be quite different.

## Six comparisons on one setup

Each row represents one run. A positive difference means the website read higher. The two level columns are in dBA.

| Sound | Seconds | NIOSH LAeq | Website Avg (Leq) | Difference (dB) |
|---|---:|---:|---:|---:|
| Room background | 60 | 50.7 | 57.3 | +6.6 |
| Normal conversation | 60 | 65.3 | 64.6 | -0.7 |
| Music from an Android phone | 60 | 76.3 | 75.1 | -1.2 |
| Female vocals played on the Dell computer | 60 | 72.6 | 70.0 | -2.6 |
| Pink noise near 60 dBA | 30 | 60.9 | 63.2 | +2.3 |
| Pink noise near 70 dBA | 30 | 69.5 | 70.7 | +1.2 |

Five of the six readings were within 3 dB of the phone reading. The mean absolute difference was 2.43 dB. To reproduce it, add the six differences without their signs and divide 14.6 by six. Each scenario counts equally, including the two shorter pink noise runs.

We observed no abnormal jumps during these five minutes. This was a visual observation. The test did not include a continuous recording of both displays.

[Download the six readings](/data/validation/2026-12-field-comparison.csv) · [Download the equipment details](/data/validation/2026-12-device-information.csv)

## What stood out

### Music played on the Dell

The website read 2.6 dB lower than the phone during the song. The phone’s session level of 72.6 dBA was above the range the reader reported. The reader also used Windows 11. We have yet to establish whether the original behavior is resolved on that setup at lower playback levels.

### Pink noise at two volumes

The phone reading rose by 8.6 dB between runs. The website reading rose by 7.5 dB. Both followed the change in volume, though the size of the change differed by 1.1 dB. The labels 60 and 70 describe approximate targets. The phone readings show the levels actually observed.

### Room background

The website read 6.6 dB higher in the quietest scene. A nearby computer fan, microphone self-noise, input gain or a difference in position could contribute. We cannot tell which mattered most. Applying a blanket 6.6 dB correction would also shift the conversation reading, which already agreed within 0.7 dB.

## What can you conclude about your own microphone?

These results describe agreement between two devices in one room. The phone served as a comparison device. We did not measure the true sound pressure level with a calibrated laboratory instrument. A difference between the readings can include the effects of both microphones and their locations.

With one final run per scene we cannot estimate repeatability or give an accuracy range for other devices. This field comparison covers a smaller set of checks than our [full validation protocol](/validation). It provides no certification or endorsement from NIOSH. Use appropriate calibrated equipment for decisions that require verified sound levels.

## Try a comparison on your own device

Place the two microphone openings close together at the same height without blocking either one. Start with steady sound from a separate speaker. Keep its volume and position fixed. Reset both sessions and compare the same 60 seconds of audio. Repeat three times and note how much the averages vary before adjusting anything.

If the gap stays consistent, follow our [alignment guide](/accuracy) and check a second volume. If the gap changes substantially, a single adjustment may only help at one level. For music playback issues, also watch for sudden drops and tell us which device played the sound.

[Open the sound meter](/) · [Share a comparison](/contact)
