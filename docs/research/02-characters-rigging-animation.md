# Research 02 - Characters, rigging, animation (Meshy API + three.js)

Date: 2026-12-28. Meshy facts come from docs.meshy.ai (API v2) read on this date. No API call was made (no `MESHY_API_KEY`).
Items marked **unverified** were not confirmed in an official source or by a test. Sections 2-4 are engineering guidance, not vendor facts.

## 1. Meshy API

### 1.1 Basics

| Topic | Fact |
|---|---|
| Base URL | `https://api.meshy.ai/openapi/v2/` - v1 is deprecated, v1 endpoints stop on 2027-03-15 |
| Auth | Header `Authorization: Bearer $MESHY_API_KEY` (key `msy_...`, made at meshy.ai/developers/keys). Server side only |
| Plan | API needs Pro or higher. Free plan gets `402`. Plan credits pay for API calls, credit packs can be added |
| Create | Each `POST` returns `202` + task object (`id`, `type`, `status`, `progress`, `input`, `output: null`) + `Retry-After` |
| Read | `GET /tasks/{id}` for all task types. Also `GET /tasks?type=<type>`, `GET /tasks/{id}/stream` (SSE), `DELETE /tasks/{id}` |
| Status | `PENDING`, `IN_PROGRESS`, `SUCCEEDED`, `FAILED`, `CANCELED`. Results are in `output`. Errors are in `task_error` |
| Wait time | Poll at `Retry-After` (5 s if absent). Typical: T2.5 mesh 25 s, rig 15 s, animation 10 s. Stop only after 60 min |
| Webhooks | Set in web UI only (https URL, max 5 active). Body = v2 task object. Secret in `X-MESHY-API-WEBHOOK-SECRET-KEY` |
| Rate limits | 20 requests/s. Concurrent tasks: Pro 10, Premium 30, Studio 60, Ultra 100. Over limit gives `429` |
| Retention | Files and signed URLs expire 3 days after task end (14 days Studio). Download immediately |
| Errors | `400` input, `401` key, `402` credits/plan, `403` moderation, `404` task, `429` limits. Branch on `code`, not `message` |
| Formats | `target_formats`: `glb`, `obj`, `fbx`, `stl`, `usdz`, `3mf`. Rig and animation give GLB + FBX |
| Agent tools | `npm install -g meshy-cli` (uses `MESHY_API_KEY`, each endpoint is a command) and remote MCP `https://mcp.meshy.ai/mcp` |

Do not send a create request again after a timeout - each create costs credits. Find the task with `GET /tasks?type=<type>`.

### 1.2 Models and endpoints

| `ai_model` (geometry) | Use | Faces | Mesh credits |
|---|---|---|---|
| `meshy-t2.5` | Game character to rig (official recommendation). Triangles only | `target_polycount` 100-30,000, default 15,000 | 5 |
| `meshy-t2` | Fast drafts, separate parts | 100-15,000, default 4,000 | 5 |
| `meshy-t3-preview` (`meshy-smart-topology-latest`) | Props with a face budget. Quads by default, send `topology: "triangle"` | 100-30,000 tris | 10 |
| `meshy-7.5` (`latest`), `meshy-7.1` | Dense hero mesh (about 1-2 million faces). Needs remesh for games | - | 20 |
| `meshy-6-lite` | Cheapest drafts | remeshed to 30,000 | 5 |

| `texture_model` (required if textured) | Output |
|---|---|
| `meshy-n1` | 2K base color only, clean stylized color. No PBR, no `texture_prompt`, no 4K |
| `meshy-7` | PBR maps with `enable_pbr: true` (metallic, roughness, normal), 2K/4K/8K, text or image guidance |
| `meshy-6-lite` | 2K, lowest quality |

