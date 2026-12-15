import Phaser from 'phaser';
import type { GridPos } from '../../core/grid';
import type { AbilityTargetOutcome, DomainEvent } from '../../core/shared/domainEvents';
import type { DamageType, EntityInstanceId } from '../../core/shared/types';
import { computeMissTrajectoryGeometry, type PlaybackStep } from './combatPlaybackPlan';
import { spawnFloatingText } from './floatingEffects';

export interface EntitySpriteRig {
  readonly entityId: EntityInstanceId;
  readonly isHero: boolean;
  readonly isBoss: boolean;
  readonly root: Phaser.GameObjects.Container;
  readonly turnRing: Phaser.GameObjects.Arc;
  readonly bodySprite: Phaser.GameObjects.Image;
  readonly hpBg: Phaser.GameObjects.Rectangle;
  readonly hpFg: Phaser.GameObjects.Rectangle;
  readonly barW: number;
  readonly barY: number;
  readonly shieldIcon?: Phaser.GameObjects.Text;
  readonly phaseBadge?: Phaser.GameObjects.Text;
  readonly statusDotsContainer: Phaser.GameObjects.Container;
}

export interface VfxContext {
  readonly scene: Phaser.Scene;
  readonly vfxLayer: Phaser.GameObjects.Container;
  readonly bannerLayer: Phaser.GameObjects.Container;
  getRig(entityId: EntityInstanceId): EntitySpriteRig | undefined;
  tileToWorldCenter(pos: GridPos): { x: number; y: number };
  tilePointToWorld(pt: { readonly x: number; readonly y: number }): { x: number; readonly y: number };
  readonly tileSize: number;
  wait(ms: number): Promise<void>;
  tweenAsync(config: Phaser.Types.Tweens.TweenBuilderConfig): Promise<void>;
  trackVfx<T extends Phaser.GameObjects.GameObject>(obj: T): T;
  panCameraTo(x: number, y: number): void;
  updateEntityHpBar(
    entityId: EntityInstanceId,
    currentHp: number,
    maxHp?: number,
    animate?: boolean,
  ): void;
  readonly durationScale: number;
  isCancelled(): boolean;
}

export function getDamageTypePalette(damageType: DamageType): {
  readonly hex: number;
  readonly css: string;
} {
  switch (damageType) {
    case 'fire':
      return { hex: 0xf97316, css: '#fb923c' };
    case 'poison':
      return { hex: 0x22c55e, css: '#4ade80' };
    case 'nature':
      return { hex: 0x10b981, css: '#34d399' };
    case 'arcane':
      return { hex: 0xa855f7, css: '#d8b4fe' };
    case 'piercing':
      return { hex: 0xfbbf24, css: '#fde047' };
    case 'true':
      return { hex: 0xe2e8f0, css: '#f8fafc' };
    case 'physical':
    default:
      return { hex: 0xef4444, css: '#f87171' };
  }
}

function scaledMs(ctx: VfxContext, ms: number): number {
  return Math.max(16, Math.round(ms * ctx.durationScale));
}

function safeDestroy(obj: Phaser.GameObjects.GameObject | undefined): void {
  if (obj && obj.scene) {
    obj.destroy();
  }
}

function faceRigToward(rig: EntitySpriteRig | undefined, fromX: number, toX: number): void {
  if (!rig) return;
  if (toX > fromX) {
    rig.bodySprite.setFlipX(true);
  } else if (toX < fromX) {
    rig.bodySprite.setFlipX(false);
  }
}

function flashRigBody(
  ctx: VfxContext,
  rig: EntitySpriteRig | undefined,
  tintColor: number,
  durationMs = 110,
): void {
  if (!rig || !rig.bodySprite.scene) return;
  rig.bodySprite.setTintFill(tintColor);
  void ctx.wait(durationMs).then(() => {
    if (rig.bodySprite.scene) {
      rig.bodySprite.clearTint();
    }
  });
}

async function spawnShieldRing(
  ctx: VfxContext,
  x: number,
  y: number,
  color = 0x60a5fa,
): Promise<void> {
  const ring = ctx.trackVfx(ctx.scene.add.circle(x, y, 12, color, 0.16));
  ring.setStrokeStyle(3, color, 0.95);
  ctx.vfxLayer.add(ring);
  await ctx.tweenAsync({
    targets: ring,
    scaleX: 2.1,
    scaleY: 2.1,
    alpha: 0,
    duration: 240,
    ease: 'Cubic.Out',
  });
  safeDestroy(ring);
}

async function spawnSparkBurst(
  ctx: VfxContext,
  x: number,
  y: number,
  color: number,
  count = 7,
  radius = 18,
  duration = 240,
): Promise<void> {
  const sparks: Phaser.GameObjects.Arc[] = [];
  const tasks: Promise<void>[] = [];
  for (let i = 0; i < count; i += 1) {
    const angle = (Math.PI * 2 * i) / count + (i % 2 === 0 ? 0.15 : -0.15);
    const spark = ctx.trackVfx(ctx.scene.add.circle(x, y, i % 2 === 0 ? 3 : 2, color, 0.95));
    ctx.vfxLayer.add(spark);
    sparks.push(spark);
    tasks.push(
      ctx.tweenAsync({
        targets: spark,
        x: x + Math.cos(angle) * radius,
        y: y + Math.sin(angle) * radius,
        alpha: 0,
        scale: 0.4,
        duration,
        ease: 'Cubic.Out',
      }),
    );
  }
  await Promise.all(tasks);
  for (const s of sparks) {
    safeDestroy(s);
  }
}

async function spawnStuckArrow(
  ctx: VfxContext,
  x: number,
  y: number,
  angleRad: number,
  color = 0xe2e8f0,
): Promise<void> {
  const arrow = ctx.trackVfx(ctx.scene.add.graphics({ x, y }));
  arrow.lineStyle(2.5, color, 0.95);
  arrow.lineBetween(-11, 0, 4, 0);
  arrow.fillStyle(0xfbbf24, 1);
  arrow.fillTriangle(4, -3, 10, 0, 4, 3);
  arrow.setRotation(angleRad);
  ctx.vfxLayer.add(arrow);

  await ctx.wait(280);
  if (!ctx.isCancelled() && arrow.scene) {
    await ctx.tweenAsync({
      targets: arrow,
      alpha: 0,
      duration: 180,
      ease: 'Linear',
    });
  }
  safeDestroy(arrow);
}

async function playSlashArc(
  ctx: VfxContext,
  x: number,
  y: number,
  angleRad: number,
  color: number,
  alpha = 0.95,
): Promise<void> {
  const arc = ctx.trackVfx(ctx.scene.add.graphics({ x, y }));
  arc.lineStyle(4, color, alpha);
  arc.beginPath();
  arc.arc(0, 0, 22, angleRad - 0.85, angleRad + 0.85, false);
  arc.strokePath();
  ctx.vfxLayer.add(arc);

  await ctx.tweenAsync({
    targets: arc,
    scaleX: 1.25,
    scaleY: 1.25,
    alpha: 0,
    duration: 200,
    ease: 'Cubic.Out',
  });
  safeDestroy(arc);
}

