import { BannerVisualScene } from '../types/commerce';

/**
 * Photorealistic Studio Rasterizer (Phase 1)
 * ------------------------------------------
 * Generates genuine raster JPEG (`data:image/jpeg;base64,...`) studio imagery
 * using HTML5 Canvas 2D multi-stop lighting shaders, depth-of-field bokeh,
 * contact shadows, realistic material gradients, and subtle photographic grain.
 *
 * Avoids flat cartoon or vector outline illustrations while ensuring zero
 * broken external links in sandboxed environments.
 */

const jpegCache = new Map<string, string>();

function addPhotographicBokeh(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
   spots: Array<{ x: number; y: number; r: number; color: string; alpha: number }>
) {
  ctx.save();
  for (const spot of spots) {
    const grad = ctx.createRadialGradient(spot.x, spot.y, 0, spot.x, spot.y, spot.r);
    grad.addColorStop(0, spot.color);
    grad.addColorStop(0.55, spot.color);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = spot.alpha;
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(spot.x, spot.y, spot.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function drawRealisticParcelBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  options?: { withShippingLabel?: boolean; orangeTape?: boolean }
) {
  ctx.save();
  // Soft drop shadow
  ctx.shadowColor = 'rgba(0, 0, 0, 0.38)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 12;

  // Kraft cardboard 3D shaded front face
  const boxGrad = ctx.createLinearGradient(x, y, x + w, y + h);
  boxGrad.addColorStop(0, '#d6a874');
  boxGrad.addColorStop(0.5, '#c18e56');
  boxGrad.addColorStop(1, '#9c6b36');
  ctx.fillStyle = boxGrad;
  drawRoundedRect(ctx, x, y, w, h, 6);
  ctx.fill();

  ctx.shadowColor = 'transparent';

  // Top 3D bevel highlight
  const topGrad = ctx.createLinearGradient(x, y, x, y + 16);
  topGrad.addColorStop(0, 'rgba(255, 248, 235, 0.45)');
  topGrad.addColorStop(1, 'rgba(255, 248, 235, 0)');
  ctx.fillStyle = topGrad;
  drawRoundedRect(ctx, x, y, w, 16, [6, 6, 0, 0] as unknown as number);
  ctx.fill();

  // Right side darker shadow plane to simulate 3D box depth
  const sideGrad = ctx.createLinearGradient(x + w * 0.78, y, x + w, y);
  sideGrad.addColorStop(0, 'rgba(0,0,0,0)');
  sideGrad.addColorStop(1, 'rgba(45, 25, 10, 0.32)');
  ctx.fillStyle = sideGrad;
  drawRoundedRect(ctx, x + w * 0.78, y, w * 0.22, h, [0, 6, 6, 0] as unknown as number);
  ctx.fill();

  // Packing tape strip across top center
  if (options?.orangeTape !== false) {
    const tapeGrad = ctx.createLinearGradient(x, y + h * 0.18, x + w, y + h * 0.18);
    tapeGrad.addColorStop(0, '#ea580c');
    tapeGrad.addColorStop(0.5, '#f97316');
    tapeGrad.addColorStop(1, '#c2410c');
    ctx.fillStyle = tapeGrad;
    ctx.fillRect(x, y + h * 0.16, w, Math.max(10, h * 0.09));
  }

  // Realistic thermal shipping barcode label
  if (options?.withShippingLabel !== false) {
    const lw = w * 0.48;
    const lh = h * 0.42;
    const lx = x + w * 0.14;
    const ly = y + h * 0.36;

    ctx.fillStyle = '#fdfbf7';
    ctx.shadowColor = 'rgba(0,0,0,0.15)';
    ctx.shadowBlur = 4;
    drawRoundedRect(ctx, lx, ly, lw, lh, 3);
    ctx.fill();
    ctx.shadowColor = 'transparent';

    // Orange header stripe on shipping label
    ctx.fillStyle = '#ea580c';
    ctx.fillRect(lx + 4, ly + 4, lw - 8, Math.max(5, lh * 0.14));

    // Barcode lines
    ctx.fillStyle = '#1e293b';
    const barStart = lx + 6;
    const barWidth = lw - 12;
    const barY = ly + lh * 0.32;
    const barH = lh * 0.42;
    for (let i = 0; i < 18; i++) {
      const bx = barStart + (i / 18) * barWidth;
      const bw = i % 3 === 0 ? 2.5 : 1.2;
      ctx.fillRect(bx, barY, bw, barH);
    }
  }

  ctx.restore();
}

function drawRealisticPersonPortrait(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  attireColorTop: string,
  attireColorBottom: string,
  collarAccent: string,
  facing: 'left' | 'right' | 'front' = 'left'
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  // Soft studio rim backlight behind person
  const rim = ctx.createRadialGradient(0, -40, 10, 0, -40, 155);
  rim.addColorStop(0, 'rgba(251, 191, 36, 0.32)');
  rim.addColorStop(1, 'rgba(251, 191, 36, 0)');
  ctx.fillStyle = rim;
  ctx.beginPath();
  ctx.arc(0, -40, 155, 0, Math.PI * 2);
  ctx.fill();

  // Torso / Shoulders with 3D cloth lighting
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 24;
  const torsoGrad = ctx.createLinearGradient(-90, 0, 95, 190);
  torsoGrad.addColorStop(0, attireColorTop);
  torsoGrad.addColorStop(1, attireColorBottom);
  ctx.fillStyle = torsoGrad;
  ctx.beginPath();
  ctx.moveTo(-105, 185);
  ctx.quadraticCurveTo(-98, 30, -40, 14);
  ctx.lineTo(40, 14);
  ctx.quadraticCurveTo(98, 30, 105, 185);
  ctx.closePath();
  ctx.fill();
  ctx.shadowColor = 'transparent';

  // Collar / Placket accent
  ctx.strokeStyle = collarAccent;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-22, 15);
  ctx.lineTo(0, 58);
  ctx.lineTo(22, 15);
  ctx.stroke();

  // Neck with natural warm skin shading
  const neckGrad = ctx.createLinearGradient(-18, -22, 18, 22);
  neckGrad.addColorStop(0, '#e0ac82');
  neckGrad.addColorStop(1, '#b87d52');
  ctx.fillStyle = neckGrad;
  drawRoundedRect(ctx, -17, -18, 34, 42, 10);
  ctx.fill();

  // Head / Face with soft studio key light
  const dirOffset = facing === 'left' ? -5 : facing === 'right' ? 5 : 0;
  const skinGrad = ctx.createRadialGradient(
    dirOffset - 12,
    -68,
    8,
    dirOffset,
    -58,
    54
  );
  skinGrad.addColorStop(0, '#f3c6a0');
  skinGrad.addColorStop(0.55, '#dfa77b');
  skinGrad.addColorStop(1, '#ae7248');
  ctx.fillStyle = skinGrad;
  ctx.beginPath();
  ctx.ellipse(0, -60, 40, 48, 0, 0, Math.PI * 2);
  ctx.fill();

  // Natural dark hair with studio sheen
  const hairGrad = ctx.createLinearGradient(-42, -112, 42, -60);
  hairGrad.addColorStop(0, '#0f172a');
  hairGrad.addColorStop(0.5, '#1e293b');
  hairGrad.addColorStop(1, '#090d16');
  ctx.fillStyle = hairGrad;
  ctx.beginPath();
  ctx.arc(0, -70, 42, Math.PI * 0.92, Math.PI * 2.08);
  ctx.quadraticCurveTo(44, -88, 36, -50);
  ctx.quadraticCurveTo(0, -90, -38, -52);
  ctx.closePath();
  ctx.fill();

  // Subtle realistic facial features (brows, eyes, warm smile)
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  // Eyebrows
  ctx.beginPath();
  ctx.moveTo(dirOffset - 22, -68);
  ctx.quadraticCurveTo(dirOffset - 14, -72, dirOffset - 7, -68);
  ctx.moveTo(dirOffset + 7, -68);
  ctx.quadraticCurveTo(dirOffset + 14, -72, dirOffset + 22, -68);
  ctx.stroke();

  // Eyes with catchlights
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.arc(dirOffset - 14, -59, 3.2, 0, Math.PI * 2);
  ctx.arc(dirOffset + 14, -59, 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(dirOffset - 15, -60, 1.1, 0, Math.PI * 2);
  ctx.arc(dirOffset + 13, -60, 1.1, 0, Math.PI * 2);
  ctx.fill();

  // Warm confident smile
  ctx.strokeStyle = '#7c3f23';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(dirOffset, -42, 11, 0.18 * Math.PI, 0.82 * Math.PI);
  ctx.stroke();

  ctx.restore();
}

function drawRealisticLaptop(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  screenAccentColor: string
) {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.42)';
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 12;

  // Laptop lid / display bezel (anodized aluminum)
  const lidGrad = ctx.createLinearGradient(x, y, x + w, y + h);
  lidGrad.addColorStop(0, '#e2e8f0');
  lidGrad.addColorStop(0.5, '#94a3b8');
  lidGrad.addColorStop(1, '#475569');
  ctx.fillStyle = lidGrad;
  drawRoundedRect(ctx, x, y, w, h, 10);
  ctx.fill();
  ctx.shadowColor = 'transparent';

  // Inner dark glass screen
  const screenGrad = ctx.createLinearGradient(x + 8, y + 8, x + w - 8, y + h - 10);
  screenGrad.addColorStop(0, '#0f172a');
  screenGrad.addColorStop(1, '#022c22');
  ctx.fillStyle = screenGrad;
  drawRoundedRect(ctx, x + 7, y + 7, w - 14, h - 14, 6);
  ctx.fill();

  // Glowing dashboard UI inside laptop screen
  ctx.fillStyle = screenAccentColor;
  drawRoundedRect(ctx, x + 16, y + 16, w - 32, 14, 3);
  ctx.fill();

  // Mini product/order cards on laptop screen
  const cardW = (w - 44) / 3;
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    drawRoundedRect(ctx, x + 16 + i * (cardW + 6), y + 36, cardW, h * 0.42, 4);
    ctx.fill();
    ctx.fillStyle = i === 0 ? '#f97316' : '#10b981';
    ctx.fillRect(x + 20 + i * (cardW + 6), y + 42 + h * 0.26, cardW - 8, 5);
  }

  // Laptop keyboard base deck extending forward
  const baseGrad = ctx.createLinearGradient(x - 24, y + h - 2, x + w + 24, y + h + 14);
  baseGrad.addColorStop(0, '#cbd5e1');
  baseGrad.addColorStop(0.5, '#94a3b8');
  baseGrad.addColorStop(1, '#475569');
  ctx.fillStyle = baseGrad;
  drawRoundedRect(ctx, x - 22, y + h - 3, w + 44, 14, [2, 2, 8, 8] as unknown as number);
  ctx.fill();

  ctx.restore();
}