| Endpoint | Purpose | Key fields | Credits |
|---|---|---|---|
| `POST /text-to-3d` | Text to model in one call | `prompt` (max 800 chars), `ai_model`, `texture_model`, `pose_mode`, `target_polycount` | 15 (T2.5 + texture) |
| `POST /image-to-3d` | Image to model | `image_url` (URL or data URI), same fields as above, `auto_polycount` | 15 (T2.5 + texture) |
| `POST /multi-image-to-3d` | 2-4 views to model | not for T2/T2.5/T3 | 30 |
| `POST /text-to-image` | Concept image for image-to-3d | `pose_mode` available | 3-9 |
| `POST /remesh` | New topology and face count | `input_task_id` or `model_url`, `target_polycount`, `topology` | 5 |
| `POST /resize` | Scale in metres, set origin | `resize_height`, `origin_at` (`bottom`/`center`) | 1 |
| `POST /convert` | Change file format | `target_formats` | 1 |
| `POST /retexture` | New textures on a model | `texture_model`, `texture_prompt` or `texture_image_url`, `enable_pbr`, `uv_mode` | 10 (15 for 8K) |
| `POST /rigging/check` | Pre-check from preview image | `input_task_id` | 1 |
| `POST /rigging` | Auto-rig + `Walking` and `Running` clips | see 1.3 | 5 |
| `POST /animations` | Library clips on the rig | see 1.4 | 3 per clip |
| `GET /animations/library` | Clip catalog as JSON (needs key, no credits) | `search`, `category`, `sub_category` | 0 |
| `POST /text-to-motion` | Custom clip from text, 2-10 s | `prompt`, `duration`, `mode` | 3 (`swift`), 10 (`prime`) |
| `GET /balance` | Credit balance | - | 0 |

- Legacy `mode: "preview"` / `"refine"` on text-to-3d is deprecated (stops 2027-03-15). Use one call, or `should_texture: false`
  followed by `POST /retexture` to check the mesh before texturing.
- Text to Motion `prime` is not available in the EU - send `mode: "swift"` (BVH clip, applied with `motion_task_id`).
- Text-to-3d default `target_formats` is all formats. Send `["glb"]` to save time.

### 1.3 Rigging limits

| Topic | Fact |
|---|---|
| Characters | `animation_type`: `biped` (humanoid, default) or `quadruped`. Nothing else (no birds, cars, snakes) |
| Pose | T-pose or A-pose, standing, arms and legs clear of the body, no base or pedestal, one character only |
| Orientation | Character must face +Z (glTF forward). Wrong axis can give a wrong skeleton with status `SUCCEEDED` |
| Faces | Max 380,000 triangles. Larger gives `400` |
| Input | `input_task_id` (Meshy task) or `model_url` (public `.glb` URL or data URI, textures embedded, max 400 MB) |
| Scale | `height_meters` scales the rigged model. Output files are in metres |
| Skeleton | `skeleton_template`: `mixamo` (default), `meshyrig`, `unity_humanoid`, `ue5_mannequin`, `blender_rigify_basic_human`, others |
| Fingers | `include_fingers: true` adds finger bones. Needs a triangle mesh. Fails on mitten-like hands |
| Output | `rigged_character_glb_url`, `rigged_character_fbx_url`, `basic_animations.{walking,running}_{glb,fbx,armature_glb}_url` |
| Failure | `task_error.code = model_not_riggable`, credits are refunded |
| Extras | Tip bones at head, hands, toes have no skin weight. Extra bones for hair or clothing are possible |

Unverified: bone count per template, exact bone name prefix (for example `mixamorig:`), clip frame rate, and if the basic
`Walking`/`Running` clips are in place. Inspect the first downloaded GLB to confirm.

Prompt rules for a riggable character:

- State the pose in the API (`pose_mode: "a-pose"`), and also in the prompt: "full body, standing, A-pose, arms away from body".
- Ask for: symmetric body, legs apart, separate fingers, tight clothing, short hair, empty hands, front view.
- Avoid: long coats, capes, skirts, loose sleeves, long hair, scarves, held weapons, shields on the back, bases, crossed limbs.
- Make weapons (katana, shuriken, guns) as separate prop tasks. Attach them to the hand bone in the engine.
- Keep one material and one texture set per character. Keep the style prompt the same for all enemies.

### 1.4 Animation

- Send exactly one of `action_id`, `action_ids` (max 10, no repeats, one GLB with all clips), `motion_task_id`.
- Clip names in the file = library `key` (for example `Double_Combo_Attack`). Rig clips are `Walking` and `Running`.
- `post_process`: `{"operation_type": "change_fps", "fps": 24|25|30|60}`, `extract_armature`, `fbx2usdz` - FBX outputs only.
- Output: `animation_glb_url`, `animation_fbx_url`. Each animation GLB includes the skinned mesh again.
- Create animation tasks before the rig task expires (3 days), or `404`.
- Library: about 650 biped clips. Many locomotion clips have a second `_inplace` version (90 clips) - the others can have root motion.

Clip ids useful for this game (from the docs library table, 2026-12-28 - confirm with `GET /animations/library`):

| Need | `action_id`: key |
|---|---|
| Idle | 0 `Idle`, 11 `Idle_02`, 89 `Combat_Stance` |
| Move | 21 `Walk_Fight_Forward` (689 in place), 20 `Walk_Fight_Back` (688 in place), 14 `Run_02`, 16 `RunFast` |
| Melee | 4 `Attack`, 97 `Left_Slash`, 92 `Double_Combo_Attack`, 105 `Triple_Combo_Attack`, 240 `Thrust_Slash`, 242 `Charged_Slash` |
| Kung fu | 96 `Kung_Fu_Punch`, 207 `Roundhouse_Kick`, 215 `High_Kick`, 206 `Spartan_Kick`, 213 `Leg_Sweep`, 212 `Elbow_Strike` |
| Ranged | 104 `Side_Shot`, 98 `Run_and_Shoot`, 234 `Walk_Forward_While_Shooting` (690 in place), 170 `Standing_Reload` |
| Throw | 239 `Crouch_Pull_and_Throw` (nearest to shuriken throw) |
| Defend | 147 `Sword_Parry`, 138 `Block1`, 156 `Stand_Dodge`, 158 `Roll_Dodge` |
| Hit | 178 `Hit_Reaction`, 177 `Gunshot_Reaction`, 174 `Face_Punch_Reaction`, 171 `Hit_Reaction_to_Waist` |
| Death | 8 `Dead`, 183 `Shot_and_Fall_Backward`, 184 `Shot_and_Fall_Forward`, 187 `Knock_Down`, 189 `dying_backwards` |
| Recover | 344 `Stand_Up1`, 575 `Combat_Idle_Turn_Left` |

### 1.5 Call sequence and curl examples

```mermaid
flowchart LR
  A[text-to-3d<br/>T2.5 + A-pose] --> B[rigging/check<br/>optional]
  B --> C[rigging<br/>height 1.8 m]
  C --> D[animations<br/>action_ids max 10]
  D --> E[download GLB<br/>within 3 days]
  E --> F[validate + optimize<br/>gltf-transform]
```