async function playRuneCircle(
  ctx: VfxContext,
  x: number,
  y: number,
  color: number,
  duration = 210,
): Promise<void> {
  const rune = ctx.trackVfx(ctx.scene.add.graphics({ x, y }));
  rune.lineStyle(2, color, 0.9);
  rune.strokeCircle(0, 0, 19);
  rune.lineStyle(1.5, 0xf8fafc, 0.7);
  rune.strokeCircle(0, 0, 13);
  for (let i = 0; i < 4; i += 1) {
    const a = (Math.PI / 2) * i;
    rune.lineBetween(Math.cos(a) * 13, Math.sin(a) * 13, Math.cos(a) * 19, Math.sin(a) * 19);
  }
  ctx.vfxLayer.add(rune);

  await ctx.tweenAsync({
    targets: rune,
    rotation: Math.PI * 0.6,
    scaleX: 1.15,
    scaleY: 1.15,
    alpha: 0,
    duration,
    ease: 'Cubic.Out',
  });
  safeDestroy(rune);
}

async function playProjectileFlight(
  ctx: VfxContext,
  fromPx: { readonly x: number; readonly y: number },
  toPx: { readonly x: number; readonly y: number },
  isMagic: boolean,
  color: number,
  secondaryColor?: number,
): Promise<void> {
  const angle = Math.atan2(toPx.y - fromPx.y, toPx.x - fromPx.x);
  const dist = Math.hypot(toPx.x - fromPx.x, toPx.y - fromPx.y);
  const duration = Math.max(125, Math.min(270, Math.round(dist * 0.55)));

  const proj = ctx.trackVfx(ctx.scene.add.graphics({ x: fromPx.x, y: fromPx.y }));
  if (isMagic) {
    proj.fillStyle(color, 0.4);
    proj.fillCircle(0, 0, 10);
    proj.fillStyle(secondaryColor ?? 0xf8fafc, 0.95);
    proj.fillCircle(0, 0, 5);
  } else {
    proj.lineStyle(2.5, 0xe2e8f0, 0.95);
    proj.lineBetween(-12, 0, 6, 0);
    proj.fillStyle(color, 1);
    proj.fillTriangle(5, -3.5, 12, 0, 5, 3.5);
    proj.setRotation(angle);
  }
  ctx.vfxLayer.add(proj);

  await ctx.tweenAsync({
    targets: proj,
    x: toPx.x,
    y: toPx.y,
    duration,
    ease: 'Linear',
  });
  safeDestroy(proj);
}

async function playDodgeShift(
  ctx: VfxContext,
  rig: EntitySpriteRig | undefined,
  dodgeVectorPx: { readonly x: number; readonly y: number },
): Promise<void> {
  if (!rig) return;
  const baseX = rig.root.x;
  const baseY = rig.root.y;
  await ctx.tweenAsync({
    targets: rig.root,
    x: baseX + dodgeVectorPx.x,
    y: baseY + dodgeVectorPx.y,
    duration: 110,
    ease: 'Cubic.Out',
  });
  if (!ctx.isCancelled()) {
    await ctx.tweenAsync({
      targets: rig.root,
      x: baseX,
      y: baseY,
      duration: 140,
      ease: 'Cubic.InOut',
    });
  }
}

async function playMissImpactFeedback(
  ctx: VfxContext,
  attackerPx: { readonly x: number; readonly y: number },
  targetPx: { readonly x: number; readonly y: number },
  targetRig: EntitySpriteRig | undefined,
  missReason: 'cover' | 'evaded' | 'inaccurate',
  isMagic: boolean,
  obstaclePx: { readonly x: number; readonly y: number } | undefined,
  missSide: -1 | 1,
  color: number,
): Promise<void> {
  const geom = computeMissTrajectoryGeometry({
    attackerPx,
    targetPx,
    tileSize: ctx.tileSize,
    missReason,
    isMagic,
    obstaclePx,
    missSide,
  });

  const angle = Math.atan2(geom.endPx.y - attackerPx.y, geom.endPx.x - attackerPx.x);

  const projTask = playProjectileFlight(ctx, attackerPx, geom.endPx, isMagic, color);
  const dodgeTask = geom.dodgeVectorPx
    ? (async () => {
        await ctx.wait(45);
        if (!ctx.isCancelled()) {
          await playDodgeShift(ctx, targetRig, geom.dodgeVectorPx!);
        }
      })()
    : Promise.resolve();

  await Promise.all([projTask, dodgeTask]);
  if (ctx.isCancelled()) return;

  if (geom.impactKind === 'cover_ricochet') {
    spawnFloatingText(ctx.scene, geom.endPx.x, geom.endPx.y - 16, 'OSŁONA!', '#fbbf24', {
      duration: scaledMs(ctx, 850),
    });
    const fxTasks: Promise<void>[] = [spawnSparkBurst(ctx, geom.endPx.x, geom.endPx.y, 0xfbbf24, 6, 16)];
    if (!isMagic) {
      fxTasks.push(spawnStuckArrow(ctx, geom.endPx.x, geom.endPx.y, angle));
    }
    await Promise.all(fxTasks);
  } else if (geom.impactKind === 'floor_stick') {
    const label = missReason === 'evaded' ? 'UNIK!' : 'PUDŁO!';
    spawnFloatingText(ctx.scene, targetPx.x, targetPx.y - 18, label, '#94a3b8', {
      duration: scaledMs(ctx, 820),
    });
    await spawnStuckArrow(ctx, geom.endPx.x, geom.endPx.y, angle);
  } else {
    const label = missReason === 'evaded' ? 'UNIK!' : 'CZAR NIE TRAFIŁ!';
    spawnFloatingText(
      ctx.scene,
      targetPx.x,
      targetPx.y - 18,
      label,
      missReason === 'evaded' ? '#94a3b8' : '#c084fc',
      { duration: scaledMs(ctx, 850) },
    );
    await spawnSparkBurst(ctx, geom.endPx.x, geom.endPx.y, color, 8, 22, 260);
  }
}

export function setActiveActorHighlight(
  ctx: VfxContext,
  entityId: EntityInstanceId | null,
  allRigs: Iterable<EntitySpriteRig>,
): void {
  for (const rig of allRigs) {
    rig.turnRing.setVisible(false);
    rig.turnRing.setStrokeStyle(2.5, 0xf87171, 0);
  }
  if (!entityId) return;
  const activeRig = ctx.getRig(entityId);
  if (!activeRig) return;
  activeRig.turnRing.setVisible(true);
  activeRig.turnRing.setStrokeStyle(2.5, 0xf87171, 0.92);
  ctx.panCameraTo(activeRig.root.x, activeRig.root.y);
}