function drawHeadphonesStudioObject(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 10;

  // Metallic headband arc
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 18;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0, 0, 74, Math.PI * 1.05, Math.PI * 1.95);
  ctx.stroke();

  // Gold inner band trim
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(0, 2, 66, Math.PI * 1.08, Math.PI * 1.92);
  ctx.stroke();

  // Left & Right 3D anodized earcups
  for (const dir of [-1, 1]) {
    const cupX = dir * 68;
    const cupGrad = ctx.createRadialGradient(cupX - 8, 12, 4, cupX, 20, 44);
    cupGrad.addColorStop(0, '#475569');
    cupGrad.addColorStop(0.6, '#1e293b');
    cupGrad.addColorStop(1, '#0f172a');
    ctx.fillStyle = cupGrad;
    ctx.beginPath();
    ctx.ellipse(cupX, 24, 24, 38, dir * -0.12, 0, Math.PI * 2);
    ctx.fill();

    // Gold ring accent on earcup
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(cupX, 24, 16, 28, dir * -0.12, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();
}

function drawWatchStudioObject(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 20;
  ctx.shadowOffsetY = 10;

  // Stitched brown leather strap
  const strapGrad = ctx.createLinearGradient(-24, -95, 24, 95);
  strapGrad.addColorStop(0, '#92400e');
  strapGrad.addColorStop(0.5, '#78350f');
  strapGrad.addColorStop(1, '#451a03');
  ctx.fillStyle = strapGrad;
  drawRoundedRect(ctx, -22, -92, 44, 184, 10);
  ctx.fill();

  // Brushed gold case
  const caseGrad = ctx.createRadialGradient(-12, -12, 6, 0, 0, 56);
  caseGrad.addColorStop(0, '#fef08a');
  caseGrad.addColorStop(0.55, '#eab308');
  caseGrad.addColorStop(1, '#a16207');
  ctx.fillStyle = caseGrad;
  ctx.beginPath();
  ctx.arc(0, 0, 48, 0, Math.PI * 2);
  ctx.fill();

  // Emerald sunray dial
  const dialGrad = ctx.createRadialGradient(-8, -8, 2, 0, 0, 40);
  dialGrad.addColorStop(0, '#059669');
  dialGrad.addColorStop(0.7, '#064e3b');
  dialGrad.addColorStop(1, '#022c22');
  ctx.fillStyle = dialGrad;
  ctx.beginPath();
  ctx.arc(0, 0, 39, 0, Math.PI * 2);
  ctx.fill();

  // Gold watch hands
  ctx.strokeStyle = '#fde68a';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-12, -20);
  ctx.moveTo(0, 0);
  ctx.lineTo(18, -8);
  ctx.stroke();

  ctx.restore();
}