```bash
export API=https://api.meshy.ai/openapi/v2
# 0. Balance
curl -sS "$API/balance" -H "Authorization: Bearer $MESHY_API_KEY"
# 1. Character mesh + texture (15 credits). Save the id.
CHAR_ID=$(curl -sS -X POST "$API/text-to-3d" -H "Authorization: Bearer $MESHY_API_KEY" -H 'Content-Type: application/json' -d '{"prompt":"full body ninja warrior, standing in A-pose, arms away from body, symmetric, tight black suit, short hair, empty hands, stylized game character","ai_model":"meshy-t2.5","texture_model":"meshy-n1","pose_mode":"a-pose","target_polycount":15000,"target_formats":["glb"]}' | jq -r .id)
# 2. Poll until a final status (same command for all task types)
until curl -sS "$API/tasks/$CHAR_ID" -H "Authorization: Bearer $MESHY_API_KEY" | jq -e '.status | IN("SUCCEEDED","FAILED","CANCELED")' >/dev/null; do sleep 5; done
# 3. Optional rig check (1 credit) - read .output of the check task after it ends
CHECK_ID=$(curl -sS -X POST "$API/rigging/check" -H "Authorization: Bearer $MESHY_API_KEY" -H 'Content-Type: application/json' -d "{\"input_task_id\":\"$CHAR_ID\"}" | jq -r .id)
# 4. Rig (5 credits), then poll $RIG_ID as in step 2
RIG_ID=$(curl -sS -X POST "$API/rigging" -H "Authorization: Bearer $MESHY_API_KEY" -H 'Content-Type: application/json' -d "{\"input_task_id\":\"$CHAR_ID\",\"height_meters\":1.8,\"skeleton_template\":\"mixamo\"}" | jq -r .id)
# 5. Animate - up to 10 clips in one GLB (3 credits per clip), then poll $ANIM_ID
ANIM_ID=$(curl -sS -X POST "$API/animations" -H "Authorization: Bearer $MESHY_API_KEY" -H 'Content-Type: application/json' -d "{\"rig_task_id\":\"$RIG_ID\",\"action_ids\":[0,689,14,92,97,207,178,177,183,187]}" | jq -r .id)
# 6. Download the results (signed URLs, valid 3 days)
curl -sS -L -o enemy_anim.glb "$(curl -sS "$API/tasks/$ANIM_ID" -H "Authorization: Bearer $MESHY_API_KEY" | jq -r .output.animation_glb_url)"
curl -sS -L -o enemy_rig.glb "$(curl -sS "$API/tasks/$RIG_ID" -H "Authorization: Bearer $MESHY_API_KEY" | jq -r .output.rigged_character_glb_url)"
# Library catalog (0 credits)
curl -sS "$API/animations/library?category=Fighting" -H "Authorization: Bearer $MESHY_API_KEY" | jq -r '.[] | "\(.action_id)\t\(.key)\t\(.sub_category)"'
# Image route: replace step 1 (image_url can be a data URI of a local PNG)
curl -sS -X POST "$API/image-to-3d" -H "Authorization: Bearer $MESHY_API_KEY" -H 'Content-Type: application/json' -d '{"image_url":"https://example.com/concept.png","ai_model":"meshy-t2.5","texture_model":"meshy-n1","pose_mode":"a-pose","target_polycount":15000}'
```

### 1.6 Cost, plans, licence

| Item | Credits |
|---|---|
| Character (T2.5 + 2K texture) | 15 |
| Rig check + rig | 1 + 5 |
| 10 library clips | 30 |
| **One enemy with 10 clips** | **51** |
| Same with PBR by `meshy-7` (same price row in the pricing table) | 51 |
| Weapon prop (T3 triangles + texture) | 20 |

| Plan (meshy.ai/pricing, Czech prices, monthly billing) | Price/month | Credits/month | API |
|---|---|---|---|
| Free | 0 | 100 | No |
| Pro | Kc 420 (US price about $20 - unverified) | 1,000 | Yes |
| Premium | Kc 840 | 3,000 | Yes |
| Ultra | Kc 2,100 | 8,000 | Yes |
| Studio (team) | Kc 1,470 + Kc 210 per seat | 5,500 | Yes |

- Pro = about 19 full enemies per month. Bad generations also cost credits - plan 2-3 attempts per character.
- Licence: on paid plans the user owns the assets, private, no credit line. Free plan output is CC BY 4.0 (credit Meshy).
  Assets made while on a paid plan keep these rights after cancel. Rights can be limited if the reference image is not yours.

## 2. Game character modeling