export async function playTurnBanner(
  ctx: VfxContext,
  opts: { readonly text: string; readonly variant: 'enemy' | 'player' },
): Promise<void> {
  const width = Math.min(360, Math.max(220, ctx.scene.scale.width - 40));
  const height = 38;
  const cx = ctx.scene.scale.width / 2;
  const cy = 76;

  const isEnemy = opts.variant === 'enemy';
  const fill = isEnemy ? 0x7f1d1d : 0x064e3b;
  const border = isEnemy ? 0xf87171 : 0x34d399;
  const textColor = isEnemy ? '#fecaca' : '#a7f3d0';

  const container = ctx.trackVfx(ctx.scene.add.container(cx, cy - 10));
  container.setScrollFactor(0).setAlpha(0);

  const bg = ctx.scene.add
    .rectangle(0, 0, width, height, fill, 0.94)
    .setStrokeStyle(2, border, 0.95)
    .setScrollFactor(0);
  const label = ctx.scene.add
    .text(0, 0, opts.text, {
      fontFamily: 'system-ui, sans-serif',
      fontSize: '14px',
      fontStyle: 'bold',
      color: textColor,
      letterSpacing: 1,
    })
    .setOrigin(0.5, 0.5)
    .setScrollFactor(0);

  container.add([bg, label]);
  ctx.bannerLayer.add(container);

  await ctx.tweenAsync({
    targets: container,
    y: cy,
    alpha: 1,
    duration: 140,
    ease: 'Cubic.Out',
  });
  if (!ctx.isCancelled()) {
    await ctx.wait(340);
  }
  if (!ctx.isCancelled()) {
    await ctx.tweenAsync({
      targets: container,
      y: cy - 8,
      alpha: 0,
      duration: 170,
      ease: 'Cubic.In',
    });
  }
  safeDestroy(container);
}

export async function playMoveStep(
  ctx: VfxContext,
  evt: Extract<DomainEvent, { readonly type: 'EntityMoved' }>,
): Promise<void> {
  const rig = ctx.getRig(evt.entityId);
  if (!rig) return;

  const fromPx = ctx.tileToWorldCenter(evt.from);
  const toPx = ctx.tileToWorldCenter(evt.to);
  const moveKind = evt.moveKind ?? 'walk';

  if (moveKind === 'push') {
    const dust = ctx.trackVfx(ctx.scene.add.circle(fromPx.x, fromPx.y + 8, 9, 0x94a3b8, 0.45));
    ctx.vfxLayer.add(dust);
    await Promise.all([
      ctx.tweenAsync({
        targets: rig.root,
        x: toPx.x,
        y: toPx.y,
        duration: 180,
        ease: 'Cubic.Out',
      }),
      ctx.tweenAsync({
        targets: dust,
        scale: 1.8,
        alpha: 0,
        duration: 210,
        ease: 'Cubic.Out',
      }),
    ]);
    safeDestroy(dust);
    return;
  }

  if (moveKind === 'teleport') {
    faceRigToward(rig, evt.from.x, evt.to.x);
    const outRing = ctx.trackVfx(ctx.scene.add.circle(fromPx.x, fromPx.y, 16, 0xa855f7, 0.25));
    outRing.setStrokeStyle(2, 0xd8b4fe, 0.9);
    ctx.vfxLayer.add(outRing);

    await Promise.all([
      ctx.tweenAsync({
        targets: rig.root,
        scaleX: 0.15,
        scaleY: 0.15,
        alpha: 0.15,
        duration: 110,
        ease: 'Cubic.In',
      }),
      ctx.tweenAsync({
        targets: outRing,
        scale: 1.8,
        alpha: 0,
        duration: 150,
      }),
    ]);
    safeDestroy(outRing);
    if (ctx.isCancelled()) return;

    rig.root.setPosition(toPx.x, toPx.y);
    ctx.panCameraTo(toPx.x, toPx.y);

    const inRing = ctx.trackVfx(ctx.scene.add.circle(toPx.x, toPx.y, 18, 0xa855f7, 0.3));
    inRing.setStrokeStyle(2.5, 0xe9d5ff, 0.95);
    ctx.vfxLayer.add(inRing);

    await Promise.all([
      ctx.tweenAsync({
        targets: rig.root,
        scaleX: 1,
        scaleY: 1,
        alpha: 1,
        duration: 140,
        ease: 'Back.Out',
      }),
      ctx.tweenAsync({
        targets: inRing,
        scale: 2.0,
        alpha: 0,
        duration: 200,
      }),
    ]);
    safeDestroy(inRing);
    return;
  }

  // 'walk': krok po kroku z limitem ~480ms dla długich sprintów
  const steps = evt.path.length > 0 ? evt.path : [evt.to];
  const stepMs = Math.min(130, Math.max(55, Math.floor(480 / steps.length)));
  let prevTile = evt.from;

  for (const stepTile of steps) {
    if (ctx.isCancelled()) break;
    faceRigToward(rig, prevTile.x, stepTile.x);
    const stepPx = ctx.tileToWorldCenter(stepTile);
    await ctx.tweenAsync({
      targets: rig.root,
      x: stepPx.x,
      y: stepPx.y,
      duration: stepMs,
      ease: 'Linear',
      onUpdate: (tween) => {
        if (rig.bodySprite.scene) {
          rig.bodySprite.y = -Math.sin(tween.progress * Math.PI) * 6;
        }
      },
      onComplete: () => {
        if (rig.bodySprite.scene) {
          rig.bodySprite.y = 0;
        }
      },
    });
    prevTile = stepTile;
  }

  if (rig.bodySprite.scene) {
    rig.bodySprite.y = 0;
  }
  ctx.panCameraTo(rig.root.x, rig.root.y);
}

export async function playDefendStep(
  ctx: VfxContext,
  evt: Extract<DomainEvent, { readonly type: 'EntityDefended' }>,
): Promise<void> {
  const rig = ctx.getRig(evt.entityId);
  const pos = rig ? { x: rig.root.x, y: rig.root.y } : ctx.tileToWorldCenter(evt.pos);
  rig?.shieldIcon?.setVisible(true);
  spawnFloatingText(ctx.scene, pos.x, pos.y - 22, 'OBRONA!', '#60a5fa', {
    duration: scaledMs(ctx, 850),
  });
  await spawnShieldRing(ctx, pos.x, pos.y, 0x60a5fa);
}