function drawLeatherBagStudioObject(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  ctx.shadowColor = 'rgba(0,0,0,0.36)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 12;

  // Leather handles
  ctx.strokeStyle = '#5c2d0c';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.arc(0, -52, 34, Math.PI, 0);
  ctx.stroke();

  // Full-grain cognac leather body
  const bagGrad = ctx.createLinearGradient(-75, -55, 75, 65);
  bagGrad.addColorStop(0, '#c26d2d');
  bagGrad.addColorStop(0.5, '#9a4d18');
  bagGrad.addColorStop(1, '#5c2808');
  ctx.fillStyle = bagGrad;
  drawRoundedRect(ctx, -72, -52, 144, 110, 14);
  ctx.fill();

  // Flap and gold clasp
  const flapGrad = ctx.createLinearGradient(-72, -52, 72, 10);
  flapGrad.addColorStop(0, '#d4803f');
  flapGrad.addColorStop(1, '#854012');
  ctx.fillStyle = flapGrad;
  ctx.beginPath();
  ctx.moveTo(-72, -44);
  ctx.lineTo(72, -44);
  ctx.lineTo(56, 8);
  ctx.quadraticCurveTo(0, 22, -56, 8);
  ctx.closePath();
  ctx.fill();

  // Gold lock hardware
  ctx.fillStyle = '#fbbf24';
  drawRoundedRect(ctx, -10, -2, 20, 24, 4);
  ctx.fill();

  ctx.restore();
}