| Asset | Triangles (web target) | Textures | Bones |
|---|---|---|---|
| Common enemy, many on screen | 8,000-15,000 | 1K-2K, one atlas | 25-45 |
| Boss / close-up character | 20,000-40,000 | 2K | 50-70 with fingers |
| First-person arms | 8,000-15,000 | 2K | arms + fingers only |
| First-person gun or katana | 5,000-20,000 | 2K (it fills the screen) | 0-10 (slide, magazine, trigger) |
| World prop, shuriken, pickup | 200-3,000 | 512-1K | 0 |

- These budgets are guidance - measure frame time in the browser. Draw calls and skinned vertex count matter more than raw triangles.
- Deformation topology: edge loops around shoulder, elbow, wrist, hip, knee, ankle, neck. At least 3 loops at elbow and knee.
  Meshy meshes do not have true loops - prefer more faces at joints (15,000) to very low counts, and test extreme poses.
- Texel density: keep it constant per asset class. About 512 px/m for world and enemies, 2-4 times more for the weapon view model.
- PBR set for glTF: base color (sRGB), normal (OpenGL, +Y), occlusion-roughness-metallic packed in one texture (R, G, B).
- One material and one atlas per character = one draw call. No transparent materials on characters if possible.
- LODs: LOD0 100 %, LOD1 50 %, LOD2 25 % (`gltf-transform simplify`), switch with `THREE.LOD`. Keep the same skeleton in all LODs.
- Units and axes (glTF): metres, right-handed, +Y up, front of the asset faces +Z. Human height 1.7-1.9 m.
- Pivot: character origin on the ground between the feet. Weapon origin at the grip. Apply all transforms (scale 1, rotation 0).
- Names: `snake_case` files (`enemy_ninja.glb`), clips `idle`, `walk`, `run`, `attack_01`, `hit_front`, `death_back`.
  Rename Meshy clip keys in the pipeline with a map file. Do not rename bones.
- First-person weapons: use a separate scene or camera layer with its own FOV (50-60) and depth range to prevent wall clipping.

## 3. Rigging basics and quality checks

- Hierarchy: `Hips` (root of motion) -> `Spine` chain -> `Neck` -> `Head`; `Shoulder` -> `Arm` -> `ForeArm` -> `Hand` -> fingers;
  `UpLeg` -> `Leg` -> `Foot` -> `ToeBase`. Add socket nodes `weapon_r`, `weapon_l` under the hands for props.
- Skinning: each vertex has max 4 joints (`JOINTS_0`, `WEIGHTS_0`). three.js ignores more than 4. Weights must sum to 1.
- Joints sit at the anatomical pivot. Bone roll must be consistent left and right (necessary for retargeting and IK).
- Bone budget: 25 (no fingers) to 65 (full fingers) for a humanoid - Mixamo skeleton sizes, **unverified** today.
  Disable `include_fingers` for common enemies. Fingers are useful only for first-person arms.
- Bind pose = the pose of the mesh at skin time (A or T). Keep it as rest pose. Do not bake scale 100 or rotations in the armature.

Automatic checks (CI script with `@gltf-transform/core` + headless render):

| Check | Method | Pass rule |
|---|---|---|
| File is valid | `gltf-validator` | 0 errors. Read warnings about weights and unused joints |
| One skin, bone count | count `skin.listJoints()` | 1 skin, count in budget, same list in all files of a character |
| Influences | no `JOINTS_1` attribute | max 4 per vertex |
| Weight sum | read `WEIGHTS_0` | sum per vertex in 0.99-1.01, no vertex with sum 0 |
| Bind pose | inverse bind matrix x joint world matrix | identity within 1e-4 |
| Scale and pivot | bounding box of the skinned mesh | height 1.6-2.0 m, min Y about 0, centre X and Z about 0 |
| Orientation | toe bone Z > heel bone Z, left bones at +X | faces +Z |
| Clip set | clip names and duration | all necessary clips exist, duration > 0, tracks target existing nodes |
| Loop quality | pose distance between first and last frame of loop clips | below a threshold |
| Feet on ground | lowest foot Y in each frame | within 0 to 0.03 m for locomotion clips |
| Stretch test | pose extremes (arms up, deep squat, 90 deg twist), render front/side/back with Playwright | no spikes, no collapsed joints |
| Clip review | render 4-6 frames per clip into one contact sheet image | visual review by agent |