export async function playAttackStep(
  ctx: VfxContext,
  evt: Extract<DomainEvent, { readonly type: 'AttackResolved' }>,
  onImpact: () => void,
): Promise<void> {
  const attackerRig = ctx.getRig(evt.attackerId);
  const targetRig = ctx.getRig(evt.targetId);
  const attackerPx = attackerRig
    ? { x: attackerRig.root.x, y: attackerRig.root.y }
    : ctx.tileToWorldCenter(evt.attackerPos);
  const targetPx = targetRig
    ? { x: targetRig.root.x, y: targetRig.root.y }
    : ctx.tileToWorldCenter(evt.targetPos);

  faceRigToward(attackerRig, evt.attackerPos.x, evt.targetPos.x);
  const palette = getDamageTypePalette(evt.damageType);

  const dx = targetPx.x - attackerPx.x;
  const dy = targetPx.y - attackerPx.y;
  const dist = Math.max(1, Math.hypot(dx, dy));
  const ux = dx / dist;
  const uy = dy / dist;
  const attackAngle = Math.atan2(dy, dx);

  if (evt.attackCategory === 'melee') {
    if (attackerRig) {
      await ctx.tweenAsync({
        targets: attackerRig.root,
        x: attackerPx.x - ux * 6,
        y: attackerPx.y - uy * 6,
        duration: 70,
        ease: 'Cubic.Out',
      });
      if (!ctx.isCancelled()) {
        await ctx.tweenAsync({
          targets: attackerRig.root,
          x: attackerPx.x + dx * 0.55,
          y: attackerPx.y + dy * 0.55,
          duration: 90,
          ease: 'Cubic.In',
        });
      }
    }
    if (ctx.isCancelled()) return;

    onImpact();

    const impactTasks: Promise<void>[] = [];
    if (evt.hit) {
      impactTasks.push(playSlashArc(ctx, targetPx.x, targetPx.y, attackAngle, palette.hex));
      flashRigBody(ctx, targetRig, evt.crit ? 0xfef08a : 0xfca5a5, 110);
      if (targetRig) {
        impactTasks.push(
          ctx
            .tweenAsync({
              targets: targetRig.root,
              x: targetPx.x + ux * 8,
              y: targetPx.y + uy * 8,
              duration: 75,
              ease: 'Cubic.Out',
            })
            .then(() =>
              ctx.isCancelled()
                ? undefined
                : ctx.tweenAsync({
                    targets: targetRig.root,
                    x: targetPx.x,
                    y: targetPx.y,
                    duration: 100,
                    ease: 'Cubic.InOut',
                  }),
            ),
        );
      }

      if (evt.crit) {
        ctx.scene.cameras.main.shake(scaledMs(ctx, 160), 0.006);
      } else {
        ctx.scene.cameras.main.shake(scaledMs(ctx, 80), 0.0022);
      }

      if (evt.remainingHpAfter !== undefined) {
        ctx.updateEntityHpBar(evt.targetId, evt.remainingHpAfter, undefined, true);
      }

      if (evt.blocked) {
        impactTasks.push(spawnShieldRing(ctx, targetPx.x, targetPx.y, 0x60a5fa));
        spawnFloatingText(ctx.scene, targetPx.x, targetPx.y - 20, `BLOK! -${evt.damage}`, '#60a5fa', {
          duration: scaledMs(ctx, 900),
        });
      } else if (evt.crit) {
        spawnFloatingText(ctx.scene, targetPx.x, targetPx.y - 22, `KRYT -${evt.damage}!`, '#facc15', {
          fontSize: '17px',
          scale: 1.15,
          duration: scaledMs(ctx, 960),
        });
      } else {
        spawnFloatingText(ctx.scene, targetPx.x, targetPx.y - 18, `-${evt.damage}`, '#f87171', {
          duration: scaledMs(ctx, 880),
        });
      }
    } else {
      impactTasks.push(playSlashArc(ctx, targetPx.x, targetPx.y, attackAngle, 0x94a3b8, 0.45));
      if (evt.missReason === 'evaded' || evt.evaded) {
        const dodgeVec = {
          x: -uy * 12 * (evt.missSide ?? 1),
          y: ux * 12 * (evt.missSide ?? 1),
        };
        impactTasks.push(playDodgeShift(ctx, targetRig, dodgeVec));
        spawnFloatingText(ctx.scene, targetPx.x, targetPx.y - 18, 'UNIK!', '#94a3b8', {
          duration: scaledMs(ctx, 820),
        });
      } else {
        spawnFloatingText(ctx.scene, targetPx.x, targetPx.y - 18, 'PUDŁO!', '#94a3b8', {
          duration: scaledMs(ctx, 820),
        });
      }
    }

    if (attackerRig) {
      impactTasks.push(
        ctx.tweenAsync({
          targets: attackerRig.root,
          x: attackerPx.x,
          y: attackerPx.y,
          duration: 110,
          ease: 'Cubic.Out',
        }),
      );
    }

    await Promise.all(impactTasks);
    return;
  }

  // Ranged lub Magic
  const isMagic = evt.attackCategory === 'magic';
  if (isMagic) {
    await playRuneCircle(ctx, attackerPx.x, attackerPx.y, palette.hex, 150);
    if (ctx.isCancelled()) return;
  }

  if (evt.hit) {
    await playProjectileFlight(ctx, attackerPx, targetPx, isMagic, palette.hex);
    if (ctx.isCancelled()) return;

    onImpact();

    flashRigBody(ctx, targetRig, evt.crit ? 0xfef08a : 0xfca5a5, 110);
    const hitTasks: Promise<void>[] = [
      spawnSparkBurst(ctx, targetPx.x, targetPx.y, palette.hex, isMagic ? 8 : 5, 18),
    ];
    if (targetRig) {
      hitTasks.push(
        ctx
          .tweenAsync({
            targets: targetRig.root,
            x: targetPx.x + ux * 6,
            y: targetPx.y + uy * 6,
            duration: 65,
          })
          .then(() =>
            ctx.isCancelled()
              ? undefined
              : ctx.tweenAsync({
                  targets: targetRig.root,
                  x: targetPx.x,
                  y: targetPx.y,
                  duration: 90,
                }),
          ),
      );
    }
    if (evt.crit) {
      ctx.scene.cameras.main.shake(scaledMs(ctx, 150), 0.0055);
    }
    if (evt.remainingHpAfter !== undefined) {
      ctx.updateEntityHpBar(evt.targetId, evt.remainingHpAfter, undefined, true);
    }

    if (evt.blocked) {
      hitTasks.push(spawnShieldRing(ctx, targetPx.x, targetPx.y, 0x60a5fa));
      spawnFloatingText(ctx.scene, targetPx.x, targetPx.y - 20, `BLOK! -${evt.damage}`, '#60a5fa', {
        duration: scaledMs(ctx, 900),
      });
    } else if (evt.crit) {
      spawnFloatingText(ctx.scene, targetPx.x, targetPx.y - 22, `KRYT -${evt.damage}!`, '#facc15', {
        fontSize: '17px',
        scale: 1.15,
        duration: scaledMs(ctx, 960),
      });
    } else {
      spawnFloatingText(ctx.scene, targetPx.x, targetPx.y - 18, `-${evt.damage}`, '#f87171', {
        duration: scaledMs(ctx, 880),
      });
    }

    await Promise.all(hitTasks);
    return;
  }

  // Miss (ranged lub magic)
  const obstaclePx = evt.coverObstaclePoint
    ? ctx.tilePointToWorld(evt.coverObstaclePoint)
    : evt.coverObstacleTile
      ? ctx.tileToWorldCenter(evt.coverObstacleTile)
      : undefined;

  onImpact();
  await playMissImpactFeedback(
    ctx,
    attackerPx,
    targetPx,
    targetRig,
    evt.missReason ?? 'inaccurate',
    isMagic,
    obstaclePx,
    evt.missSide ?? 1,
    palette.hex,
  );
}