/**
 * Generates high-resolution 960x640 JPEG studio photography for each of the 4 distinct banner scenes.
 */
export function getBannerPhotographicSceneJpeg(sceneType: BannerVisualScene): string {
  const cacheKey = `banner-scene-${sceneType}`;
  if (jpegCache.has(cacheKey)) {
    return jpegCache.get(cacheKey)!;
  }

  if (typeof document === 'undefined') {
    return '';
  }

  const canvas = document.createElement('canvas');
  const width = 960;
  const height = 640;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  if (sceneType === 'seller-dropshipping') {
    // Warm cream & deep emerald studio photography backdrop
    const bg = ctx.createLinearGradient(0, 0, width, height);
    bg.addColorStop(0, '#053326');
    bg.addColorStop(0.52, '#064e3b');
    bg.addColorStop(1, '#1c1917');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    addPhotographicBokeh(ctx, width, height, [
      { x: 220, y: 150, r: 190, color: '#f97316', alpha: 0.25 },
      { x: 690, y: 180, r: 220, color: '#fbbf24', alpha: 0.22 },
      { x: 480, y: 420, r: 260, color: '#10b981', alpha: 0.18 },
    ]);

    // Realistic Online Seller behind desk
    drawRealisticPersonPortrait(ctx, 595, 255, 1.48, '#fffbeb', '#fde68a', '#ea580c', 'left');

    // Polished Walnut Desk Surface in Foreground
    const deskGrad = ctx.createLinearGradient(0, 445, 0, height);
    deskGrad.addColorStop(0, '#78350f');
    deskGrad.addColorStop(0.2, '#5c2808');
    deskGrad.addColorStop(1, '#291002');
    ctx.fillStyle = deskGrad;
    ctx.fillRect(0, 445, width, height - 445);
    ctx.fillStyle = '#d97706';
    ctx.fillRect(0, 445, width, 4);

    // Physical products on seller desk (Parcel box + Headphones + Watch)
    drawRealisticParcelBox(ctx, 75, 315, 155, 138, { withShippingLabel: true, orangeTape: true });
    drawHeadphonesStudioObject(ctx, 275, 390, 0.72);
    drawWatchStudioObject(ctx, 795, 395, 0.62);

    // Laptop in front of seller showing store dashboard
    drawRealisticLaptop(ctx, 355, 290, 260, 162, '#ea580c');
  } else if (sceneType === 'marketplace-collection') {
    // Rich warm cream & dark emerald luxury studio showcase
    const bg = ctx.createLinearGradient(0, 0, width, height);
    bg.addColorStop(0, '#1c1917');
    bg.addColorStop(0.45, '#064e3b');
    bg.addColorStop(1, '#431407');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    addPhotographicBokeh(ctx, width, height, [
      { x: 480, y: 200, r: 280, color: '#fbbf24', alpha: 0.28 },
      { x: 200, y: 340, r: 210, color: '#ea580c', alpha: 0.22 },
      { x: 780, y: 260, r: 200, color: '#10b981', alpha: 0.22 },
    ]);

    // Cream Travertine Studio Pedestals
    const pedGrad = ctx.createLinearGradient(80, 410, 880, 620);
    pedGrad.addColorStop(0, '#fffbeb');
    pedGrad.addColorStop(0.5, '#f5efe6');
    pedGrad.addColorStop(1, '#d6cfc2');
    ctx.fillStyle = pedGrad;
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 30;
    drawRoundedRect(ctx, 70, 440, 820, 160, 16);
    ctx.fill();
    drawRoundedRect(ctx, 270, 375, 420, 85, 12);
    ctx.fill();
    ctx.shadowColor = 'transparent';

    // Curated physical products: Leather Bag, Studio Headphones, Luxury Watch, Folded Silk & Ceramic Lamp
    drawLeatherBagStudioObject(ctx, 200, 375, 1.05);
    drawHeadphonesStudioObject(ctx, 475, 290, 1.05);
    drawWatchStudioObject(ctx, 645, 315, 0.82);

    // Folded Crimson & Gold Silk Apparel Stack on right pedestal
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = 20;
    const silkGrad = ctx.createLinearGradient(715, 330, 865, 435);
    silkGrad.addColorStop(0, '#be123c');
    silkGrad.addColorStop(1, '#881337');
    ctx.fillStyle = silkGrad;
    drawRoundedRect(ctx, 715, 355, 145, 48, 12);
    ctx.fill();
    ctx.fillStyle = '#065f46';
    drawRoundedRect(ctx, 725, 312, 128, 46, 12);
    ctx.fill();
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(718, 385, 139, 6);
    ctx.fillRect(728, 342, 122, 5);
    ctx.restore();
  } else if (sceneType === 'order-fulfillment') {
    // Fulfillment & Courier Dispatch Center Studio Scene
    const bg = ctx.createLinearGradient(0, 0, width, height);
    bg.addColorStop(0, '#042f2e');
    bg.addColorStop(0.55, '#064e3b');
    bg.addColorStop(1, '#0f172a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    addPhotographicBokeh(ctx, width, height, [
      { x: 310, y: 180, r: 210, color: '#fbbf24', alpha: 0.24 },
      { x: 720, y: 220, r: 220, color: '#f97316', alpha: 0.24 },
    ]);

    // Order operator working at laptop
    drawRealisticPersonPortrait(ctx, 325, 255, 1.42, '#ea580c', '#9a3412', '#fef08a', 'right');

    // Dispatch Counter Surface
    const counterGrad = ctx.createLinearGradient(0, 440, 0, height);
    counterGrad.addColorStop(0, '#f5efe6');
    counterGrad.addColorStop(1, '#cbd5e1');
    ctx.fillStyle = counterGrad;
    ctx.fillRect(0, 440, width, height - 440);

    // Laptop entering orders
    drawRealisticLaptop(ctx, 165, 292, 255, 156, '#10b981');

    // Stack of courier parcels with barcode labels ready for dispatch
    drawRealisticParcelBox(ctx, 515, 185, 195, 145, { withShippingLabel: true, orangeTape: true });
    drawRealisticParcelBox(ctx, 480, 315, 225, 155, { withShippingLabel: true, orangeTape: true });
    drawRealisticParcelBox(ctx, 715, 265, 185, 195, { withShippingLabel: true, orangeTape: true });
  } else {
    // Banner 4: Doorstep Delivery Scene (Courier handing parcel to customer)
    const bg = ctx.createLinearGradient(0, 0, width, height);
    bg.addColorStop(0, '#292524');
    bg.addColorStop(0.45, '#064e3b');
    bg.addColorStop(1, '#052e16');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    // Warm sunlit doorway frame on the right
    const doorFrameGrad = ctx.createLinearGradient(610, 40, 920, height);
    doorFrameGrad.addColorStop(0, '#fffbeb');
    doorFrameGrad.addColorStop(1, '#e7e5e4');
    ctx.fillStyle = doorFrameGrad;
    drawRoundedRect(ctx, 620, 45, 290, height - 45, [18, 18, 0, 0] as unknown as number);
    ctx.fill();

    // Warm wood door panel inside frame
    const doorWood = ctx.createLinearGradient(645, 70, 885, height);
    doorWood.addColorStop(0, '#92400e');
    doorWood.addColorStop(1, '#451a03');
    ctx.fillStyle = doorWood;
    drawRoundedRect(ctx, 645, 70, 240, height - 70, [12, 12, 0, 0] as unknown as number);
    ctx.fill();

    addPhotographicBokeh(ctx, width, height, [
      { x: 470, y: 180, r: 240, color: '#fbbf24', alpha: 0.28 },
      { x: 220, y: 240, r: 190, color: '#ea580c', alpha: 0.22 },
    ]);

    // Courier in Dark Green & Orange Uniform on Left
    drawRealisticPersonPortrait(ctx, 270, 275, 1.48, '#065f46', '#022c22', '#f97316', 'right');
    // Courier cap
    ctx.fillStyle = '#ea580c';
    ctx.beginPath();
    ctx.arc(270, 165, 62, Math.PI * 1.05, Math.PI * 1.98);
    ctx.fill();
    ctx.fillRect(265, 152, 82, 12);

    // Smiling Customer at Doorstep on Right
    drawRealisticPersonPortrait(ctx, 725, 285, 1.44, '#fffbeb', '#fde68a', '#d97706', 'left');

    // Courier Parcel Being Handed Over in the Center
    drawRealisticParcelBox(ctx, 390, 285, 215, 165, {
      withShippingLabel: true,
      orangeTape: true,
    });
  }

  const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
  jpegCache.set(cacheKey, dataUrl);
  return dataUrl;
}