## 4. Animation and motion

### 4.1 Clip set for an FPS enemy

| Group | Clips | Loop | Notes |
|---|---|---|---|
| Base | `idle`, `combat_idle` | yes | 2-4 s |
| Move | `walk`, `run`, `strafe_l`, `strafe_r`, `walk_back` | yes | in place, speed matched to AI velocity |
| Attack | `attack_01..03` (katana), `kick`, `throw`, `shoot`, `reload` | no | hit event at the contact frame |
| React | `hit_front`, `hit_back`, `block`, `dodge` | no | 0.3-0.6 s, can be additive |
| End | `death_front`, `death_back`, `get_up` | no | `clampWhenFinished = true` |

- In place vs root motion: use in-place clips. AI and physics move the capsule. Set play speed = real speed / authored speed to
  stop foot sliding. For root-motion clips, remove the X and Z position track of `Hips` in the pipeline.
- Looping: first and last key must match. `LoopRepeat` for loops, `LoopOnce` + `clampWhenFinished` for one-shot clips.
- Crossfade: `next.reset().play(); current.crossFadeTo(next, 0.15-0.25, false)`. Use 0.05-0.1 s into hit reactions.
- One `AnimationMixer` per character. `mixer.update(dt)` each frame. The `finished` event starts the next state.
- Clone characters with `SkeletonUtils.clone()` (not `Object3D.clone()`). Clips are shared, mixers are not.

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Move: target seen
  Move --> Idle: target lost
  Move --> Attack: in range
  Attack --> Move: clip finished
  Idle --> Hit: damage
  Move --> Hit: damage
  Attack --> Hit: damage
  Hit --> Move: clip finished
  Hit --> Dead: hp is 0
  Dead --> [*]
