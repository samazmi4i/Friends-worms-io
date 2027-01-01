import { POWERUP_META, WALL_THICKNESS } from '../shared/types.ts';
import type {
  AccessoryType,
  EyeStyle,
  MinimapWorm,
  NetFood,
  NetPowerUp,
  NetWorm,
  WormCustomization,
} from '../shared/types.ts';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [59, 130, 246];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function lerpColor(hexA: string, hexB: string, t: number): string {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  const k = Math.max(0, Math.min(1, t));
  const r = Math.round(r1 + (r2 - r1) * k);
  const g = Math.round(g1 + (g2 - g1) * k);
  const b = Math.round(b1 + (b2 - b1) * k);
  return `rgb(${r},${g},${b})`;
}

export function drawArenaBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  camX: number,
  camY: number,
  zoom: number,
  worldHalfW: number,
  worldHalfH: number,
  time: number,
): void {
  // Deep void outside the giant Death Border Wall
  ctx.fillStyle = '#080C18';
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.scale(zoom, zoom);
  ctx.translate(-camX, -camY);

  // Outer crimson danger pit shadow
  ctx.fillStyle = 'rgba(220, 38, 38, 0.14)';
  ctx.fillRect(
    -worldHalfW - WALL_THICKNESS - 50,
    -worldHalfH - WALL_THICKNESS - 50,
    (worldHalfW + WALL_THICKNESS + 50) * 2,
    (worldHalfH + WALL_THICKNESS + 50) * 2,
  );

  // Vibrant royal-sapphire playable floor (inspired by crisp high-quality Worms Zone feel)
  const floorGrad = ctx.createRadialGradient(
    camX,
    camY,
    60,
    camX,
    camY,
    Math.max(width, height) / Math.max(0.5, zoom),
  );
  floorGrad.addColorStop(0, '#1D74B8');
  floorGrad.addColorStop(0.55, '#155C96');
  floorGrad.addColorStop(1, '#0F4170');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(-worldHalfW, -worldHalfH, worldHalfW * 2, worldHalfH * 2);

  // Subtle geometric grid & depth speckles inside arena
  ctx.save();
  ctx.beginPath();
  ctx.rect(-worldHalfW, -worldHalfH, worldHalfW * 2, worldHalfH * 2);
  ctx.clip();

  const viewHalfW = width / (2 * zoom) + 140;
  const viewHalfH = height / (2 * zoom) + 140;
  const step = 110;
  const startX = Math.max(-worldHalfW, Math.floor((camX - viewHalfW) / step) * step);
  const endX = Math.min(worldHalfW, Math.ceil((camX + viewHalfW) / step) * step);
  const startY = Math.max(-worldHalfH, Math.floor((camY - viewHalfH) / step) * step);
  const endY = Math.min(worldHalfH, Math.ceil((camY + viewHalfH) / step) * step);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let x = startX; x <= endX; x += step) {
    ctx.moveTo(x, startY);
    ctx.lineTo(x, endY);
  }
  for (let y = startY; y <= endY; y += step) {
    ctx.moveTo(startX, y);
    ctx.lineTo(endX, y);
  }
  ctx.stroke();

  // Subtle floating dust specks for smooth parallax speed feel
  ctx.fillStyle = 'rgba(186, 230, 253, 0.16)';
  for (let x = startX; x <= endX; x += step) {
    for (let y = startY; y <= endY; y += step) {
      const hash = Math.abs(Math.sin(x * 0.013 + y * 0.027) * 43758.5453) % 1;
      if (hash > 0.45) {
        const ox = (hash - 0.5) * 68;
        const oy = ((hash * 3.7) % 1 - 0.5) * 68;
        ctx.beginPath();
        ctx.arc(x + ox, y + oy, 2.2 + hash * 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();

  // === GIANT IMPENETRABLE DEATH BORDER WALL ===
  const pulse = 0.78 + Math.sin(time * 4.2) * 0.22;
  const W = worldHalfW;
  const H = worldHalfH;
  const T = WALL_THICKNESS;

  // Solid dark steel border bands on all 4 sides
  ctx.fillStyle = '#1E1118';
  ctx.fillRect(-W - T, -H - T, (W + T) * 2, T); // Top
  ctx.fillRect(-W - T, H, (W + T) * 2, T); // Bottom
  ctx.fillRect(-W - T, -H, T, H * 2); // Left
  ctx.fillRect(W, -H, T, H * 2); // Right

  // Diagonal red/amber hazard stripes along visible border sections
  const stripeGap = 86;
  ctx.fillStyle = `rgba(239, 68, 68, ${0.72 * pulse + 0.18})`;

  // Top & Bottom stripes
  const minStripeX = Math.max(-W - T, Math.floor((camX - viewHalfW) / stripeGap) * stripeGap);
  const maxStripeX = Math.min(W + T, Math.ceil((camX + viewHalfW) / stripeGap) * stripeGap);
  if (Math.abs(camY - -H) < viewHalfH + T + 80) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(-W - T, -H - T, (W + T) * 2, T);
    ctx.clip();
    for (let x = minStripeX - T; x <= maxStripeX + T; x += stripeGap) {
      ctx.beginPath();
      ctx.moveTo(x, -H);
      ctx.lineTo(x + 34, -H);
      ctx.lineTo(x + 34 + T * 0.7, -H - T);
      ctx.lineTo(x + T * 0.7, -H - T);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
  if (Math.abs(camY - H) < viewHalfH + T + 80) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(-W - T, H, (W + T) * 2, T);
    ctx.clip();
    for (let x = minStripeX - T; x <= maxStripeX + T; x += stripeGap) {
      ctx.beginPath();
      ctx.moveTo(x, H + T);
      ctx.lineTo(x + 34, H + T);
      ctx.lineTo(x + 34 + T * 0.7, H);
      ctx.lineTo(x + T * 0.7, H);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // Left & Right stripes
  const minStripeY = Math.max(-H, Math.floor((camY - viewHalfH) / stripeGap) * stripeGap);
  const maxStripeY = Math.min(H, Math.ceil((camY + viewHalfH) / stripeGap) * stripeGap);
  if (Math.abs(camX - -W) < viewHalfW + T + 80) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(-W - T, -H, T, H * 2);
    ctx.clip();
    for (let y = minStripeY - T; y <= maxStripeY + T; y += stripeGap) {
      ctx.beginPath();
      ctx.moveTo(-W - T, y);
      ctx.lineTo(-W - T, y + 34);
      ctx.lineTo(-W, y + 34 + T * 0.7);
      ctx.lineTo(-W, y + T * 0.7);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
  if (Math.abs(camX - W) < viewHalfW + T + 80) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(W, -H, T, H * 2);
    ctx.clip();
    for (let y = minStripeY - T; y <= maxStripeY + T; y += stripeGap) {
      ctx.beginPath();
      ctx.moveTo(W, y);
      ctx.lineTo(W, y + 34);
      ctx.lineTo(W + T, y + 34 + T * 0.7);
      ctx.lineTo(W + T, y + T * 0.7);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // Glowing inner crimson laser rail right on the lethal collision boundary
  ctx.strokeStyle = `rgba(248, 113, 113, ${0.45 * pulse})`;
  ctx.lineWidth = 24;
  ctx.strokeRect(-W, -H, W * 2, H * 2);

  ctx.strokeStyle = '#FF3B5C';
  ctx.lineWidth = 8;
  ctx.strokeRect(-W, -H, W * 2, H * 2);

  ctx.strokeStyle = '#FEF08A';
  ctx.lineWidth = 2.2;
  ctx.strokeRect(-W - T, -H - T, (W + T) * 2, (H + T) * 2);

  // Corner warning beacons
  const corners: Array<[number, number]> = [
    [-W - T / 2, -H - T / 2],
    [W + T / 2, -H - T / 2],
    [-W - T / 2, H + T / 2],
    [W + T / 2, H + T / 2],
  ];
  for (const [cx, cy] of corners) {
    ctx.fillStyle = `rgba(251, 191, 36, ${0.45 + pulse * 0.5})`;
    ctx.beginPath();
    ctx.arc(cx, cy, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  ctx.restore();
}

export function drawFoodItem(ctx: CanvasRenderingContext2D, food: NetFood, time: number): void {
  const pulse = 1 + Math.sin(time * 3.2 + food.phase) * 0.08;
  const r = food.radius * pulse;

  ctx.save();
  ctx.translate(food.x, food.y);

  // Soft ambient contact shadow
  ctx.fillStyle = 'rgba(7, 24, 48, 0.28)';
  ctx.beginPath();
  ctx.ellipse(0, r * 0.65, r * 0.85, r * 0.34, 0, 0, Math.PI * 2);
  ctx.fill();

  if (food.category === 'node') {
    // Luminous energy crystal core
    const [cr, cg, cb] = hexToRgb(food.color);
    const g = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r * 2.1);
    g.addColorStop(0, `rgba(${cr},${cg},${cb},0.65)`);
    g.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r * 2.1, 0, Math.PI * 2);
    ctx.fill();

    ctx.rotate(time * 1.4 + food.phase);
    ctx.fillStyle = food.color;
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.15);
    ctx.lineTo(r * 0.92, 0);
    ctx.lineTo(0, r * 1.15);
    ctx.lineTo(-r * 0.92, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.38, 0, Math.PI * 2);
    ctx.fill();
  } else if (food.category === 'trail') {
    // Vibrant glossy death orb matching eliminated worm's skin
    const [cr, cg, cb] = hexToRgb(food.color);
    const g = ctx.createRadialGradient(0, 0, r * 0.15, 0, 0, r * 2.0);
    g.addColorStop(0, `rgba(${cr},${cg},${cb},0.62)`);
    g.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r * 2.0, 0, Math.PI * 2);
    ctx.fill();

    const sphere = ctx.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.12, 0, 0, r);
    sphere.addColorStop(0, '#FFFFFF');
    sphere.addColorStop(0.28, food.color);
    sphere.addColorStop(1, food.secondaryColor);
    ctx.fillStyle = sphere;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  } else if (food.category === 'sweet') {
    ctx.rotate(Math.sin(time * 1.4 + food.phase) * 0.18);
    if (food.variant === 0) {
      // Pizza slice!
      ctx.beginPath();
      ctx.moveTo(0, -r * 1.15);
      ctx.lineTo(r * 1.0, r * 0.85);
      ctx.quadraticCurveTo(0, r * 1.25, -r * 1.0, r * 0.85);
      ctx.closePath();
      ctx.fillStyle = '#FACC15';
      ctx.fill();
      ctx.strokeStyle = '#92400E';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      // Crust
      ctx.strokeStyle = '#D97706';
      ctx.lineWidth = Math.max(4, r * 0.38);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-r * 0.92, r * 0.78);
      ctx.quadraticCurveTo(0, r * 1.12, r * 0.92, r * 0.78);
      ctx.stroke();
      // Pepperoni
      ctx.fillStyle = '#DC2626';
      ctx.beginPath();
      ctx.arc(-r * 0.25, r * 0.25, r * 0.24, 0, Math.PI * 2);
      ctx.arc(r * 0.28, r * 0.15, r * 0.2, 0, Math.PI * 2);
      ctx.arc(0, -r * 0.35, r * 0.19, 0, Math.PI * 2);
      ctx.fill();
    } else if (food.variant === 1) {
      // Swiss Cheese wedge
      ctx.fillStyle = '#FDE047';
      ctx.strokeStyle = '#B45309';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(-r * 1.0, r * 0.6);
      ctx.lineTo(0, -r * 0.95);
      ctx.lineTo(r * 1.0, r * 0.6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#D97706';
      ctx.beginPath();
      ctx.arc(-r * 0.26, r * 0.2, r * 0.18, 0, Math.PI * 2);
      ctx.arc(r * 0.26, r * 0.18, r * 0.14, 0, Math.PI * 2);
      ctx.arc(0, -r * 0.22, r * 0.13, 0, Math.PI * 2);
      ctx.fill();
    } else if (food.variant === 2) {
      // Glazed Donut
      ctx.fillStyle = '#F59E0B';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.96, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#EC4899';
      ctx.beginPath();
      ctx.arc(0, -r * 0.08, r * 0.88, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#155C96';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.32, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FEF08A';
      ctx.fillRect(-r * 0.55, -r * 0.5, 4, 2);
      ctx.fillRect(r * 0.28, -r * 0.45, 4, 2);
      ctx.fillRect(-r * 0.1, r * 0.45, 4, 2);
    } else {
      // Star candy
      ctx.fillStyle = food.color;
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = (i * Math.PI) / 5 - Math.PI / 2;
        const rad = i % 2 === 0 ? r * 1.12 : r * 0.5;
        const px = Math.cos(a) * rad;
        const py = Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  } else {
    // Rich juicy Fruit sprites matching screenshot vibe!
    const v = food.variant % 7;
    if (v === 0 || v === 1) {
      // Golden-Green or Red Apple
      const g = ctx.createRadialGradient(-r * 0.32, -r * 0.35, r * 0.1, 0, 0, r);
      g.addColorStop(0, v === 0 ? '#F7FEE7' : '#FECACA');
      g.addColorStop(0.28, v === 0 ? '#D9F99D' : '#F87171');
      g.addColorStop(0.7, v === 0 ? '#A3E635' : '#DC2626');
      g.addColorStop(1, v === 0 ? '#4D7C0F' : '#7F1D1D');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, r * 0.06, r * 0.94, 0, Math.PI * 2);
      ctx.fill();
      // Stem
      ctx.strokeStyle = '#78350F';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.72);
      ctx.quadraticCurveTo(r * 0.14, -r * 1.2, r * 0.3, -r * 1.18);
      ctx.stroke();
      // Leaf
      ctx.fillStyle = '#22C55E';
      ctx.beginPath();
      ctx.ellipse(-r * 0.3, -r * 0.96, r * 0.36, r * 0.2, -0.45, 0, Math.PI * 2);
      ctx.fill();
      // Glossy highlight
      ctx.fillStyle = 'rgba(255,255,255,0.68)';
      ctx.beginPath();
      ctx.ellipse(-r * 0.36, -r * 0.22, r * 0.22, r * 0.32, -0.4, 0, Math.PI * 2);
      ctx.fill();
    } else if (v === 2) {
      // Twin glossy Cherries
      ctx.strokeStyle = '#15803D';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-r * 0.45, r * 0.2);
      ctx.quadraticCurveTo(-r * 0.1, -r * 1.0, r * 0.15, -r * 1.05);
      ctx.moveTo(r * 0.45, r * 0.32);
      ctx.quadraticCurveTo(r * 0.38, -r * 0.7, r * 0.15, -r * 1.05);
      ctx.stroke();
      for (const [cx, cy] of [
        [-r * 0.46, r * 0.3],
        [r * 0.46, r * 0.38],
      ]) {
        const g = ctx.createRadialGradient(cx - 2, cy - 3, 1, cx, cy, r * 0.56);
        g.addColorStop(0, '#FECDD3');
        g.addColorStop(0.35, '#E11D48');
        g.addColorStop(1, '#881337');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.54, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (v === 3) {
      // Plump Tomato with green calyx
      const g = ctx.createRadialGradient(-r * 0.3, -r * 0.25, r * 0.1, 0, 0, r);
      g.addColorStop(0, '#FCA5A5');
      g.addColorStop(0.35, '#EF4444');
      g.addColorStop(1, '#991B1B');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(0, r * 0.08, r * 1.0, r * 0.86, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#16A34A';
      for (let i = 0; i < 5; i++) {
        ctx.save();
        ctx.translate(0, -r * 0.62);
        ctx.rotate((i * Math.PI * 2) / 5);
        ctx.beginPath();
        ctx.ellipse(0, -r * 0.25, r * 0.16, r * 0.32, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    } else if (v === 4) {
      // Broccoli
      ctx.fillStyle = '#86EFAC';
      ctx.beginPath();
      ctx.roundRect(-r * 0.28, r * 0.1, r * 0.56, r * 0.82, 4);
      ctx.fill();
      ctx.fillStyle = '#16A34A';
      ctx.beginPath();
      ctx.arc(-r * 0.45, -r * 0.1, r * 0.45, 0, Math.PI * 2);
      ctx.arc(r * 0.45, -r * 0.1, r * 0.45, 0, Math.PI * 2);
      ctx.arc(0, -r * 0.42, r * 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#22C55E';
      ctx.beginPath();
      ctx.arc(-r * 0.2, -r * 0.32, r * 0.28, 0, Math.PI * 2);
      ctx.arc(r * 0.22, -r * 0.25, r * 0.25, 0, Math.PI * 2);
      ctx.fill();
    } else if (v === 5) {
      // Mushroom
      ctx.fillStyle = '#FEF3C7';
      ctx.beginPath();
      ctx.roundRect(-r * 0.34, r * 0.05, r * 0.68, r * 0.85, 5);
      ctx.fill();
      const g = ctx.createRadialGradient(-r * 0.25, -r * 0.4, 2, 0, -r * 0.2, r);
      g.addColorStop(0, '#D97706');
      g.addColorStop(1, '#78350F');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, r * 0.06, r * 0.94, Math.PI, 0, false);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#FDE68A';
      ctx.beginPath();
      ctx.arc(-r * 0.35, -r * 0.3, r * 0.16, 0, Math.PI * 2);
      ctx.arc(r * 0.28, -r * 0.38, r * 0.14, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Citrus Orange
      const g = ctx.createRadialGradient(-r * 0.3, -r * 0.3, 2, 0, 0, r);
      g.addColorStop(0, '#FEF08A');
      g.addColorStop(0.35, '#FB923C');
      g.addColorStop(1, '#C2410C');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.94, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#16A34A';
      ctx.beginPath();
      ctx.ellipse(r * 0.15, -r * 0.92, r * 0.34, r * 0.16, -0.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

export function drawPowerUpOrb(ctx: CanvasRenderingContext2D, pu: NetPowerUp, time: number): void {
  const meta = POWERUP_META[pu.type];
  const [cr, cg, cb] = hexToRgb(meta.color);
  const pulse = 1 + Math.sin(time * 4.2 + pu.phase) * 0.1;
  const r = 21 * pulse;

  ctx.save();
  ctx.translate(pu.x, pu.y);

  const g = ctx.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 2.2);
  g.addColorStop(0, `rgba(${cr},${cg},${cb},0.65)`);
  g.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, r * 2.2, 0, Math.PI * 2);
  ctx.fill();

  // Rotating ring
  ctx.save();
  ctx.rotate(time * 2 + pu.phase);
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 2.4;
  ctx.setLineDash([7, 6]);
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.25, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Glossy circle badge
  ctx.fillStyle = meta.color;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 2.8;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (pu.type === 'magnet') {
    ctx.beginPath();
    ctx.arc(0, -1, 7.5, Math.PI, 0, true);
    ctx.lineTo(7.5, -7);
    ctx.moveTo(-7.5, -1);
    ctx.lineTo(-7.5, -7);
    ctx.stroke();
  } else if (pu.type === 'shield') {
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(8, -5);
    ctx.lineTo(7, 3);
    ctx.lineTo(0, 9);
    ctx.lineTo(-7, 3);
    ctx.lineTo(-8, -5);
    ctx.closePath();
    ctx.stroke();
  } else if (pu.type === 'surge') {
    ctx.beginPath();
    ctx.moveTo(2, -9.5);
    ctx.lineTo(-6, 1);
    ctx.lineTo(0, 1);
    ctx.lineTo(-2, 9.5);
    ctx.lineTo(6, -1);
    ctx.lineTo(0, -1);
    ctx.closePath();
    ctx.fill();
  } else if (pu.type === 'zoom') {
    ctx.beginPath();
    ctx.arc(-2, -2, 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(2.5, 2.5);
    ctx.lineTo(8, 8);
    ctx.stroke();
  } else {
    ctx.font = '800 14px Outfit, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('2×', 0, 1);
  }

  ctx.restore();
}

export function drawWorm(
  ctx: CanvasRenderingContext2D,
  worm: NetWorm,
  time: number,
  isSelf: boolean,
  showName = true,
): void {
  const segs = worm.segments;
  const count = Math.floor(segs.length / 2);
  if (count < 2) return;

  const { primaryColor, secondaryColor, pattern, eyeStyle, accessory } = worm.customization;
  const baseR = worm.radius;
  const isBoosting = worm.boosting;

  ctx.save();

  // Magnet field aura on head
  if (worm.effects.magnet > 0) {
    const hx = segs[0];
    const hy = segs[1];
    const pulse = 0.65 + Math.sin(time * 7) * 0.3;
    ctx.strokeStyle = `rgba(96, 165, 250, ${0.42 * pulse})`;
    ctx.lineWidth = 2.8;
    ctx.setLineDash([12, 10]);
    ctx.beginPath();
    ctx.arc(hx, hy, baseR + 58 + Math.sin(time * 5) * 9, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Boosting / Surge electric trail ribbon beneath worm body
  if (isBoosting || worm.effects.surge > 0 || worm.isLeader) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = count - 1; i >= 0; i--) {
      const x = segs[i * 2];
      const y = segs[i * 2 + 1];
      if (i === count - 1) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle =
      worm.effects.surge > 0
        ? 'rgba(52, 211, 153, 0.5)'
        : isBoosting
          ? 'rgba(255, 255, 255, 0.42)'
          : 'rgba(251, 191, 36, 0.28)';
    ctx.lineWidth = baseR * 2.55;
    ctx.stroke();
    ctx.restore();
  }

  // Ground shadow pass for lush depth
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = count - 1; i >= 0; i--) {
    const x = segs[i * 2];
    const y = segs[i * 2 + 1] + 5;
    if (i === count - 1) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = 'rgba(7, 20, 44, 0.34)';
  ctx.lineWidth = baseR * 2.1;
  ctx.stroke();
  ctx.restore();

  // Outer crisp rim pass (gives worms Zone-style high-contrast silhouette!)
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = count - 1; i >= 0; i--) {
    const x = segs[i * 2];
    const y = segs[i * 2 + 1];
    if (i === count - 1) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = worm.isTeammate
    ? '#34D399'
    : worm.isFriend
      ? '#38BDF8'
      : isSelf
        ? '#FFFFFF'
        : 'rgba(255, 255, 255, 0.85)';
  ctx.lineWidth = baseR * 2.18;
  ctx.stroke();
  ctx.restore();

  // Glossy 3D-shaded segments tail → head
  for (let i = count - 1; i >= 0; i--) {
    const x = segs[i * 2];
    const y = segs[i * 2 + 1];
    const progress = i / Math.max(1, count - 1);
    const taper = progress > 0.76 ? 1 - (progress - 0.76) * 1.2 : 1;
    const r = Math.max(5, baseR * taper);

    let fill = primaryColor;
    if (pattern === 'stripes') {
      fill = Math.floor(i / 2) % 2 === 0 ? primaryColor : secondaryColor;
    } else if (pattern === 'gradient') {
      fill = lerpColor(primaryColor, secondaryColor, progress);
    } else if (pattern === 'galaxy') {
      const wave = 0.5 + 0.5 * Math.sin(i * 0.34 - time * 3.6);
      fill = lerpColor(primaryColor, secondaryColor, wave);
    } else if (pattern === 'chevron') {
      fill = i % 3 === 0 ? secondaryColor : primaryColor;
    } else if (pattern === 'scales') {
      fill = i % 2 === 0 ? primaryColor : lerpColor(primaryColor, '#0B1224', 0.22);
    }

    const [cr, cg, cb] = hexToRgb(fill);
    const segGrad = ctx.createRadialGradient(x - r * 0.32, y - r * 0.32, r * 0.1, x, y, r);
    segGrad.addColorStop(0, `rgb(${Math.min(255, cr + 72)},${Math.min(255, cg + 72)},${Math.min(255, cb + 72)})`);
    segGrad.addColorStop(0.58, fill);
    segGrad.addColorStop(1, `rgb(${Math.max(0, cr - 45)},${Math.max(0, cg - 45)},${Math.max(0, cb - 45)})`);
    ctx.fillStyle = segGrad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    // Surface pattern details
    if (pattern === 'dots' && i % 3 === 1 && i > 0) {
      ctx.fillStyle = secondaryColor;
      ctx.beginPath();
      ctx.arc(x, y, r * 0.42, 0, Math.PI * 2);
      ctx.fill();
    } else if (pattern === 'scales' && i % 2 === 0 && i > 0) {
      const px = segs[(i - 1) * 2];
      const py = segs[(i - 1) * 2 + 1];
      const ang = Math.atan2(py - y, px - x);
      ctx.strokeStyle = secondaryColor;
      ctx.lineWidth = Math.max(1.6, r * 0.16);
      ctx.beginPath();
      ctx.arc(x, y, r * 0.65, ang - 0.85, ang + 0.85);
      ctx.stroke();
    } else if (pattern === 'galaxy' && i % 4 === 2 && i > 0) {
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(x + Math.sin(i * 2.1) * r * 0.34, y + Math.cos(i * 1.7) * r * 0.34, Math.max(1.5, r * 0.14), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const hx = segs[0];
  const hy = segs[1];

  // AI Lunge telegraph pulse
  if (worm.telegraph > 0) {
    ctx.strokeStyle = `rgba(251, 191, 36, ${Math.min(1, worm.telegraph * 2.2)})`;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(hx, hy, baseR + 12 + (1 - worm.telegraph) * 8, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Active Shield / Spawn Protection Bubble
  if (worm.effects.shield > 0 || worm.spawnShield > 0) {
    const isReal = worm.effects.shield > 0;
    const blink = !isReal && worm.spawnShield < 0.8 ? 0.5 + 0.5 * Math.sin(time * 24) : 1;
    ctx.strokeStyle = isReal
      ? `rgba(56, 189, 248, ${0.9 * blink})`
      : `rgba(255, 255, 255, ${0.65 * blink})`;
    ctx.fillStyle = isReal ? 'rgba(56, 189, 248, 0.18)' : 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(hx, hy, baseR + 9.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Expressive big cartoon eyes
  drawWormEyes(ctx, hx, hy, baseR, worm.angle, eyeStyle, worm.isBot && worm.telegraph > 0);

  if (accessory !== 'none') {
    drawAccessory(ctx, hx, hy, baseR, worm.angle, accessory, time);
  }

  if (worm.isLeader && accessory !== 'crown') {
    drawFloatingLeaderCrown(ctx, hx, hy - baseR - 25 + Math.sin(time * 4) * 2.5);
  }

  if (showName) {
    const tag = worm.isTeammate ? '★ ' : worm.isFriend ? '● ' : '';
    ctx.font = isSelf
      ? '800 13.5px "Plus Jakarta Sans", sans-serif'
      : '700 12.5px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    const labelY = hy - baseR - (accessory !== 'none' ? 16 : 11);
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(7, 15, 34, 0.9)';
    ctx.strokeText(`${tag}${worm.name}`, hx, labelY);
    ctx.fillStyle = worm.isTeammate
      ? '#6EE7B7'
      : worm.isFriend
        ? '#7DD3FC'
        : worm.isLeader
          ? '#FDE047'
          : '#FFFFFF';
    ctx.fillText(`${tag}${worm.name}`, hx, labelY);
  }

  ctx.restore();
}

export function drawWormEyes(
  ctx: CanvasRenderingContext2D,
  hx: number,
  hy: number,
  r: number,
  angle: number,
  eyeStyle: EyeStyle,
  isTelegraphing = false,
): void {
  ctx.save();
  ctx.translate(hx, hy);
  ctx.rotate(angle);

  const forward = r * 0.44;
  const spread = r * 0.42;
  const eyeR = Math.max(4.4, r * 0.34);

  if (eyeStyle === 'visor') {
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.roundRect(forward - eyeR * 0.72, -spread - eyeR * 0.65, eyeR * 1.48, (spread + eyeR * 0.65) * 2, eyeR * 0.6);
    ctx.fill();
    ctx.fillStyle = isTelegraphing ? '#FBBF24' : '#22D3EE';
    ctx.beginPath();
    ctx.roundRect(forward - eyeR * 0.38, -spread - eyeR * 0.35, eyeR * 0.8, (spread + eyeR * 0.35) * 2, eyeR * 0.35);
    ctx.fill();
    ctx.restore();
    return;
  }

  for (const side of [-1, 1]) {
    const ex = forward;
    const ey = side * spread;

    if (eyeStyle === 'wink' && side === 1) {
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = Math.max(2.2, r * 0.16);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(ex, ey, eyeR * 0.65, -Math.PI * 0.4, Math.PI * 0.4);
      ctx.stroke();
      continue;
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(ex, ey, eyeR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    const pupilR = eyeStyle === 'cute' ? eyeR * 0.64 : eyeR * 0.52;
    ctx.fillStyle = isTelegraphing ? '#DC2626' : '#0F172A';
    ctx.beginPath();
    ctx.arc(ex + eyeR * 0.28, ey, pupilR, 0, Math.PI * 2);
    ctx.fill();

    if (eyeStyle === 'starry') {
      ctx.fillStyle = '#FDE047';
      ctx.beginPath();
      ctx.arc(ex + eyeR * 0.18, ey - eyeR * 0.2, eyeR * 0.3, 0, Math.PI * 2);
      ctx.fill();
    } else if (eyeStyle === 'cute') {
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(ex + eyeR * 0.12, ey - eyeR * 0.24, eyeR * 0.28, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(ex + eyeR * 0.38, ey + eyeR * 0.24, eyeR * 0.15, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(ex + eyeR * 0.18, ey - eyeR * 0.22, eyeR * 0.22, 0, Math.PI * 2);
      ctx.fill();
    }

    if (eyeStyle === 'angry') {
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = Math.max(2.4, r * 0.15);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ex + eyeR * 0.9, ey + side * eyeR * 0.6);
      ctx.lineTo(ex - eyeR * 0.72, ey - side * eyeR * 0.45);
      ctx.stroke();
    } else if (eyeStyle === 'sleepy') {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
      ctx.beginPath();
      ctx.arc(ex, ey, eyeR, Math.PI * 0.5, Math.PI * 1.5);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawFloatingLeaderCrown(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = '#FBBF24';
  ctx.strokeStyle = '#92400E';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-8, 5);
  ctx.lineTo(-9, -4);
  ctx.lineTo(-3, 0);
  ctx.lineTo(0, -7);
  ctx.lineTo(3, 0);
  ctx.lineTo(9, -4);
  ctx.lineTo(8, 5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

export function drawAccessory(
  ctx: CanvasRenderingContext2D,
  hx: number,
  hy: number,
  r: number,
  angle: number,
  accessory: AccessoryType,
  time: number,
): void {
  ctx.save();
  ctx.translate(hx, hy);
  ctx.rotate(angle);
  const back = -r * 0.3;

  switch (accessory) {
    case 'crown': {
      ctx.translate(back, 0);
      ctx.rotate(Math.PI / 2);
      ctx.fillStyle = '#FBBF24';
      ctx.strokeStyle = '#92400E';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(-r * 0.58, r * 0.24);
      ctx.lineTo(-r * 0.68, -r * 0.45);
      ctx.lineTo(-r * 0.22, -r * 0.08);
      ctx.lineTo(0, -r * 0.62);
      ctx.lineTo(r * 0.22, -r * 0.08);
      ctx.lineTo(r * 0.68, -r * 0.45);
      ctx.lineTo(r * 0.58, r * 0.24);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#EF4444';
      ctx.beginPath();
      ctx.arc(0, -r * 0.02, r * 0.12, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'tophat': {
      ctx.translate(back, 0);
      ctx.rotate(Math.PI / 2);
      ctx.fillStyle = '#1E293B';
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(0, r * 0.1, r * 0.78, r * 0.28, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillRect(-r * 0.46, -r * 0.76, r * 0.92, r * 0.85);
      ctx.fillStyle = '#EF4444';
      ctx.fillRect(-r * 0.46, -r * 0.14, r * 0.92, r * 0.2);
      break;
    }
    case 'wizard': {
      ctx.translate(back, 0);
      ctx.rotate(Math.PI / 2);
      ctx.fillStyle = '#4C1D95';
      ctx.strokeStyle = '#C084FC';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(0, r * 0.1, r * 0.84, r * 0.3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-r * 0.55, r * 0.05);
      ctx.lineTo(0, -r * 1.15);
      ctx.lineTo(r * 0.55, r * 0.05);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FDE047';
      ctx.beginPath();
      ctx.arc(0, -r * 0.48, r * 0.14, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'halo': {
      const floatOff = Math.sin(time * 4.5) * 2;
      ctx.translate(back - 4, 0);
      ctx.rotate(Math.PI / 2);
      ctx.strokeStyle = '#FDE047';
      ctx.lineWidth = Math.max(2.4, r * 0.2);
      ctx.shadowColor = '#FBBF24';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.ellipse(0, -r * 0.65 + floatOff, r * 0.62, r * 0.22, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 'party': {
      ctx.translate(back, 0);
      ctx.rotate(Math.PI / 2);
      ctx.fillStyle = '#EC4899';
      ctx.beginPath();
      ctx.moveTo(-r * 0.5, r * 0.15);
      ctx.lineTo(0, -r * 0.95);
      ctx.lineTo(r * 0.5, r * 0.15);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#FDE047';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-r * 0.3, -r * 0.25);
      ctx.lineTo(r * 0.3, -r * 0.25);
      ctx.stroke();
      ctx.fillStyle = '#22D3EE';
      ctx.beginPath();
      ctx.arc(0, -r * 0.98, r * 0.18, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'horns': {
      ctx.fillStyle = '#EF4444';
      ctx.strokeStyle = '#7F1D1D';
      ctx.lineWidth = 1.4;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(back + r * 0.1, side * r * 0.48);
        ctx.quadraticCurveTo(back - r * 0.55, side * r * 0.9, back - r * 0.1, side * r * 1.1);
        ctx.quadraticCurveTo(back - r * 0.15, side * r * 0.65, back + r * 0.32, side * r * 0.62);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      break;
    }
    case 'headphones': {
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = Math.max(2.6, r * 0.18);
      ctx.beginPath();
      ctx.arc(back, 0, r * 0.88, Math.PI * 0.5, Math.PI * 1.5);
      ctx.stroke();
      ctx.fillStyle = '#22D3EE';
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.roundRect(back - r * 0.26, side * r * 0.72 - r * 0.22, r * 0.52, r * 0.44, r * 0.18);
        ctx.fill();
      }
      break;
    }
  }
  ctx.restore();
}

export function drawMinimap(
  canvas: HTMLCanvasElement,
  worldHalfW: number,
  worldHalfH: number,
  worms: MinimapWorm[],
  powerUps: NetPowerUp[],
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = canvas.clientWidth || 128;
  const h = canvas.clientHeight || 84;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);

  // Dark royal sapphire radar box
  ctx.fillStyle = 'rgba(7, 29, 56, 0.82)';
  ctx.fillRect(0, 0, w, h);

  // Giant Red Death Border Frame
  ctx.strokeStyle = '#FF3B5C';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, w - 3, h - 3);

  const scaleX = (w - 10) / (worldHalfW * 2);
  const scaleY = (h - 10) / (worldHalfH * 2);
  const cx = w / 2;
  const cy = h / 2;

  // Power-ups as crisp colored squares
  for (const pu of powerUps) {
    ctx.fillStyle = POWERUP_META[pu.type].color;
    ctx.fillRect(cx + pu.x * scaleX - 1.5, cy + pu.y * scaleY - 1.5, 3, 3);
  }

  // Worms
  for (const m of worms) {
    if (m.isSelf) continue;
    const mx = cx + m.x * scaleX;
    const my = cy + m.y * scaleY;
    ctx.fillStyle = m.isTeammate
      ? '#34D399'
      : m.isFriend
        ? '#38BDF8'
        : m.isLeader
          ? '#FBBF24'
          : 'rgba(255, 255, 255, 0.65)';
    const r = m.isTeammate || m.isFriend || m.isLeader ? 3.1 : 1.9;
    ctx.beginPath();
    ctx.arc(mx, my, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Self bright lime/green beacon (just like reference screenshot!)
  const self = worms.find((m) => m.isSelf);
  if (self) {
    const sx = cx + self.x * scaleX;
    const sy = cy + self.y * scaleY;
    ctx.fillStyle = '#4ADE80';
    ctx.beginPath();
    ctx.arc(sx, sy, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  ctx.restore();
}

export function buildPreviewWorm(customization: WormCustomization, time: number): NetWorm {
  const count = 20;
  const segs: number[] = [];
  for (let i = 0; i < count; i++) {
    const x = 96 - i * 11.5;
    const y = Math.sin(i * 0.42 - time * 3.8) * 18;
    segs.push(x, y);
  }
  const dy = Math.cos(0 * 0.42 - time * 3.8) * 18 * -0.42;
  const angle = Math.atan2(dy, 11.5);
  return {
    id: 'preview',
    playerId: null,
    teamCode: null,
    name: '',
    isBot: false,
    customization,
    segments: segs,
    angle,
    radius: 20,
    score: 120,
    length: count,
    kills: 0,
    boosting: false,
    boostEnergy: 1,
    effects: { magnet: 0, shield: 0, surge: 0, double: 0, zoom: 0 },
    telegraph: 0,
    spawnShield: 0,
    isLeader: false,
    isFriend: false,
    isTeammate: false,
  };
}
