<!-- From workflow run 49180508702 (int8_float16) and 49174095695 (float16), 2026-12-13. -->
# GPU load test: large-v3-turbo

GPU: `NVIDIA GeForce GTX 1650, 4096 MiB, 595.99.02, [N/A]`  
One request = 60 s of speech.

## One request at a time

| compute | beam | latency | x realtime | GPU mem MB | throttle |
|---|---|---|---|---|---|

## Many requests at once (int8_float16, beam 5). Degraded = errors or p95 > 2.5 x the 1-request p95.

| workers | at once | ok | p50 | p95 | max | reels/min | x realtime | GPU mem MB | util % | temp C | min SM MHz | throttle | degraded |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 1 | 1 | 6.72 | 6.72 | 6.72 | 8.9 | 8.9 | 1547.0 | 93.6 | 54.0 | 1785.0 | - | no |
| 1 | 2 | 2 | 14.34 | 15.14 | 15.23 | 7.9 | 7.9 | 1547.0 | 93.7 | 57.0 | 1785.0 | - | no |
| 1 | 4 | 4 | 32.35 | 32.43 | 32.43 | 7.4 | 7.4 | 1579.0 | 95.7 | 61.0 | 1770.0 | - | YES |
| 1 | 8 | 8 | 53.42 | 59.12 | 59.15 | 8.1 | 8.1 | 1611.0 | 95.3 | 64.0 | 1710.0 | hw_slowdown | YES |
| 1 | 16 | 16 | 105.73 | 115.08 | 115.13 | 8.3 | 8.3 | 1645.0 | 95.1 | 66.0 | 1740.0 | hw_slowdown | YES |
| 2 | 1 | 1 | 6.72 | 6.72 | 6.72 | 8.9 | 8.9 | 1557.0 | 93.2 | 64.0 | 1785.0 | - | no |
| 2 | 2 | 2 | 13.72 | 14.62 | 14.72 | 8.2 | 8.2 | 1717.0 | 95.8 | 66.0 | 1770.0 | hw_slowdown | no |
| 2 | 4 | 4 | 30.58 | 31.52 | 31.53 | 7.6 | 7.6 | 1845.0 | 97.4 | 69.0 | 1770.0 | hw_slowdown | YES |
| 2 | 8 | 8 | 54.75 | 57.09 | 57.16 | 8.4 | 8.4 | 1845.0 | 97.5 | 71.0 | 1740.0 | hw_slowdown | YES |
| 2 | 16 | 16 | 99.62 | 110.54 | 110.84 | 8.7 | 8.7 | 1877.0 | 97.4 | 72.0 | 1695.0 | hw_slowdown | YES |

## One long video, batched pipeline (int8_float16)

| batch | audio s | wall s | x realtime | GPU mem MB | throttle |
|---|---|---|---|---|---|
| 1 | 600 | 44.5 | 13.5 | 1549.0 | hw_slowdown |
| 4 | 600 | 42.9 | 14.0 | 1967.0 | hw_slowdown |
| 8 | 600 | 43.9 | 13.7 | 2543.0 | hw_slowdown |
| 16 | 600 | 43.3 | 13.9 | 3695.0 | hw_slowdown |

## Result

- Best inside the latency target: 1 worker(s), 1 at once, 8.9 reels/min, p95 6.72 s.
- Peak throughput: 8.9 reels/min (8.9x realtime) at 1 worker(s), 1 at once, p95 6.72 s.

## float16 (first run, for comparison)

One 60 s request: 34 s with float16, 8 s with int8_float16, same text. With float16, throughput stayed
at about 2 reels/min from 1 to 16 requests at once, and 16 at once took 7.7 min. No errors, no thermal throttle.

## What this means

- Use `int8_float16`. It is 4.3x faster than float16 on this GPU.
- The GPU is full with one request. More model workers or larger batches do not add speed.
- Capacity: about 8.5 reels/min (60 s each), about 500 per hour. A 10-minute video takes 44 s.
- Latency stays inside the target (p95 under 2.5x of one request) up to 2 requests at once.
  At 16 at once, every request still succeeds, but the last one waits about 2 minutes.
- Memory is not the limit: 1.9 GB of 4 GB at 2 workers.
- Under steady load the GPU shows `hw_slowdown` and the clock drops about 5% (1785 to 1695 MHz) at 72 °C.