export async function playCounterAttack(
  ctx: VfxContext,
  evt: Extract<DomainEvent, { readonly type: 'DamageDealt' }>,
  onImpact: () => void,
): Promise<void> {
  const sourceRig = evt.sourceEntityId ? ctx.getRig(evt.sourceEntityId) : undefined;
  const targetRig = ctx.getRig(evt.targetId);
  const targetPx = targetRig
    ? { x: targetRig.root.x, y: targetRig.root.y }
    : evt.targetPos
      ? ctx.tileToWorldCenter(evt.targetPos)
      : { x: 0, y: 0 };

  if (sourceRig && targetRig) {
    const sx = sourceRig.root.x;
    const sy = sourceRig.root.y;
    await ctx.tweenAsync({
      targets: sourceRig.root,
      x: sx + (targetPx.x - sx) * 0.42,
      y: sy + (targetPx.y - sy) * 0.42,
      duration: 85,
      ease: 'Cubic.In',
    });
    if (ctx.isCancelled()) return;
    onImpact();
    flashRigBody(ctx, targetRig, 0xfbbf24, 110);
    if (evt.remainingHpAfter !== undefined) {
      ctx.updateEntityHpBar(evt.targetId, evt.remainingHpAfter, undefined, true);
    }
    spawnFloatingText(ctx.scene, targetPx.x, targetPx.y - 20, `KONTRATAK -${evt.amount}!`, '#fbbf24', {
      fontSize: '15px',
      duration: scaledMs(ctx, 920),
    });
    await Promise.all([
      spawnSparkBurst(ctx, targetPx.x, targetPx.y, 0xfbbf24, 7, 18),
      ctx.tweenAsync({
        targets: sourceRig.root,
        x: sx,
        y: sy,
        duration: 105,
        ease: 'Cubic.Out',
      }),
    ]);
    return;
  }

  onImpact();
  flashRigBody(ctx, targetRig, 0xfbbf24, 110);
  if (evt.remainingHpAfter !== undefined) {
    ctx.updateEntityHpBar(evt.targetId, evt.remainingHpAfter, undefined, true);
  }
  spawnFloatingText(ctx.scene, targetPx.x, targetPx.y - 20, `KONTRATAK -${evt.amount}!`, '#fbbf24', {
    duration: scaledMs(ctx, 920),
  });
  await spawnSparkBurst(ctx, targetPx.x, targetPx.y, 0xfbbf24, 6, 16);
}

async function playAbilityPatternVfx(
  ctx: VfxContext,
  evt: Extract<DomainEvent, { readonly type: 'AbilityCast' }>,
): Promise<void> {
  const casterPx = ctx.tileToWorldCenter(evt.casterPos);
  const targetPx = ctx.tileToWorldCenter(evt.targetPos);
  const color = evt.vfxColor;
  const secondary = evt.vfxSecondaryColor ?? 0xf8fafc;
  const tiles = evt.affectedTiles.length > 0 ? evt.affectedTiles : [evt.targetPos];

  switch (evt.vfxKind) {
    case 'beam': {
      const furthest = tiles[tiles.length - 1] ?? evt.targetPos;
      const endPx = ctx.tileToWorldCenter(furthest);
      const beam = ctx.trackVfx(ctx.scene.add.graphics());
      beam.lineStyle(12, color, 0.38);
      beam.lineBetween(casterPx.x, casterPx.y, endPx.x, endPx.y);
      beam.lineStyle(4, secondary, 0.96);
      beam.lineBetween(casterPx.x, casterPx.y, endPx.x, endPx.y);
      ctx.vfxLayer.add(beam);
      await ctx.tweenAsync({
        targets: beam,
        alpha: 0,
        duration: 280,
        ease: 'Cubic.Out',
      });
      safeDestroy(beam);
      break;
    }

    case 'cone':
    case 'aoe_burst': {
      const gfx = ctx.trackVfx(ctx.scene.add.graphics());
      gfx.fillStyle(color, 0.34);
      gfx.lineStyle(2, secondary, 0.85);
      for (const t of tiles) {
        const c = ctx.tileToWorldCenter(t);
        gfx.fillCircle(c.x, c.y, ctx.tileSize * 0.44);
        gfx.strokeCircle(c.x, c.y, ctx.tileSize * 0.44);
      }
      ctx.vfxLayer.add(gfx);

      const wave = ctx.trackVfx(ctx.scene.add.circle(targetPx.x, targetPx.y, 14, color, 0.16));
      wave.setStrokeStyle(3, secondary, 0.95);
      ctx.vfxLayer.add(wave);

      await Promise.all([
        ctx.tweenAsync({ targets: gfx, alpha: 0, duration: 300, ease: 'Cubic.Out' }),
        ctx.tweenAsync({ targets: wave, scale: 2.6, alpha: 0, duration: 290, ease: 'Cubic.Out' }),
      ]);
      safeDestroy(gfx);
      safeDestroy(wave);
      break;
    }

    case 'projectile': {
      const hasSingleMiss = evt.targetOutcomes.length === 1 && evt.targetOutcomes[0]?.hit === false;
      if (!hasSingleMiss) {
        await playProjectileFlight(ctx, casterPx, targetPx, true, color, secondary);
        if (!ctx.isCancelled()) {
          await spawnSparkBurst(ctx, targetPx.x, targetPx.y, color, 8, 22);
        }
      }
      break;
    }

    case 'ground_snare': {
      const rings: Phaser.GameObjects.Arc[] = [];
      const tasks: Promise<void>[] = [];
      for (const t of tiles) {
        const c = ctx.tileToWorldCenter(t);
        const r = ctx.trackVfx(ctx.scene.add.circle(c.x, c.y, 16, color, 0.25));
        r.setStrokeStyle(2.5, secondary, 0.95);
        ctx.vfxLayer.add(r);
        rings.push(r);
        tasks.push(
          ctx.tweenAsync({
            targets: r,
            scale: 1.35,
            alpha: 0,
            duration: 280,
            ease: 'Cubic.Out',
          }),
        );
      }
      await Promise.all(tasks);
      for (const r of rings) safeDestroy(r);
      break;
    }

    case 'melee_strike': {
      const angle = Math.atan2(targetPx.y - casterPx.y, targetPx.x - casterPx.x);
      await playSlashArc(ctx, targetPx.x, targetPx.y, angle, color);
      break;
    }

    case 'heal_pulse': {
      const rings: Phaser.GameObjects.Arc[] = [];
      const tasks: Promise<void>[] = [];
      for (const t of tiles) {
        const c = ctx.tileToWorldCenter(t);
        const ring = ctx.trackVfx(ctx.scene.add.circle(c.x, c.y, 14, color, 0.2));
        ring.setStrokeStyle(2.5, secondary, 0.95);
        ctx.vfxLayer.add(ring);
        rings.push(ring);
        tasks.push(
          ctx.tweenAsync({
            targets: ring,
            scale: 1.9,
            alpha: 0,
            duration: 280,
            ease: 'Cubic.Out',
          }),
        );
      }
      await Promise.all(tasks);
      for (const r of rings) safeDestroy(r);
      break;
    }

    case 'self_aura': {
      const aura = ctx.trackVfx(ctx.scene.add.circle(casterPx.x, casterPx.y, 15, color, 0.22));
      aura.setStrokeStyle(3, secondary, 0.95);
      ctx.vfxLayer.add(aura);
      await ctx.tweenAsync({
        targets: aura,
        scale: 2.1,
        alpha: 0,
        duration: 260,
        ease: 'Cubic.Out',
      });
      safeDestroy(aura);
      break;
    }

    case 'shadow_blink': {
      const streak = ctx.trackVfx(ctx.scene.add.graphics());
      streak.lineStyle(5, color, 0.75);
      streak.lineBetween(casterPx.x, casterPx.y, targetPx.x, targetPx.y);
      ctx.vfxLayer.add(streak);
      await Promise.all([
        ctx.tweenAsync({ targets: streak, alpha: 0, duration: 220 }),
        spawnSparkBurst(ctx, targetPx.x, targetPx.y, secondary, 6, 16),
      ]);
      safeDestroy(streak);
      break;
    }
  }
}

