# MPFB2 people with clothes like the present villagers

**Question (Radek):** the hands of the MPFB2 people are nicer. Can these people get clothes of the type of the Meshy villagers?

**Answer:** yes, the other way round: the Meshy villager stays and gets forearms and hands of MPFB2. Radek accepted it on
2027-01-01: the three villagers are in the game.

## Ways

| Way | Result |
|---|---|
| **Meshy villager with MPFB2 hands** (`tools/mpfb/hands.py`) | Chosen. Clothes, face and hat stay as they are, the seam is inside the sleeve |
| MPFB2 head and hands in the Meshy clothes | Bad. Hat, hair and beard are one surface with the head: the cut tears them. No beard in MPFB2, two see-through materials more |
| Clothes from the CC0 packs of MakeHuman | Only modern clothes (suits, sport) |
| Clothes made by script from the base mesh (`tools/mpfb/villager.py`) | Plain: no folds, no wear, no character |

## Result

- Worker, woman and elder work with the script: about 12,800 triangles (before 12,641 for the worker), 1 material, the same texture
  size, the same 28 bones, all clips. No Meshy credits.
- The fingers have a fixed relaxed curl. They follow the hand bone.
- Limits: a person with bare forearms (the farmer) or with gloves over the wrist is refused, because the seam would be visible.
- Options used: worker `close=1 size=1.06`, elder `age=0.9 size=1.1`, woman `gender=0 age=0.5 size=1.1`.
- Hero and enemies do not need it: in the game they have our own hands with moving fingers (`hand.ts`).
- Licence: base mesh and skins of MakeHuman are CC0. The results are in `assets-raw/mpfb/<name>-hands.glb`.

## In the game

`tools/assets.ts` takes `mpfb/<name>-hands.glb` as the source of the three villagers. The own clips of the woman and the elder come from
their Meshy files (`borrowedClips`); the worker has only borrowed clips. The colour comes from the back of the old hand, and the two areas
of the skin texture meet with one colour at the wrist.
Checked: all 26 places in the nine levels, all clips, views from below; no measurable change of the frame time on medium.
