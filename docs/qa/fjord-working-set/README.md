# Fjord Play working set

The benchmark opens the production `/fjord-play` route in a fresh Chromium process, starts a new arrival with campaign seed 42, chooses **Explore on my own**, and starts the clock. It samples browser processes from the initial page through loading and 30 seconds of running gameplay. The report checks that the clock advanced and records the resident and livestock counts, page exceptions and HTTP errors.

## Baseline

The unmodified production build came from clean commit `6d33be0606ec3f9299e7f988024ff6469570a4a5`, build ID `local-0dc1ff32f2de9f68ce1e`. Chromium 156.0.8078.79 ran on Linux with an AMD EPYC 9V74 CPU, a four-CPU cgroup quota and software WebGL. The normal-motion run includes the entire automatic camera arrival. [Baseline samples and build metadata](baseline.json.gz)

## Verified game package before automatic audio activation

The benchmark served the extracted 103,412,580-byte ZIP, SHA-256 `664122ff2e820788eca33293995403e9e4d5d39bcfbabfc5c7c583c9d5d1d976`, build ID `local-f11219abdb9c5b359d6d`. The original game packaged with the same ZIP encoder measured 282,590,539 bytes. Both runs played the complete camera arrival with ten residents and three livestock. The baseline clock advanced from tick 500 to 626 and the release from tick 500 to 628. Both completed without page exceptions or HTTP errors. Sound was off in both measurements. [Release samples and build metadata](release.json.gz)

| Measurement | Baseline | Release | Change |
| --- | ---: | ---: | ---: |
| Peak PSS, whole session (MiB) | 2,064.54 | 1,028.11 | −50.20% |
| Peak PSS, running (MiB) | 1,974.97 | 979.82 | −50.39% |
| Peak RssAnon, whole session (MiB) | 1,965.18 | 930.56 | −52.65% |
| Peak sum of RSS, whole session (MiB) | 2,280.30 | 1,243.34 | −45.47% |
| CPU, all processes (% of one CPU) | 302.96 | 320.34 | +5.74% |
| CPU, renderer processes (% of one CPU) | 21.01 | 25.50 | +21.34% |
| Animation callbacks per second | 0.40 | 0.80 | +99.91% |
| CPU milliseconds per animation callback | 7,580.83 | 4,009.58 | −47.11% |
| Time from first browser sample to running (s) | 237.55 | 32.73 | −86.22% |

The 50% whole-session PSS target is 1,032.27 MiB for this baseline. Both builds reached their peak during startup. The running measurement spans one 30-second period per build. SwiftShader used 281.28% of one CPU in the baseline and 294.11% in the release. Physical GPU behavior and power draw were outside this test.

## Campaign start with sound enabled

The same seed and camera ran with sound active in both builds. The baseline used a saved unmuted preference. The Alpha 0.2 game opened a fresh player profile and activated the mixer on **New game**. Each build played wind, waves, a gull and a cow, advanced the clock, and finished with ten residents, three livestock and zero page or HTTP errors. [Baseline samples](sound-baseline.json.gz) · [Alpha 0.2 samples](sound-alpha.json.gz)

| Measurement | Baseline | Alpha 0.2 | Change |
| --- | ---: | ---: | ---: |
| Peak PSS, whole session (MiB) | 2,042.12 | 1,070.87 | −47.56% |
| Peak PSS, running (MiB) | 2,010.74 | 1,070.87 | −46.74% |
| CPU milliseconds per animation callback | 7,778.00 | 3,565.45 | −54.16% |
| Time from first browser sample to running (s) | 206.53 | 26.22 | −87.30% |

This single sound-enabled comparison reached a whole-session peak 49.81 MiB above the 50% target. The measured game ZIP contains 103,413,014 bytes, with SHA-256 `d5a65e10e5b7a14fc9a65986f27cab1107512a6d597837b8f6a4defb122a73ee`. Its build ID is `local-005acd67334209b00918` from clean commit `e2a88be2f2c9e4cf4ff2a48cfd585bd24b4dbd11`.

## Reproduction on Linux

Use the same Chromium binary, display size, motion preference and machine for both builds. Install Playwright Core as QA tooling outside the game package if it is unavailable in the checkout. For each build, point the benchmark at the directory containing the built `index.html`. Extract the release ZIP before testing it.

```sh
PILLAGERS_CHROMIUM=/usr/bin/chromium \
PILLAGERS_PLAYWRIGHT_MODULE=/absolute/path/to/node_modules/playwright-core \
node scripts/qa/measure-fjord-working-set.mjs /path/to/extracted/build /tmp/fjord-measurement.json
```

The runner starts an ephemeral loopback server and a browser with an 800 × 540 viewport, device scale factor 1, SwiftShader WebGL and the normal motion preference. The game selects its existing default Low graphics settings. The optional `PILLAGERS_REDUCED_MOTION=reduce` reproduces the reduced-motion diagnostic runs. The runner writes process samples and a screenshot beside the specified JSON report.

The default run opens a fresh player profile and records the mixer's state, downloaded bytes and cues played. Set `PILLAGERS_SOUND=on` to compare builds with sound enabled in both, or `PILLAGERS_SOUND=mute` to reproduce the silent scenario. These overrides set the same saved preference as the player's sound controls.

## Interpreting the measurements

- **Peak proportional set size (PSS)** sums the Linux `smaps_rollup` PSS of browser, renderer, GPU and utility processes reported by Chromium. Each sample apportions shared resident pages among the processes mapping them. This is the primary memory metric.
- **Peak anonymous resident memory** sums `RssAnon` across those processes. The **sum of RSS** also counts file-backed and shared pages, and can count a shared page more than once.
- **Startup** spans page load through arrival and the initial play-button interaction. **Running** covers the next 30 seconds with the default camera. Each peak is the highest observed 500 ms sample. Shorter spikes may fall between samples.
- **CPU percent** is the change in browser-process CPU seconds divided by wall time, with 100% equivalent to one fully occupied logical CPU. SwiftShader renders on the CPU. Frame rate counts animation callbacks while the clock is running. Other jobs on the machine influence both CPU time and frame rate.
- This scenario exercises a founding settlement. Longer campaigns, physical GPU memory, other seeds and other devices require their own measurements.

## Island identity

The release preserves the canonical published SHA for each of the 14 island recipes. Linux regeneration produced byte-identical JSON for 13 recipes. For v3 seed 15, six valley elevations differ from the historical publication at approximately 10⁻¹⁵. On the same Linux host the baseline generator and optimized generator produce the exact same SHA for this recipe. The package uses the original published geography.