export async function playAbilityStep(
  ctx: VfxContext,
  step: Extract<PlaybackStep, { readonly kind: 'ability' }>,
  onImpact: () => void,
): Promise<void> {
  const { event: evt, missedEvents, consequences } = step;
  const casterRig = ctx.getRig(evt.casterId);
  const casterPx = casterRig
    ? { x: casterRig.root.x, y: casterRig.root.y }
    : ctx.tileToWorldCenter(evt.casterPos);

  if (evt.targetPos.x !== evt.casterPos.x) {
    faceRigToward(casterRig, evt.casterPos.x, evt.targetPos.x);
  }

  spawnFloatingText(ctx.scene, casterPx.x, casterPx.y - 26, evt.abilityName, '#e9d5ff', {
    fontSize: '12px',
    riseY: 22,
    duration: scaledMs(ctx, 880),
  });
  await playRuneCircle(ctx, casterPx.x, casterPx.y, evt.vfxColor, 170);
  if (ctx.isCancelled()) return;

  await playAbilityPatternVfx(ctx, evt);
  if (ctx.isCancelled()) return;

  onImpact();

  const consequenceTasks: Promise<void>[] = [];

  // Animacje uników / rykoszetów / rozproszenia dla celów spudłowanych
  const missList: readonly (AbilityTargetOutcome | Extract<DomainEvent, { readonly type: 'AbilityMissed' }>)[] =
    missedEvents.length > 0
      ? missedEvents
      : evt.targetOutcomes.filter((o) => !o.hit);

  for (const miss of missList) {
    const targetRig = ctx.getRig(miss.targetId);
    const targetPx = targetRig
      ? { x: targetRig.root.x, y: targetRig.root.y }
      : ctx.tileToWorldCenter(miss.targetPos);
    const obstaclePx = miss.coverObstaclePoint
      ? ctx.tilePointToWorld(miss.coverObstaclePoint)
      : miss.coverObstacleTile
        ? ctx.tileToWorldCenter(miss.coverObstacleTile)
        : undefined;
    consequenceTasks.push(
      playMissImpactFeedback(
        ctx,
        casterPx,
        targetPx,
        targetRig,
        miss.missReason ?? 'inaccurate',
        evt.vfxKind !== 'melee_strike',
        obstaclePx,
        miss.missSide ?? 1,
        evt.vfxColor,
      ),
    );
  }

  for (const cons of consequences) {
    if (cons.type === 'DamageDealt') {
      const targetRig = ctx.getRig(cons.targetId);
      const pos = targetRig
        ? { x: targetRig.root.x, y: targetRig.root.y }
        : cons.targetPos
          ? ctx.tileToWorldCenter(cons.targetPos)
          : casterPx;
      flashRigBody(ctx, targetRig, 0xfca5a5, 110);
      if (cons.remainingHpAfter !== undefined) {
        ctx.updateEntityHpBar(cons.targetId, cons.remainingHpAfter, undefined, true);
      }
      const pal = getDamageTypePalette(cons.damageType);
      spawnFloatingText(ctx.scene, pos.x, pos.y - 18, `-${cons.amount}`, pal.css, {
        duration: scaledMs(ctx, 880),
      });
    } else if (cons.type === 'EntityHealed') {
      const targetRig = ctx.getRig(cons.entityId);
      if (targetRig) {
        if (cons.currentHpAfter !== undefined) {
          ctx.updateEntityHpBar(cons.entityId, cons.currentHpAfter, undefined, true);
        }
        spawnFloatingText(
          ctx.scene,
          targetRig.root.x,
          targetRig.root.y - 18,
          `+${cons.amount} PŻ`,
          '#4ade80',
          { duration: scaledMs(ctx, 880) },
        );
      }
    } else if (cons.type === 'StatusApplied') {
      const targetRig = ctx.getRig(cons.entityId);
      if (targetRig) {
        spawnFloatingText(
          ctx.scene,
          targetRig.root.x,
          targetRig.root.y - 28,
          cons.statusId.replace('status:', ''),
          '#c084fc',
          { fontSize: '12px', duration: scaledMs(ctx, 850) },
        );
      }
    } else if (cons.type === 'EntityMoved') {
      consequenceTasks.push(playMoveStep(ctx, cons));
    }
  }

  if (consequenceTasks.length > 0) {
    await Promise.all(consequenceTasks);
  } else {
    await ctx.wait(120);
  }
}

export async function playTelegraphMark(
  ctx: VfxContext,
  evt: Extract<DomainEvent, { readonly type: 'EnemyTelegraphed' }>,
): Promise<void> {
  const pal = getDamageTypePalette(evt.damageType);
  const gfx = ctx.trackVfx(ctx.scene.add.graphics());
  gfx.fillStyle(pal.hex, 0.35);
  gfx.lineStyle(2.5, pal.hex, 0.95);
  for (const tile of evt.tiles) {
    const c = ctx.tileToWorldCenter(tile);
    gfx.fillRect(
      c.x - ctx.tileSize / 2 + 3,
      c.y - ctx.tileSize / 2 + 3,
      ctx.tileSize - 6,
      ctx.tileSize - 6,
    );
    gfx.strokeRect(
      c.x - ctx.tileSize / 2 + 3,
      c.y - ctx.tileSize / 2 + 3,
      ctx.tileSize - 6,
      ctx.tileSize - 6,
    );
  }
  ctx.vfxLayer.add(gfx);

  const first = evt.tiles[0];
  if (first) {
    const c = ctx.tileToWorldCenter(first);
    ctx.panCameraTo(c.x, c.y);
    spawnFloatingText(ctx.scene, c.x, c.y - 18, evt.label, pal.css, {
      fontSize: '12px',
      duration: scaledMs(ctx, 900),
    });
  }

  await ctx.tweenAsync({
    targets: gfx,
    alpha: 0,
    duration: 280,
    ease: 'Cubic.Out',
  });
  safeDestroy(gfx);
}

