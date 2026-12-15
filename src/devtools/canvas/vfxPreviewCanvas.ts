import type { AbilityVfxKind, AbilityVfxSpec } from '../../game/core/shared/baseTypes';
import { hexToRgba } from './canvas2dSurface';

export const ALL_ABILITY_VFX_KINDS: readonly AbilityVfxKind[] = [
  'projectile',
  'beam',
  'cone',
  'aoe_burst',
  'melee_strike',
  'ground_snare',
  'self_aura',
  'heal_pulse',
  'shadow_blink',
] as const;

export interface VfxPreviewWidget {
  readonly element: HTMLElement;
  setSpec(spec: AbilityVfxSpec): void;
  replay(): void;
  destroy(): void;
}

function drawSceneBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  casterX: number,
  casterY: number,
  targetX: number,
  targetY: number,
  ghostCasterAlpha = 1,
): void {
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#0c1322';
  ctx.fillRect(0, 0, w, h);

  // Siatka taktyczna w tle
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
  ctx.lineWidth = 1;
  const step = 28;
  for (let x = step / 2; x < w; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = step / 2; y < h; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Rzucający (po lewej)
  ctx.save();
  ctx.globalAlpha = ghostCasterAlpha;
  ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(casterX, casterY, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Cel (po prawej)
  ctx.fillStyle = 'rgba(248, 113, 113, 0.22)';
  ctx.strokeStyle = '#f87171';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(targetX, targetY, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

function renderVfxFrame(
  ctx: CanvasRenderingContext2D,
  spec: AbilityVfxSpec,
  progress: number,
  w: number,
  h: number,
): void {
  const casterX = 48;
  const casterY = h * 0.55;
  const targetX = w - 48;
  const targetY = h * 0.55;
  const primary = spec.color;
  const secondary = spec.secondaryColor ?? 0xf8fafc;
  const t = Math.max(0, Math.min(1, progress));

  const casterAlpha = spec.kind === 'shadow_blink' ? (t < 0.45 ? 1 - t * 1.6 : 0.25) : 1;
  drawSceneBackdrop(ctx, w, h, casterX, casterY, targetX, targetY, casterAlpha);

  switch (spec.kind) {
    case 'projectile': {
      if (t < 0.72) {
        const flight = t / 0.72;
        const px = casterX + (targetX - casterX) * flight;
        const py = casterY - Math.sin(flight * Math.PI) * 14;
        ctx.strokeStyle = hexToRgba(primary, 0.55);
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(Math.max(casterX, px - 24), casterY - Math.sin(Math.max(0, flight - 0.12) * Math.PI) * 14);
        ctx.lineTo(px, py);
        ctx.stroke();

        ctx.fillStyle = hexToRgba(primary, 0.45);
        ctx.beginPath();
        ctx.arc(px, py, 9, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = hexToRgba(secondary, 0.98);
        ctx.beginPath();
        ctx.arc(px, py, 4.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const impact = (t - 0.72) / 0.28;
        ctx.strokeStyle = hexToRgba(primary, 1 - impact);
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(targetX, targetY, 8 + impact * 22, 0, Math.PI * 2);
        ctx.stroke();

        for (let i = 0; i < 6; i += 1) {
          const ang = (Math.PI * 2 * i) / 6;
          const dist = 6 + impact * 24;
          ctx.fillStyle = hexToRgba(secondary, 1 - impact);
          ctx.beginPath();
          ctx.arc(targetX + Math.cos(ang) * dist, targetY + Math.sin(ang) * dist, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }

    case 'beam': {
      const fade = t < 0.2 ? t / 0.2 : t > 0.75 ? (1 - t) / 0.25 : 1;
      const pulse = 1 + Math.sin(t * Math.PI * 6) * 0.22;
      ctx.strokeStyle = hexToRgba(primary, 0.55 * fade);
      ctx.lineWidth = 14 * pulse;
      ctx.beginPath();
      ctx.moveTo(casterX, casterY);
      ctx.lineTo(targetX, targetY);
      ctx.stroke();

      ctx.strokeStyle = hexToRgba(secondary, 0.95 * fade);
      ctx.lineWidth = 4.5 * pulse;
      ctx.beginPath();
      ctx.moveTo(casterX, casterY);
      ctx.lineTo(targetX, targetY);
      ctx.stroke();

      ctx.fillStyle = hexToRgba(secondary, 0.85 * fade);
      ctx.beginPath();
      ctx.arc(targetX, targetY, 10 * pulse, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'cone': {
      const spread = 0.42;
      const reach = (targetX - casterX) * Math.min(1, t * 1.35);
      const alpha = t > 0.7 ? (1 - t) / 0.3 : 0.75;
      ctx.fillStyle = hexToRgba(primary, 0.32 * alpha);
      ctx.strokeStyle = hexToRgba(secondary, 0.85 * alpha);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(casterX, casterY);
      ctx.arc(casterX, casterY, Math.max(12, reach), -spread, spread);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      for (let i = 0; i < 8; i += 1) {
        const frac = ((i * 0.13 + t * 1.1) % 1);
        const ang = ((i % 5) - 2) * 0.16;
        const r = 16 + frac * (targetX - casterX);
        ctx.fillStyle = hexToRgba(secondary, (1 - frac) * 0.9);
        ctx.beginPath();
        ctx.arc(casterX + Math.cos(ang) * r, casterY + Math.sin(ang) * r, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'aoe_burst': {
      const r = 8 + t * 40;
      const alpha = 1 - t * 0.85;
      ctx.fillStyle = hexToRgba(primary, 0.25 * alpha);
      ctx.beginPath();
      ctx.arc(targetX, targetY, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = hexToRgba(primary, 0.95 * alpha);
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(targetX, targetY, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = hexToRgba(secondary, 0.8 * alpha);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(targetX, targetY, r * 0.62, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }

    case 'melee_strike': {
      const lunge = t < 0.35 ? t / 0.35 : Math.max(0, 1 - (t - 0.35) / 0.45);
      const sx = casterX + (targetX - casterX - 24) * lunge;
      ctx.fillStyle = hexToRgba(primary, 0.4);
      ctx.beginPath();
      ctx.arc(sx, casterY, 10, 0, Math.PI * 2);
      ctx.fill();

      if (t >= 0.25) {
        const slashT = Math.min(1, (t - 0.25) / 0.55);
        const alpha = 1 - slashT * 0.85;
        ctx.strokeStyle = hexToRgba(primary, alpha);
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(targetX, targetY, 22 + slashT * 6, -1.1, 1.1);
        ctx.stroke();

        ctx.strokeStyle = hexToRgba(secondary, alpha);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(targetX, targetY, 20 + slashT * 6, -0.8, 0.8);
        ctx.stroke();
      }
      break;
    }

    case 'ground_snare': {
      const grow = Math.min(1, t * 1.8);
      const fade = t > 0.78 ? (1 - t) / 0.22 : 1;
      ctx.strokeStyle = hexToRgba(primary, 0.9 * fade);
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(targetX, targetY + 6, 26 * grow, 12 * grow, 0, 0, Math.PI * 2);
      ctx.stroke();

      for (let i = -2; i <= 2; i += 1) {
        const bx = targetX + i * 7;
        const spikeH = Math.sin(Math.min(1, t * 2) * Math.PI) * 18 + 8 * grow;
        ctx.strokeStyle = hexToRgba(i % 2 === 0 ? primary : secondary, 0.9 * fade);
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(bx, targetY + 8);
        ctx.lineTo(bx + i * 2, targetY + 8 - spikeH);
        ctx.stroke();
      }
      break;
    }

    case 'self_aura': {
      const alpha = 1 - t * 0.65;
      const rot = t * Math.PI * 1.5;
      const radius = 16 + Math.sin(t * Math.PI) * 12;
      ctx.strokeStyle = hexToRgba(primary, alpha);
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(casterX, casterY, radius, 0, Math.PI * 2);
      ctx.stroke();

      for (let i = 0; i < 4; i += 1) {
        const a = rot + (Math.PI / 2) * i;
        ctx.fillStyle = hexToRgba(secondary, alpha);
        ctx.beginPath();
        ctx.arc(casterX + Math.cos(a) * radius, casterY + Math.sin(a) * radius, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'heal_pulse': {
      const alpha = 1 - t * 0.7;
      ctx.strokeStyle = hexToRgba(primary, alpha);
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(casterX, casterY, 12 + t * 24, 0, Math.PI * 2);
      ctx.stroke();

      for (let i = 0; i < 4; i += 1) {
        const offsetX = (i - 1.5) * 9;
        const py = casterY + 8 - ((t + i * 0.18) % 1) * 34;
        ctx.strokeStyle = hexToRgba(i % 2 === 0 ? primary : secondary, alpha);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(casterX + offsetX - 3, py);
        ctx.lineTo(casterX + offsetX + 3, py);
        ctx.moveTo(casterX + offsetX, py - 3);
        ctx.lineTo(casterX + offsetX, py + 3);
        ctx.stroke();
      }
      break;
    }

    case 'shadow_blink': {
      if (t < 0.45) {
        const p = t / 0.45;
        ctx.strokeStyle = hexToRgba(primary, 1 - p);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(casterX, casterY, 10 + p * 18, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        const p = (t - 0.45) / 0.55;
        const arriveX = targetX - 24;
        ctx.strokeStyle = hexToRgba(secondary, (1 - p) * 0.75);
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(casterX, casterY);
        ctx.lineTo(arriveX, targetY);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = hexToRgba(primary, 0.55);
        ctx.strokeStyle = hexToRgba(secondary, 0.95);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(arriveX, targetY, 10 + (1 - p) * 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      break;
    }
  }
}

/**
 * Tworzy interaktywny podgląd animacji Canvas 2D dla dowolnego z 9 wariantów `AbilityVfxKind`.
 */
export function createVfxPreviewWidget(
  initialSpec: AbilityVfxSpec,
  width = 276,
  height = 112,
): VfxPreviewWidget {
  let currentSpec: AbilityVfxSpec = initialSpec;
  let rafId: number | null = null;
  let startTimeMs = 0;
  const durationMs = 950;

  const wrapper = document.createElement('div');
  wrapper.className = 'dev-card';

  const header = document.createElement('div');
  header.className = 'dev-row-between';

  const title = document.createElement('span');
  title.className = 'dev-card-title';
  title.textContent = `Podgląd VFX (${initialSpec.kind})`;

  const replayBtn = document.createElement('button');
  replayBtn.type = 'button';
  replayBtn.className = 'dev-btn dev-btn-sm dev-btn-primary';
  replayBtn.textContent = 'Odtwórz';

  header.append(title, replayBtn);

  const stage = document.createElement('div');
  stage.className = 'dev-canvas-stage';

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  stage.appendChild(canvas);

  wrapper.append(header, stage);

  const ctx = canvas.getContext('2d');

  const stopAnim = () => {
    if (rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  const play = () => {
    stopAnim();
    if (!ctx) return;
    if (typeof requestAnimationFrame !== 'function') {
      renderVfxFrame(ctx, currentSpec, 0.5, width, height);
      return;
    }
    startTimeMs = performance.now();
    const tick = (now: number) => {
      const elapsed = now - startTimeMs;
      const progress = Math.min(1, elapsed / durationMs);
      renderVfxFrame(ctx, currentSpec, progress, width, height);
      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        rafId = null;
      }
    };
    rafId = requestAnimationFrame(tick);
  };

  replayBtn.addEventListener('click', play);
  play();

  return {
    element: wrapper,
    setSpec(spec: AbilityVfxSpec) {
      currentSpec = spec;
      title.textContent = `Podgląd VFX (${spec.kind})`;
      play();
    },
    replay: play,
    destroy: stopAnim,
  };
}
