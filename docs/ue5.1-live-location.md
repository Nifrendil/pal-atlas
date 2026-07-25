# Live location from CE cheat table

Source file: [`../src-tauri/ce/Palworld-Win64-Shipping.CT`](../src-tauri/ce/Palworld-Win64-Shipping.CT)

## Used (read-only)

From **Player Location** script:

```
aobscanmodule(..., 48 8B 05 ?? ?? ?? ?? 48 85 C0 74 1A 48 8B C8 E8)
pGWorld = hit + 7 + int32[hit+3]
```

Pointer offsets (CE final-first, same as Player X/Y/Z doubles):

`[GWorld] +1B8 +38 +0 +30 +338 +198`, then RelativeLocation (`+128` / `+130` / `+138`).

## Ignored on purpose

- Teleport (F5/F6 writes)
- God Mode HP freeze

Update the `.CT` in `src-tauri/ce/` and rebuild if the AOB changes after a game patch.