export async function playTelegraphDetonate(
  ctx: VfxContext,
  step: Extract<PlaybackStep, { readonly kind: 'telegraph_detonate' }>,
  onImpact: () => void,
): Promise<void> {
  const { event: evt, consequences } = step;
  const pal = getDamageTypePalette(evt.damageType);
  const gfx = ctx.trackVfx(ctx.scene.add.graphics());
  gfx.fillStyle(pal.hex, 0.65);
  gfx.lineStyle(3, 0xfef08a, 0.95);
  for (const tile of evt.tiles) {
    const c = ctx.tileToWorldCenter(tile);
    gfx.fillCircle(c.x, c.y, ctx.tileSize * 0.45);
    gfx.strokeCircle(c.x, c.y, ctx.tileSize * 0.45);
  }
  ctx.vfxLayer.add(gfx);

  const first = evt.tiles[0];
  if (first) {
    const c = ctx.tileToWorldCenter(first);
    ctx.panCameraTo(c.x, c.y);
    spawnFloatingText(ctx.scene, c.x, c.y - 20, 'WYBUCH!', '#fb923c', {
      fontSize: '15px',
      duration: scaledMs(ctx, 900),
    });
  }
  ctx.scene.cameras.main.shake(scaledMs(ctx, 140), 0.0045);

  onImpact();

  for (const cons of consequences) {
    if (cons.type === 'DamageDealt') {
      const rig = ctx.getRig(cons.targetId);
      const pos = rig
        ? { x: rig.root.x, y: rig.root.y }
        : cons.targetPos
          ? ctx.tileToWorldCenter(cons.targetPos)
          : undefined;
      flashRigBody(ctx, rig, 0xfca5a5, 110);
      if (cons.remainingHpAfter !== undefined) {
        ctx.updateEntityHpBar(cons.targetId, cons.remainingHpAfter, undefined, true);
      }
      if (pos) {
        spawnFloatingText(ctx.scene, pos.x, pos.y - 18, `-${cons.amount}`, pal.css, {
          duration: scaledMs(ctx, 880),
        });
      }
    } else if (cons.type === 'StatusApplied') {
      const rig = ctx.getRig(cons.entityId);
      if (rig) {
        spawnFloatingText(
          ctx.scene,
          rig.root.x,
          rig.root.y - 28,
          cons.statusId.replace('status:', ''),
          '#c084fc',
          { fontSize: '12px', duration: scaledMs(ctx, 820) },
        );
      }
    }
  }

  await ctx.tweenAsync({
    targets: gfx,
    alpha: 0,
    duration: 280,
    ease: 'Cubic.Out',
  });
  safeDestroy(gfx);
}

export async function playStatusTick(
  ctx: VfxContext,
  step: Extract<PlaybackStep, { readonly kind: 'status_tick' }>,
  onImpact: () => void,
): Promise<void> {
  const { event: evt, consequenceEvent } = step;
  const rig = ctx.getRig(evt.entityId);
  onImpact();

  if (rig) {
    const isHeal = evt.damageOrHeal > 0;
    const colorHex = isHeal ? 0x4ade80 : 0xf97316;
    const colorCss = isHeal ? '#4ade80' : '#fb923c';
    const text = isHeal ? `+${evt.damageOrHeal} PŻ` : `${evt.damageOrHeal}`;

    flashRigBody(ctx, rig, colorHex, 95);
    if (consequenceEvent?.type === 'DamageDealt' && consequenceEvent.remainingHpAfter !== undefined) {
      ctx.updateEntityHpBar(evt.entityId, consequenceEvent.remainingHpAfter, undefined, true);
    } else if (
      consequenceEvent?.type === 'EntityHealed' &&
      consequenceEvent.currentHpAfter !== undefined
    ) {
      ctx.updateEntityHpBar(evt.entityId, consequenceEvent.currentHpAfter, undefined, true);
    }

    spawnFloatingText(ctx.scene, rig.root.x, rig.root.y - 18, text, colorCss, {
      duration: scaledMs(ctx, 850),
    });
    await spawnSparkBurst(ctx, rig.root.x, rig.root.y, colorHex, 5, 14, 190);
    return;
  }

  await ctx.wait(110);
}

export async function playBossPhase(
  ctx: VfxContext,
  step: Extract<PlaybackStep, { readonly kind: 'boss_phase' }>,
  onImpact: () => void,
): Promise<void> {
  const { event: evt } = step;
  const rig = ctx.getRig(evt.bossEntityId);
  onImpact();

  ctx.scene.cameras.main.shake(scaledMs(ctx, 220), 0.0065);

  if (rig) {
    ctx.panCameraTo(rig.root.x, rig.root.y);
    rig.phaseBadge?.setText(`F${evt.phaseIndex + 1}`);
    spawnFloatingText(
      ctx.scene,
      rig.root.x,
      rig.root.y - 34,
      `FAZA: ${evt.title}`,
      '#facc15',
      { fontSize: '15px', scale: 1.1, duration: scaledMs(ctx, 1100) },
    );

    const wave = ctx.trackVfx(ctx.scene.add.circle(rig.root.x, rig.root.y, 16, 0xfacc15, 0.2));
    wave.setStrokeStyle(3, 0xfde047, 0.95);
    ctx.vfxLayer.add(wave);
    await ctx.tweenAsync({
      targets: wave,
      scale: 3.0,
      alpha: 0,
      duration: 340,
      ease: 'Cubic.Out',
    });
    safeDestroy(wave);
    return;
  }

  await ctx.wait(220);
}

export async function playSummonStep(
  ctx: VfxContext,
  evt: Extract<DomainEvent, { readonly type: 'EntitySummoned' }>,
  spawnRigCallback: () => void,
): Promise<void> {
  spawnRigCallback();
  const rig = ctx.getRig(evt.entityId);
  const pos = ctx.tileToWorldCenter(evt.pos);
  ctx.panCameraTo(pos.x, pos.y);

  const ring = ctx.trackVfx(ctx.scene.add.circle(pos.x, pos.y, 14, 0xc084fc, 0.25));
  ring.setStrokeStyle(2.5, 0xe9d5ff, 0.95);
  ctx.vfxLayer.add(ring);

  spawnFloatingText(ctx.scene, pos.x, pos.y - 24, 'PRZYZWANO!', '#c084fc', {
    fontSize: '13px',
    duration: scaledMs(ctx, 900),
  });

  if (rig) {
    // K-3: Animujemy skalę wyłącznie na rig.root, nigdy na bodySprite!
    rig.root.setScale(0.1).setAlpha(0);
    await Promise.all([
      ctx.tweenAsync({
        targets: rig.root,
        scaleX: 1,
        scaleY: 1,
        alpha: 1,
        duration: 260,
        ease: 'Back.Out',
      }),
      ctx.tweenAsync({
        targets: ring,
        scale: 2.0,
        alpha: 0,
        duration: 260,
      }),
    ]);
  } else {
    await ctx.tweenAsync({ targets: ring, scale: 2.0, alpha: 0, duration: 240 });
  }
  safeDestroy(ring);
}

