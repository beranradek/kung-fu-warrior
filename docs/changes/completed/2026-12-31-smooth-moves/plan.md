# Smooth moves

**Problem (Radek):** the hero with a weapon sometimes jumps some frames ahead into a different pose.

**Measured before the fix** (`GameBridge.track`, 240 pictures per second): in a combo the tip of the katana goes 1.3 m in one picture.

## Causes and fixes

| Cause | Fix |
|---|---|
| A new strike changes the clip in one picture while the last one runs | `PoseBlend` (`engine/view/poseBlend.ts`): the difference to the new motion fades out |
| Enemies: a third clip in a cross-fade, a clip that starts again | `Animator.play` uses `PoseBlend`, not the cross-fade of the mixer |
| Last pose of a loop is not the first one | `closeLoop` |
| Two rotations half a turn apart: the short way changes its side | `SteadySlerp`; no weight fade out of a strike |
| Arm solver: elbow snaps, hand goes through the shoulder | Solve from the guard pose, blend the joints, soft end of the reach |
| First person: palm strike, block in a strike, weapon change in the picture | Return to the guard, a block ends the strike, hands turn fully away |
| Crouch and landing change in steps of one tick | Smoothed in `PlayerMotion` |

The rules and the hit ticks of the simulation do not change. Two visible differences: the block is fully up after about 70 ms (before
60 ms), and in first person a block ends the running strike, as in the view from behind.

## Check

`npm run game -- smooth` plays all moves with each weapon in the two views and seven kinds of people at 240 pictures per second. It fails
when a point jumps, when a pose is wrong for one picture, and when a walk carries the body away from its place (`poseTrack.ts`).
Before the fix it found 146 jumps, now none. Low frame rates: compared by eye at 20 pictures per second.
