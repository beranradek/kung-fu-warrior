# Plan: sound

Order: the game gets sound. Synthesis in the browser for whooshes, hits and the surroundings; free CC0 recordings for wood, metal,
water and birds. No AI sound, no key, no paid source. No music yet, but it gets its own volume and its own place in the mixer.

## Design

```mermaid
flowchart LR
  game[Game events and state] --> director[SoundDirector]
  view[SceneView: steps, landings, pieces] --> director
  director -->|cue: sound, place, level, rate, delay| mixer[AudioMixer]
  place[Ambience: level and place] -->|level of each bed| mixer
  rec[recordings: one ogg for effects, one per bed] --> kitchen[worker: synthesis, mix, level]
  recipes[synthesis recipes] --> kitchen
  kitchen -->|buffers| mixer
  mixer --> voices[voices with limit and priority] --> effects[effects bus] --> master
  mixer --> ambience[ambience bus, low-pass in a house] --> master
  mixer --> music[music bus, empty] --> master
  master --> limiter --> out[loudspeaker]
```

| Part | Path | Rule |
|---|---|---|
| Generators | `src/engine/audio/dsp.ts` | Plain arrays, no Web Audio: the same code runs in the worker, in tests and in the tool |
| Voice limit | `src/engine/audio/voices.ts` | Pure: who plays, who is stolen |
| Mixer | `src/engine/audio/mixer.ts` | `AudioListener`, `PositionalAudio` of three.js, buses, limiter, loops |
| Sounds of the game | `src/game/client/sound/bank.ts` | Table: sources, loudness, priority, variation of each sound |
| Recipes | `src/game/client/sound/recipes.ts` | Synthesis of each made sound |
| Which event gives which sound | `src/game/client/sound/director.ts` | Pure logic over the game state |
| Steps | `src/game/client/sound/steps.ts` | Foot contact from the height of the foot bone |
| Ambience | `src/game/client/sound/ambience.ts` | Pure: beds, sources and calls of a level; level of each by place |
| Settings | `src/game/client/sound/settings.ts` | Master, effects, ambience, music, mute; in `localStorage` |
| Build of recordings | `tools/sounds.ts` | Cut, filter, loop, level, Ogg/Opus to `public/sounds/`, measurements |

- **Loudness is data.** Each sound has a target loudness in the table; the worker measures the finished buffer and sets its level.
- **Loops** have some more sound before and after the loop points, so that the codec makes no step at the join.
- **Start.** The sound starts with the first key or click. Before that all cues are dropped, so there is no burst. In the next level (same
  tab) it starts at once if the browser allows it.
- **Timing.** A whoosh has its peak at the moment of the hit; a hit sounds in the tick of the damage event.
- **Voices** (no recording of effort or pain with a good quality and a clear license was found): left out.

## Steps

1. Raw files with source data in the manifest, credits, build tool.
2. Generators, recipes, bank, measurements.
3. Mixer, director, hooks in the view, settings, mute key.
4. Ambience.
5. Listening page (`?scene=sounds`), checks in the running game (`npm run game -- sounds`), performance, review.