export async function playDefeatStep(
  ctx: VfxContext,
  evt: Extract<DomainEvent, { readonly type: 'EntityDefeated' }>,
  onImpact: () => void,
): Promise<void> {
  const rig = ctx.getRig(evt.entityId);
  const pos = rig ? { x: rig.root.x, y: rig.root.y } : ctx.tileToWorldCenter(evt.pos);

  if (rig) {
    flashRigBody(ctx, rig, 0xef4444, 120);
    await ctx.tweenAsync({
      targets: rig.root,
      alpha: 0,
      y: pos.y + 8,
      duration: 240,
      ease: 'Cubic.In',
    });
  } else {
    await spawnSparkBurst(ctx, pos.x, pos.y, 0xef4444, 6, 16, 180);
  }
  onImpact();
}

export async function playHeroDefeatedStep(
  ctx: VfxContext,
  evt: Extract<DomainEvent, { readonly type: 'HeroDefeated' }>,
  onImpact: () => void,
): Promise<void> {
  const rig = ctx.getRig(evt.entityId);
  const pos = rig
    ? { x: rig.root.x, y: rig.root.y }
    : { x: ctx.scene.scale.width / 2, y: ctx.scene.scale.height / 2 };

  onImpact();

  const overlay = ctx.trackVfx(
    ctx.scene.add
      .rectangle(
        ctx.scene.scale.width / 2,
        ctx.scene.scale.height / 2,
        ctx.scene.scale.width,
        ctx.scene.scale.height,
        0x7f1d1d,
        1,
      )
      .setAlpha(0)
      .setScrollFactor(0),
  );
  ctx.bannerLayer.add(overlay);

  spawnFloatingText(ctx.scene, pos.x, pos.y - 26, 'POLEGŁ!', '#ef4444', {
    fontSize: '18px',
    scale: 1.15,
    duration: scaledMs(ctx, 1100),
  });

  const tasks: Promise<void>[] = [
    ctx.tweenAsync({
      targets: overlay,
      alpha: 0.35,
      duration: 320,
      ease: 'Cubic.Out',
    }),
  ];
  if (rig) {
    tasks.push(
      ctx.tweenAsync({
        targets: rig.root,
        alpha: 0.15,
        y: pos.y + 10,
        duration: 380,
        ease: 'Cubic.In',
      }),
    );
  }
  await Promise.all(tasks);
  if (!ctx.isCancelled()) {
    await ctx.wait(360);
  }
  safeDestroy(overlay);
}

export async function playHarvestStep(
  ctx: VfxContext,
  step: Extract<PlaybackStep, { readonly kind: 'harvest' }>,
  onImpact: () => void,
): Promise<void> {
  const pos = ctx.tileToWorldCenter(step.event.pos);
  const customFloat = step.event.floatingText;
  const label = customFloat?.text ?? 'Zebrano!';
  const color = customFloat?.color ?? '#34d399';
  const parsedHex = /^#[0-9a-fA-F]{6}$/.test(color) ? Number.parseInt(color.slice(1), 16) : 0x34d399;
  onImpact();
  spawnFloatingText(ctx.scene, pos.x, pos.y - 16, label, color, {
    duration: scaledMs(ctx, 880),
  });
  await spawnSparkBurst(ctx, pos.x, pos.y, parsedHex, 7, 18, 220);
}

export async function playSimpleEventStep(
  ctx: VfxContext,
  step: Extract<PlaybackStep, { readonly kind: 'simple_event' }>,
  onImpact: () => void,
): Promise<void> {
  const evt = step.event;
  onImpact();

  switch (evt.type) {
    case 'ArenaCleared': {
      const pos = ctx.tileToWorldCenter(evt.exitPortalPos);
      spawnFloatingText(ctx.scene, pos.x, pos.y - 20, 'ARENA OCZYSZCZONA!', '#fbbf24', {
        fontSize: '15px',
        duration: scaledMs(ctx, 1100),
      });
      await spawnSparkBurst(ctx, pos.x, pos.y, 0xfbbf24, 9, 24, 260);
      break;
    }
    case 'HeroLeveledUp': {
      const rig = ctx.getRig(evt.entityId);
      if (rig) {
        spawnFloatingText(
          ctx.scene,
          rig.root.x,
          rig.root.y - 28,
          `POZIOM ${evt.newLevel}!`,
          '#fde047',
          { fontSize: '16px', duration: scaledMs(ctx, 1050) },
        );
        await spawnShieldRing(ctx, rig.root.x, rig.root.y, 0xfde047);
      }
      break;
    }
    case 'DamageDealt': {
      const rig = ctx.getRig(evt.targetId);
      const pos = rig
        ? { x: rig.root.x, y: rig.root.y }
        : evt.targetPos
          ? ctx.tileToWorldCenter(evt.targetPos)
          : undefined;
      flashRigBody(ctx, rig, 0xfca5a5, 100);
      if (evt.remainingHpAfter !== undefined) {
        ctx.updateEntityHpBar(evt.targetId, evt.remainingHpAfter, undefined, true);
      }
      if (pos) {
        spawnFloatingText(ctx.scene, pos.x, pos.y - 18, `-${evt.amount}`, '#fb923c', {
          duration: scaledMs(ctx, 850),
        });
      }
      await ctx.wait(120);
      break;
    }
    case 'EntityHealed': {
      const rig = ctx.getRig(evt.entityId);
      if (rig) {
        if (evt.currentHpAfter !== undefined) {
          ctx.updateEntityHpBar(evt.entityId, evt.currentHpAfter, undefined, true);
        }
        spawnFloatingText(ctx.scene, rig.root.x, rig.root.y - 18, `+${evt.amount} PŻ`, '#4ade80', {
          duration: scaledMs(ctx, 850),
        });
        await spawnSparkBurst(ctx, rig.root.x, rig.root.y, 0x4ade80, 5, 14, 180);
      }
      break;
    }
    case 'StatusApplied': {
      const rig = ctx.getRig(evt.entityId);
      if (rig) {
        spawnFloatingText(
          ctx.scene,
          rig.root.x,
          rig.root.y - 26,
          evt.statusId.replace('status:', ''),
          '#c084fc',
          { fontSize: '12px', duration: scaledMs(ctx, 820) },
        );
      }
      await ctx.wait(80);
      break;
    }
    case 'WeaponSwitched':
    case 'TileChanged':
    case 'StatusExpired':
      break;
  }
}