```

- State machine: logic state (AI) owns the animation state. Table per state: clip, loop, fade time, permitted transitions, events.
- Layers and masks: three.js has no bone mask. Make an upper-body clip by filtering `clip.tracks` by bone name (spine and up),
  and play it with weight 1 on top of the locomotion clip. Additive: `AnimationUtils.makeClipAdditive(clip)` +
  `action.blendMode = AdditiveAnimationBlendMode` for hit flinch and aim offsets.
- Retargeting: tracks bind by node name. Clips from one Meshy rig play on other characters only if bone names and rest pose match.
  Use the same `skeleton_template` for all characters. For different skeletons use `SkeletonUtils.retargetClip(target, source,
  clip, { names, hip, scale, preserveBonePositions })`. Result quality depends on equal rest poses - check each clip visually.
  The `mixamo` template makes Mixamo and other Mixamo-named clips usable with the minimum of mapping.
- IK: `CCDIKSolver` (three.js addon) or a small analytic two-bone solver. Use it for weapon aim (spine and arm look-at) and
  hand on weapon. Foot IK is low priority for enemies in an FPS.
- Events: three.js has no clip events. Keep a JSON file per clip (`{ "attack_01": [{ "t": 0.42, "type": "hit" }] }`) and
  fire when `action.time` passes `t`. Use events for hit frames, footsteps, sounds, projectile spawn.
- Death: start with death clips + collision off. Ragdoll (Rapier rigid bodies + joints per main bone, 10-12 bodies) is optional
  and costly - add it later only if necessary.
- Compression: 30 fps is sufficient. `gltf-transform resample` removes redundant keys without loss, `meshopt` compresses
  animation data. Remove scale tracks and finger tracks for far enemies.
- Performance: skinning is the main cost. Stop the mixer for enemies that are not visible. Lower update rate for far enemies.

### 4.2 Motion for objects and the first-person weapon

| Motion | Method |
|---|---|
| Pickups, doors, UI | Tween (position, rotation, scale) with easing, or simple `sin(time)` |
| Shuriken, shell casings, debris | Physics rigid body (Rapier), spin by angular velocity, pool the objects |
| Weapon sway | Spring-damper that follows mouse delta with lag. Clamp the angle |
| Weapon bob | `sin` on X and `abs(sin)` on Y, driven by distance moved, amplitude by speed |
| Recoil | Impulse on a critically damped spring (kick back + pitch up), camera gets a smaller part |
| Katana swing | Authored clip on first-person arms, or procedural arc (slerp between key poses) with hit event |
| Reload, draw, holster | Short authored clips or keyed poses with tweens |

Use frame-rate independent springs (fixed time step or exponential damping). Keep all procedural offsets additive on a base pose.

## 5. Asset pipeline without the Blender GUI

```mermaid
flowchart LR
  M[Meshy GLB files] --> V[gltf-validator]
  V --> J[merge clips script<br/>one skeleton]
  J --> O[gltf-transform optimize]
  O --> Q[rig checks + screenshots]
  Q --> P[public/assets/*.glb]
```

```bash
npm install --save-dev @gltf-transform/cli @gltf-transform/core @gltf-transform/functions gltf-validator
npx gltf-transform inspect enemy_anim.glb
npx gltf-transform validate enemy_anim.glb
npx gltf-transform optimize enemy_anim.glb enemy.glb --compress meshopt --texture-compress webp --texture-size 2048 --simplify false --flatten false --join false --palette false
npx gltf-transform resample enemy.glb enemy.glb
npx gltf-transform simplify enemy.glb enemy_lod1.glb --ratio 0.5 --error 0.001
npx gltf-transform uastc enemy.glb enemy_ktx.glb --slots "{normalTexture,occlusionTexture,metallicRoughnessTexture}"
npx gltf-transform etc1s enemy_ktx.glb enemy_ktx.glb --slots "baseColorTexture"
```

- `optimize` (v4.5.1) has `--simplify`, `--flatten`, `--join`, `--palette` on by default. Set them to `false` for skinned
  characters until the visual checks pass. Defaults are good for static props.
- KTX2 (`etc1s`, `uastc`, `--texture-compress ktx2`) needs the KTX-Software `ktx` binary. It is not installed on this machine.
  WebP is the simple first step. KTX2 saves GPU memory - add it when texture memory is a problem.
- three.js loader setup: `GLTFLoader.setMeshoptDecoder(MeshoptDecoder)`, and `setKTX2Loader(ktx2Loader)` for KTX2.
- `gltf-transform merge a.glb b.glb out.glb` puts each file in its own scene and copies the skeleton each time. It does not
  give a shared skeleton.
- Merge clips on one skeleton - options, best first:
  1. Request all clips in one Meshy call (`action_ids`, max 10). No merge is necessary.
  2. Runtime merge: load `enemy.glb` (mesh + skin) and extra `*_anim.glb` files, use only `gltf.animations` of the extra
     files on the base model. Bone names are equal, thus the tracks bind. Extra files still contain the mesh (download size).
  3. Build-time script with `@gltf-transform/core`: read base + animation documents, `mergeDocuments`, point each animation
     channel to the base node with the same name, delete the duplicate scenes, `prune()`. Pattern only - **unverified**, test it.
- Headless Blender: `pip install bpy` (needs the exact Python version of the Blender release) or the `blender -b -P script.py`
  binary. Use it only for jobs glTF-Transform cannot do: FBX import, retarget with rest-pose fix, weight repair, NLA merge.
  Blender is not installed on this machine.

Fallback sources without a Meshy key:

| Source | Licence | Content | Caveat |
|---|---|---|---|
| Quaternius (quaternius.com) | CC0 | Universal Base Characters, Universal Animation Library 1 + 2 (120+ clips, one humanoid rig) | Free "Standard" tier is a subset. GLB availability per pack - **unverified** |
| Kenney (kenney.nl) | CC0 | Low-poly animated characters, weapons, props | Small clip sets, blocky style |
| Mixamo (mixamo.com) | Adobe terms | Auto-rig + large clip library, FBX | Web UI + Adobe ID only, no API - not usable from CLI. Royalty-free use in games is permitted, raw file redistribution (public repo) is not - **unverified**, read the FAQ |
| Meshy free plan | CC BY 4.0 | 100 credits, web UI or remote MCP | No REST API, credit line necessary, 10 downloads/month of Meshy 6 Lite models |

## 6. Recommendations for this project

1. Use Meshy API v2 with `meshy-t2.5` + `pose_mode: "a-pose"` + `skeleton_template: "mixamo"` for all humanoids. One skeleton
   for all enemies lets them share clips.
2. Write one script `tools/meshy/make-character.ts` (create, poll, download, record task ids and cost in a JSON manifest).
   Store downloaded source GLBs in the repo or in LFS - Meshy deletes them after 3 days.
3. Start with one enemy and 10 clips (51 credits). Run the section 3 checks before more generations.
4. Weapons are separate props (`meshy-t3-preview`, triangles). First-person arms need a separate decision (Meshy rig with
   fingers, or procedural motion of the weapon without arms).
5. Keep a CC0 Quaternius character as a placeholder so that gameplay work does not wait for the Meshy key.

## Sources

- Meshy docs index and v2 rules: https://docs.meshy.ai/llms.txt and https://docs.meshy.ai/api/v2/llms-full.txt
- Meshy endpoints: https://docs.meshy.ai/api/v2/text-to-3d , https://docs.meshy.ai/api/v2/image-to-3d ,
  https://docs.meshy.ai/api/v2/rigging , https://docs.meshy.ai/api/v2/rigging-check , https://docs.meshy.ai/api/v2/animation ,
  https://docs.meshy.ai/api/v2/text-to-motion , https://docs.meshy.ai/api/v2/remesh , https://docs.meshy.ai/api/v2/retexture
- Meshy models, tasks, limits: https://docs.meshy.ai/api/v2/models , https://docs.meshy.ai/api/v2/tasks ,
  https://docs.meshy.ai/api/v2/rate-limits , https://docs.meshy.ai/api/v2/asset-retention , https://docs.meshy.ai/api/v2/webhooks ,
  https://docs.meshy.ai/api/task-lifecycle
- Meshy pricing and plans: https://docs.meshy.ai/api/pricing , https://www.meshy.ai/pricing
- Meshy animation library: https://docs.meshy.ai/api/animation-library
- Meshy auth, CLI, MCP: https://docs.meshy.ai/api/authentication , https://docs.meshy.ai/api/cli , https://docs.meshy.ai/api/remote-mcp
- Meshy licence: https://help.meshy.ai/en/articles/9992001-can-i-use-my-generated-assets-for-commercial-projects
- three.js SkeletonUtils: https://threejs.org/docs/pages/module-SkeletonUtils.html
- three.js animation system: https://threejs.org/manual/#en/animation-system
- glTF 2.0 specification (units, axes, skins): https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html
- glTF-Transform CLI (help output of v4.5.1 was read locally): https://gltf-transform.dev/cli
- glTF Validator: https://github.com/KhronosGroup/glTF-Validator
- Quaternius: https://quaternius.com/packs/universalanimationlibrary.html , https://quaternius.com/packs/universalbasecharacters.html
- Kenney: https://kenney.nl/assets
- Mixamo FAQ (not readable by the fetch tool, HTTP 403): https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html