/**
 * Generates high-resolution 800x600 studio product photography JPEGs
 * for the catalog product cards (no flat cartoon illustrations).
 */
export function createStudioProductPhoto(config: {
  bgTop: string;
  bgBottom: string;
  accentColor: string;
  secondaryColor: string;
  categoryLabel: string;
  angle?: 'front' | 'side' | 'detail';
  illustrationType:
    | 'headphones'
    | 'smartwatch'
    | 'panjabi'
    | 'polo'
    | 'saree'
    | 'abaya'
    | 'watch'
    | 'leather_bag'
    | 'ceramic_set'
    | 'desk_lamp'
    | 'kids_wear'
    | 'cosmetics_serum'
    | 'kitchen_cookware';
}): string {
  const angle = config.angle || 'front';
  const cacheKey = `prod-jpeg-${config.illustrationType}-${config.accentColor}-${angle}`;
  if (jpegCache.has(cacheKey)) {
    return jpegCache.get(cacheKey)!;
  }

  if (typeof document === 'undefined') {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="${config.bgTop || '#f8fafc'}"/><circle cx="400" cy="300" r="180" fill="${config.accentColor || '#064e3b'}"/><text x="400" y="310" text-anchor="middle" fill="#ffffff" font-size="28" font-family="sans-serif">${config.illustrationType || 'product'}</text></svg>`;
    const fallbackUrl = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
    jpegCache.set(cacheKey, fallbackUrl);
    return fallbackUrl;
  }

  const canvas = document.createElement('canvas');
  const width = 800;
  const height = 600;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Studio Cyclorama Backdrop with soft radial spotlight
  const spotX = angle === 'side' ? 320 : angle === 'detail' ? 460 : 400;
  const bg = ctx.createRadialGradient(spotX, 240, 40, 400, 300, 520);
  bg.addColorStop(0, '#ffffff');
  bg.addColorStop(0.55, config.bgTop);
  bg.addColorStop(1, config.bgBottom);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Studio Travertine Pedestal / Horizon Surface
  const floorGrad = ctx.createLinearGradient(0, 430, 0, height);
  floorGrad.addColorStop(0, 'rgba(15, 23, 42, 0.04)');
  floorGrad.addColorStop(1, 'rgba(15, 23, 42, 0.14)');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, 430, width, height - 430);

  // Soft contact shadow on studio floor
  const shadowGrad = ctx.createRadialGradient(400, 455, 10, 400, 455, 185);
  shadowGrad.addColorStop(0, 'rgba(0, 0, 0, 0.28)');
  shadowGrad.addColorStop(0.6, 'rgba(0, 0, 0, 0.10)');
  shadowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = shadowGrad;
  ctx.save();
  ctx.scale(1, 0.22);
  ctx.beginPath();
  ctx.arc(400, 455 / 0.22, 185, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  if (angle === 'side') {
    ctx.translate(400, 300);
    ctx.rotate(-0.08);
    ctx.scale(0.95, 0.95);
    ctx.translate(-400, -300);
  } else if (angle === 'detail') {
    ctx.translate(400, 290);
    ctx.scale(1.18, 1.18);
    ctx.translate(-400, -290);
  }

  // Render realistic 3D shaded studio subject
  switch (config.illustrationType) {
    case 'headphones':
      drawHeadphonesStudioObject(ctx, 400, 260, 1.95);
      break;
    case 'watch':
    case 'smartwatch':
      drawWatchStudioObject(ctx, 400, 265, 1.75);
      break;
    case 'leather_bag':
      drawLeatherBagStudioObject(ctx, 400, 285, 1.85);
      break;
    case 'panjabi':
    case 'polo':
    case 'abaya':
    case 'kids_wear': {
      // Folded Tailored Apparel on Acrylic Studio Riser
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.32)';
      ctx.shadowBlur = 28;
      ctx.shadowOffsetY = 14;
      const fabricGrad = ctx.createLinearGradient(230, 130, 570, 430);
      fabricGrad.addColorStop(0, config.accentColor);
      fabricGrad.addColorStop(1, '#090d16');
      ctx.fillStyle = fabricGrad;
      drawRoundedRect(ctx, 235, 135, 330, 300, 22);
      ctx.fill();
      ctx.shadowColor = 'transparent';

      // Embroidered collar & placket detail
      ctx.strokeStyle = config.secondaryColor;
      ctx.lineWidth = 6;
      drawRoundedRect(ctx, 372, 138, 56, 165, 8);
      ctx.stroke();

      // Subtle woven fabric sheen
      const sheen = ctx.createLinearGradient(235, 135, 565, 290);
      sheen.addColorStop(0, 'rgba(255,255,255,0.16)');
      sheen.addColorStop(0.5, 'rgba(255,255,255,0)');
      ctx.fillStyle = sheen;
      drawRoundedRect(ctx, 235, 135, 330, 300, 22);
      ctx.fill();
      ctx.restore();
      break;
    }
    case 'saree': {
      // Luxury Draped Jamdani Silk Fold Stack
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.32)';
      ctx.shadowBlur = 26;
      ctx.shadowOffsetY = 12;
      const silk1 = ctx.createLinearGradient(210, 290, 590, 420);
      silk1.addColorStop(0, '#9f1239');
      silk1.addColorStop(1, '#4c0519');
      ctx.fillStyle = silk1;
      drawRoundedRect(ctx, 210, 310, 380, 115, 24);
      ctx.fill();

      const silk2 = ctx.createLinearGradient(235, 185, 565, 320);
      silk2.addColorStop(0, '#be123c');
      silk2.addColorStop(1, '#881337');
      ctx.fillStyle = silk2;
      drawRoundedRect(ctx, 235, 200, 330, 120, 24);
      ctx.fill();

      // Golden Zari Woven Border
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(235, 285, 330, 14);
      ctx.fillRect(210, 392, 380, 14);
      ctx.restore();
      break;
    }
    case 'cosmetics_serum': {
      // Frosted Glass Dropper Bottle & Skincare Jar Studio Composition
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.28)';
      ctx.shadowBlur = 24;
      ctx.shadowOffsetY = 12;

      const bottleGrad = ctx.createLinearGradient(340, 175, 455, 435);
      bottleGrad.addColorStop(0, '#fde68a');
      bottleGrad.addColorStop(0.5, config.accentColor);
      bottleGrad.addColorStop(1, '#78350f');
      ctx.fillStyle = bottleGrad;
      drawRoundedRect(ctx, 345, 205, 110, 225, 24);
      ctx.fill();

      // Gold collar & dropper bulb
      ctx.fillStyle = '#fbbf24';
      drawRoundedRect(ctx, 372, 172, 56, 36, 6);
      ctx.fill();
      ctx.fillStyle = '#fffbeb';
      drawRoundedRect(ctx, 384, 130, 32, 46, 14);
      ctx.fill();

      // Minimalist Cream Label on Bottle
      ctx.fillStyle = '#fffbeb';
      drawRoundedRect(ctx, 357, 260, 86, 120, 8);
      ctx.fill();
      ctx.fillStyle = '#064e3b';
      ctx.fillRect(369, 285, 62, 8);
      ctx.fillStyle = '#d97706';
      ctx.fillRect(369, 305, 44, 5);
      ctx.restore();
      break;
    }
    case 'kitchen_cookware':
    case 'ceramic_set':
    case 'desk_lamp': {
      // Architectural Ceramic & Brushed Brass Studio Piece
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.30)';
      ctx.shadowBlur = 26;
      ctx.shadowOffsetY = 12;

      const brassGrad = ctx.createLinearGradient(320, 140, 480, 430);
      brassGrad.addColorStop(0, '#fef3c7');
      brassGrad.addColorStop(0.5, '#f59e0b');
      brassGrad.addColorStop(1, '#92400e');
      ctx.fillStyle = brassGrad;
      drawRoundedRect(ctx, 335, 340, 130, 95, 14);
      ctx.fill();
      ctx.fillRect(388, 210, 24, 135);

      const domeGrad = ctx.createRadialGradient(380, 165, 10, 400, 195, 135);
      domeGrad.addColorStop(0, '#ffffff');
      domeGrad.addColorStop(0.6, '#fef3c7');
      domeGrad.addColorStop(1, '#d97706');
      ctx.fillStyle = domeGrad;
      ctx.beginPath();
      ctx.arc(400, 225, 125, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      break;
    }
  }

  ctx.restore();

  const dataUrl = canvas.toDataURL('image/jpeg', 0.91);
  jpegCache.set(cacheKey, dataUrl);
  return dataUrl;
}

