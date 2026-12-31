import { TICK_DT, yawTowards } from '../../../engine/sim/index.ts';
import type { Entity } from '../../../engine/sim/index.ts';
import { CPlayer, CTransform, CVillager } from '../components.ts';
import type { Transform, VillagerState } from '../components.ts';
import { scratch } from '../context.ts';
import type { GameContext, System } from '../context.ts';
import { gradeAlong, slopeSpeed, updateGround, verticalStep } from '../ground.ts';
import { Tuning } from '../tuning.ts';

export function setVillagerState(ctx: GameContext, entity: Entity, state: VillagerState): void {
  const villager = ctx.world.need(entity, CVillager);
  villager.stateTicks = 0;
  villager.stuck = 0;
  if (villager.state === state) return;
  villager.state = state;
  ctx.events.push({ type: 'villager-state', entity, state });
}

/** True when a fight of this tick is near: somebody was hit, or the player made a strike right beside the person. */
function isAlarmed(ctx: GameContext, t: Transform, player: Transform): boolean {
  const cfg = Tuning.villager;
  for (const event of ctx.events.all) {
    if (event.type === 'damage') {
      const near = Math.hypot(event.point.x - t.x, event.point.z - t.z) < cfg.alarmRange && Math.abs(event.point.y - t.y) < 4;
      if (near) return true;
    } else if (event.type === 'melee-swing') {
      if (Math.hypot(player.x - t.x, player.z - t.z) < cfg.strikeRange && Math.abs(player.y - t.y) < 2) return true;
    }
  }
  return false;
}

/**
 * Peaceful people: idle or walk -> (a fight is near) flee from the player -> cower -> calm again.
 * They give way to the player, so that they never close a narrow street.
 */
export const villagerSystem: System = (ctx) => {
  const cfg = Tuning.villager;
  const pt = ctx.world.need(ctx.player, CTransform);
  const hidden = ctx.world.need(ctx.player, CPlayer).stealth > 0;

  for (const [entity, villager] of ctx.world.each(CVillager)) {
    if (villager.state === 'dead') continue;
    villager.stateTicks++;
    const t = ctx.world.need(entity, CTransform);
    const dist = Math.hypot(pt.x - t.x, pt.z - t.z);
    if (isAlarmed(ctx, t, pt)) {
      if (villager.state === 'idle' || villager.state === 'walk') setVillagerState(ctx, entity, 'flee');
      // Fear lasts from the last blow on.
      else if (villager.state === 'cower') villager.stateTicks = 0;
    }
    let speed = 0;
    switch (villager.state) {
      case 'idle':
        // A calm person looks at the player who passes by.
        if (!hidden && dist < 4 && Math.abs(pt.y - t.y) < 2) t.yaw = yawTowards(t, pt);
        else if (villager.patrol.length > 0 && villager.stateTicks > 90) setVillagerState(ctx, entity, 'walk');
        break;
      case 'walk': {
        const target = villager.patrol[villager.patrolIndex]!;
        const dx = target[0] - t.x;
        const dz = target[1] - t.z;
        if (Math.hypot(dx, dz) < 0.35) {
          villager.patrolIndex = (villager.patrolIndex + 1) % villager.patrol.length;
          setVillagerState(ctx, entity, 'idle');
        } else {
          t.yaw = Math.atan2(-dx, -dz);
          speed = cfg.walkSpeed;
        }
        break;
      }
      case 'flee':
        t.yaw = yawTowards(t, pt) + Math.PI;
        speed = cfg.fleeSpeed;
        if (villager.stateTicks >= cfg.fleeTicks || villager.stuck > 12) setVillagerState(ctx, entity, 'cower');
        break;
      case 'cower':
        if (villager.stateTicks >= cfg.cowerTicks) setVillagerState(ctx, entity, 'idle');
        break;
      case 'hurt':
        if (villager.stateTicks >= cfg.hurtTicks) setVillagerState(ctx, entity, 'flee');
        break;
    }

    const ground = updateGround(ctx.world, ctx.physics, entity, t.x, t.y, t.z);
    if (speed > 0) speed *= slopeSpeed(gradeAlong(ground, -Math.sin(t.yaw), -Math.cos(t.yaw)));
    let vx = -Math.sin(t.yaw) * speed + villager.knockX;
    let vz = -Math.cos(t.yaw) * speed + villager.knockZ;
    if (dist < cfg.giveWay && Math.abs(pt.y - t.y) < 1.5 && villager.state !== 'flee') {
      // Away from the player and to the side, so that a wall behind the person does not hold them in the way.
      const ax = (t.x - pt.x) / (dist || 1);
      const az = (t.z - pt.z) / (dist || 1);
      vx += (ax + az * 0.7) * cfg.giveWaySpeed;
      vz += (az - ax * 0.7) * cfg.giveWaySpeed;
    }
    villager.velY -= cfg.gravity * TICK_DT;
    const delta = scratch.a;
    delta.x = vx * TICK_DT;
    delta.y = verticalStep(ground, t.y, cfg.radius, villager.grounded, villager.velY, TICK_DT);
    delta.z = vz * TICK_DT;
    villager.knockX = Math.abs(villager.knockX) < 0.05 ? 0 : villager.knockX * cfg.knockFade;
    villager.knockZ = Math.abs(villager.knockZ) < 0.05 ? 0 : villager.knockZ * cfg.knockFade;
    const fromX = t.x;
    const fromZ = t.z;
    villager.grounded = ctx.physics.moveCharacter(entity, delta, t);
    if (villager.grounded && villager.velY < 0) villager.velY = 0;
    if (speed > 0 && Math.hypot(t.x - fromX, t.z - fromZ) < speed * TICK_DT * 0.3) villager.stuck++;
    if (villager.state === 'walk' && villager.stuck > 40) {
      // Something is in the way: go to the next point.
      villager.patrolIndex = (villager.patrolIndex + 1) % villager.patrol.length;
      setVillagerState(ctx, entity, 'idle');
    }
  }
};
