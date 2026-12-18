# What the real corpus can tell a reviewer

Built by `test/biosafety/corpus-report.mjs` over `~/Documents/GitHub/Pimar/experiments`, 2026-12-18.

Step 2c of `docs/BIOSAFETY-BUILD.md`. The review plan rests on showing a reviewer the
experiments of their own that change if a row is wrong, which rests on those experiments
being readable. § 6 of that document said this number was allowed to kill the plan.

What the counts below mean, and what they changed, is written there: § 5.1 and § 6.

## The counts

| | |
|---|---|
| experiment folders | 62 |
| with a construction file | 19 (31%) |
| with a file this repository's parser reads whole | 13 (21%) |
| with a host token found at all | 19 (31%) |
| construction files | 179 |
| parsed whole | 66 (37%) |
| refused by the parser, host found by line scan | 113 (63%) |
| **distinct host tokens in the whole corpus** | **1** |

Host tokens, with the number of construction files naming each:

- `Mach1`: 19

## Folders

| folder | files | parsed | host tokens |
|---|---|---|---|
| APAP2 | 2 | 0 | `Mach1` |
| Holin1 | 6 | 6 | `Mach1` |
| Lycopene10 | 6 | 0 | `Mach1` |
| Lycopene15 | 6 | 6 | `Mach1` |
| Lycopene16 | 2 | 1 | `Mach1` |
| Lycopene17 | 6 | 6 | `Mach1` |
| Lycopene19 | 7 | 0 | `Mach1` |
| Lycopene3 | 6 | 0 | `Mach1` |
| Lycopene4 | 6 | 0 | `Mach1` |
| Lycopene5 | 30 | 6 | `Mach1` |
| Lycopene7 | 12 | 2 | `Mach1` |
| Lycopene8 | 32 | 8 | `Mach1` |
| Lysis3 | 13 | 3 | `Mach1` |
| Lysis4 | 14 | 7 | `Mach1` |
| Lysis6 | 6 | 2 | `Mach1` |
| P_csc1 | 4 | 2 | `Mach1` |
| Pimar2 | 3 | 0 | `Mach1` |
| TPcon5 | 15 | 15 | `Mach1` |
| sucrose1 | 3 | 2 | `Mach1` |

43 folders hold no construction file and are not listed.
