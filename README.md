# Melody in Frame — Your Melody, No. 855

![Melody in Frame on make.fun](https://make.fun/badge/u-akun-cuan-melody-in-frame-show-your-symphony-de85daa2.svg)
![Rank](https://make.fun/badge/u-akun-cuan-melody-in-frame-show-your-symphony-de85daa2/waysvan077/melody-in-frame-entry/rank.svg)
![Reward](https://make.fun/badge/u-akun-cuan-melody-in-frame-show-your-symphony-de85daa2/waysvan077/melody-in-frame-entry/reward.svg)

Entry for [Melody in Frame: Show Your SYMPHONY Prelude Notes](https://make.fun/c/u-akun-cuan-melody-in-frame-show-your-symphony-de85daa2) on [make.fun](https://make.fun).

## The melody

The entrant's Binance Agentic Wallet `0xb1Cdb5ADE4ae7687155A21bEFCc28b850f6E072F`
registered for the SYMPHONY ($OPUS) Prelude on BNB Chain and received
**Prelude Pass No. 855** — so its Melody No. is **855**.

The eight notes are publicly derivable from the wallet address
(keccak-256 of the address bytes, mapped onto the C-major pentatonic
scale of the SYMPHONY "Your Melody" section):

- **Notes:** D5 · C4 · A4 · E4 · E5 · D5 · G5 · G4
- **Rhythm:** 0.5, 0.5, 1, 1, 1, 0.5, 1, 1 beats

## What the program does

`main.ts` (Node, standard library only, no dependencies, no network)
renders one framed presentation image of the Your Melody section —
deep-navy ground with a gold double-rule frame, the eight notes drawn
at their true diatonic pitches on a five-line staff (beamed eighth
pair, flagged eighth, quarter notes, ledger line for C4), each note
named beneath the staff, and "Melody No. 855" in large gold type —
and writes it to `$MAKEFUN_OUTPUT_DIR/entry.png`
(1024×1024 PNG, deterministic: identical bytes on every run).

## Run it

```sh
MAKEFUN_OUTPUT_DIR=/output node main.ts
```
