/**
 * Dig world, side view 2D: a cross-section seen from the side, digging down.
 * 640x360 internal canvas at most, 32 px tiles, whole-multiple scaling, whole-pixel camera.
 * The zoom wins over the view extent: the dev stage (about 1118 px wide) cannot hold 640 px twice, so the
 * canvas narrows to what the stage shows at the largest whole zoom that still fits the field (see `fit` in mount).
 *
 * Digger sprite sheet (generated in memory at mount, never a file): an original placeholder
 * figure drawn pixel by pixel from the slot colors, facing right; left is a runtime mirror.
 *   cell 64x48, feet anchor (32, 40): column 32 is the body center, row 40 is the first ground row
 *   (8 rows of room below the feet for the downward shovel thrust, 10 above the hat for the upward one)
 *   row 0 idle      4 frames,  6 fps
 *   row 1 walk      6 frames, one step (3 frames) per 32 px cell: about 18 fps, not the spec's 10 fps,
 *                   which would show under two frames per 167 ms cell and read as a slide
 *   row 2 dig       4 frames, 12 fps, sideways thrust, strike on frame 2
 *   row 3 found     4 frames,  8 fps
 *   row 4 dig down  4 frames, 12 fps
 *   row 5 dig up    4 frames, 12 fps
 * A 1 px dark outline is added by dilating the sheet's alpha.
 * shortcut: frames are plotted at 1x instead of rendered large and area-averaged down, so the palette
 * (about 11 colors, under the 32 the spec allows) comes from the plotting, not from a quantize pass.
 */
import { cellAt, dig, DIG_HITS, isOpen, mulberry32, type DigCell } from "./core";
import {
  createInput,
  cropTexture,
  DIRECTION_STEP,
  makeCanvas,
  OVERGROWTH_CROPS,
  quantize,
  shadeHex,
  shrinkIcon,
  startLoop,
  type DiggerLook,
  type Direction,
  type WorldContext,
} from "./shared";

/** Largest view, in art px. */
const VIEW_W = 640;
const VIEW_H = 360;
/** Least view height, in art px, that a higher zoom may leave. */
const MIN_VIEW_H = 240;
const TILE = 32;
/** Grid rows that are open air in the "section" layout. */
const AIR_ROWS = 2;
/** Backdrop shown above grid row 0 when the camera is at the surface. */
const SKY_ABOVE = 96;
const PARALLAX = 0.25;
const BACKDROP_GAIN = 1.7;
const BACKDROP_COLORS = 32;
const TILE_COLORS = 12;
const DUG_BRIGHTNESS = 0.4;
/**
 * Deep stone crops of overgrowth-a.webp as [x, y, size], measured on the image: the shared wall crop plus
 * two clean masonry patches. The shared pillar crop holds a glowing flower that reads as a buried-relic hint.
 */
const DEEP_STONE_CROPS = [OVERGROWTH_CROPS.stone[0], [280, 330, 120], [940, 250, 120]] as const;
/** Rows from here down use the stone crops instead of flagstone. */
const STONE_ROW = 9;

const CELL_W = 64;
const CELL_H = 48;
const ANCHOR_X = 32;
const FEET_Y = 40;
const SHEET_ROWS = { idle: 0, walk: 1, dig: 2, found: 3, digDown: 4, digUp: 5 } as const;
const SHEET_FRAMES = [4, 6, 4, 4, 4, 4];
const LAMP = "#ffe89a";

/** 60 Hz ticks. */
const WALK_TICKS = 10;
const DIG_TICKS = 20;
const DIG_HIT_TICK = 10;
const FOUND_TICKS = 60;
const ICON_SIZE = 24;

type Point = readonly [number, number];
type Pose = {
  /** Whole figure offset (found hop). */
  hop: number;
  /** Upper body offset. */
  bob: number;
  lean: number;
  /** Foot [x offset, lift] of the near and far leg. */
  near: Point;
  far: Point;
  handNear: Point;
  handFar: Point;
  /** Shovel from the grip end to the blade tip. */
  tail: Point;
  tip: Point;
  shovelInFront: boolean;
};

const along = (from: Point, to: Point, t: number): Point => [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];

function digPose(tail: Point, tip: Point, lean: number, bob: number, near: Point, far: Point): Pose {
  return { hop: 0, bob, lean, near, far, handNear: along(tail, tip, 0.6), handFar: along(tail, tip, 0.25), tail, tip, shovelInFront: true };
}

/** Coordinates are relative to the feet anchor, y up is negative. */
const POSES: ((frame: number) => Pose)[] = [
  // idle: breathing, shovel planted in front
  (f) => {
    const bob = [0, 0, 1, 1][f];
    return { hop: 0, bob, lean: 0, near: [2, 0], far: [-3, 0], handNear: [10, -14 + bob], handFar: [-4, -9 + bob], tail: [11, -21], tip: [11, -1], shovelInFront: true };
  },
  // walk: contact, down, passing, then the other leg; shovel over the shoulder
  (f) => {
    const bob = [0, 1, -1, 0, 1, -1][f];
    const legs: [Point, Point][] = [
      [[5, 0], [-5, 0]],
      [[2, 0], [-4, -2]],
      [[0, 0], [1, -3]],
      [[-5, 0], [5, 0]],
      [[-4, -2], [2, 0]],
      [[1, -3], [0, 0]],
    ];
    return {
      hop: 0,
      bob,
      lean: 1,
      near: legs[f][0],
      far: legs[f][1],
      handNear: [7, -11 + bob],
      handFar: [-4 + [-2, -1, 0, 2, 1, 0][f], -9 + bob],
      tail: [9, -9 + bob],
      tip: [-13, -30 + bob],
      shovelInFront: false,
    };
  },
  // dig: sideways thrust
  (f) =>
    digPose(
      ([[-13, -15], [-7, -14], [1, -13], [-8, -14]] as Point[])[f],
      ([[13, -12], [20, -12], [29, -11], [18, -12]] as Point[])[f],
      [-1, 0, 2, 1][f],
      0,
      [5, 0],
      [-5, 0],
    ),
  // found: both arms up, a small hop, shovel left standing behind
  (f) => {
    const hop = [0, -2, -3, -2][f];
    return { hop, bob: 0, lean: 0, near: [3, 0], far: [-3, 0], handNear: [9, -29], handFar: [-8, -29], tail: [-13, -21 - hop], tip: [-13, -1 - hop], shovelInFront: false };
  },
  // dig down: thrust into the cell below, in front of the feet
  (f) =>
    digPose(
      ([[7, -31], [8, -27], [9, -21], [8, -26]] as Point[])[f],
      ([[10, -5], [10, -1], [10, 6], [10, 0]] as Point[])[f],
      0,
      [-1, 0, 1, 0][f],
      [3, 0],
      [-4, 0],
    ),
  // dig up: thrust into the cell above
  (f) =>
    digPose(
      ([[9, -3], [9, -7], [9, -12], [9, -6]] as Point[])[f],
      ([[9, -27], [9, -32], [9, -38], [9, -30]] as Point[])[f],
      0,
      [1, 0, -1, 0][f],
      [3, 0],
      [-4, 0],
    ),
];

function drawPose(g: CanvasRenderingContext2D, cellX: number, cellY: number, pose: Pose, look: DiggerLook): void {
  const ox = cellX + ANCHOR_X;
  const oy = cellY + FEET_Y + pose.hop;
  const rect = (x: number, y: number, w: number, h: number, color: string) => {
    g.fillStyle = color;
    g.fillRect(ox + Math.round(x), oy + Math.round(y), w, h);
  };
  const limb = (from: Point, to: Point, width: number, color: string) => {
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1])) * 2));
    for (let i = 0; i <= steps; i += 1) {
      const [x, y] = along(from, to, i / steps);
      rect(x - (width >> 1), y - (width >> 1), width, width, color);
    }
  };
  const disc = (cx: number, cy: number, radius: number, color: string) => {
    for (let dy = -radius; dy <= radius; dy += 1) {
      const half = Math.floor(Math.sqrt(radius * radius + radius * 0.8 - dy * dy));
      rect(cx - half, cy + dy, half * 2 + 1, 1, color);
    }
  };
  const leg = (hipX: number, foot: Point, color: string) => {
    limb([hipX, -8], [foot[0], foot[1] - 4], 4, color);
    rect(foot[0] - 2, foot[1] - 3, 6, 3, look.boots);
  };
  const arm = (shoulderX: number, hand: Point, color: string) => {
    limb([shoulderX + pose.lean, -15 + pose.bob], hand, 3, color);
    rect(hand[0] - 1, hand[1] - 1, 3, 3, look.skin);
  };
  const shovel = () => {
    const length = Math.hypot(pose.tip[0] - pose.tail[0], pose.tip[1] - pose.tail[1]);
    const neck = along(pose.tail, pose.tip, 1 - 8 / length);
    limb(pose.tail, neck, 2, look.handle);
    limb(neck, along(pose.tail, pose.tip, 1 - 2 / length), 6, look.blade);
    limb(neck, pose.tip, 4, look.blade);
    limb(neck, along(neck, pose.tip, 0.5), 2, shadeHex(look.blade, 0.7));
  };
  const bx = pose.lean;
  const by = pose.bob;

  arm(-2, pose.handFar, look.hat);
  leg(-2, pose.far, look.hat);
  if (!pose.shovelInFront) shovel();
  leg(1, pose.near, look.bodyDark);
  // pack on the back, then the torso with a shaded back edge and a belt
  rect(-9 + bx, -16 + by, 4, 7, look.handle);
  rect(-5 + bx, -17 + by, 10, 1, look.body);
  rect(-6 + bx, -16 + by, 12, 9, look.body);
  rect(-6 + bx, -16 + by, 2, 9, look.bodyDark);
  rect(-6 + bx, -10 + by, 12, 2, look.bodyDark);
  rect(2 + bx, -10 + by, 2, 2, LAMP);
  // head, eye, wide-brim hat with a lamp on the front
  const hx = bx + (bx > 1 ? 1 : 0);
  disc(1 + hx, -22 + by, 5, look.skin);
  rect(4 + hx, -23 + by, 1, 2, look.outline);
  rect(-3 + hx, -30 + by, 8, 1, look.hat);
  rect(-4 + hx, -29 + by, 10, 3, look.hat);
  rect(-4 + hx, -27 + by, 10, 1, look.body);
  rect(-8 + hx, -26 + by, 18, 2, look.hat);
  rect(4 + hx, -30 + by, 1, 3, look.blade);
  rect(5 + hx, -30 + by, 3, 3, LAMP);
  rect(6 + hx, -29 + by, 1, 1, "#ffffff");
  if (pose.shovelInFront) shovel();
  arm(3, pose.handNear, look.bodyDark);
}

function bakeSheet(look: DiggerLook): HTMLCanvasElement {
  const sheet = makeCanvas(CELL_W * 6, CELL_H * POSES.length);
  const g = sheet.getContext("2d")!;
  POSES.forEach((pose, row) => {
    for (let frame = 0; frame < SHEET_FRAMES[row]; frame += 1) drawPose(g, frame * CELL_W, row * CELL_H, pose(frame), look);
  });
  // 1 px outline: every transparent pixel that touches an opaque one
  const image = g.getImageData(0, 0, sheet.width, sheet.height);
  const { data, width, height } = image;
  const solid = new Uint8Array(width * height);
  for (let i = 0; i < solid.length; i += 1) solid[i] = data[i * 4 + 3] > 0 ? 1 : 0;
  const outline = parseInt(look.outline.slice(1), 16);
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = y * width + x;
      if (solid[i] || !(solid[i - 1] || solid[i + 1] || solid[i - width] || solid[i + width])) continue;
      data.set([outline >> 16, (outline >> 8) & 255, outline & 255, 255], i * 4);
    }
  }
  g.putImageData(image, 0, 0);
  return sheet;
}

/** The whole scene at 640 wide, brightened, with a mirrored copy below so it covers any parallax offset. */
function bakeBackdrop(image: HTMLImageElement): { sky: HTMLCanvasElement; dark: HTMLCanvasElement } {
  const height = Math.round((VIEW_W * image.naturalHeight) / image.naturalWidth);
  const base = makeCanvas(VIEW_W, height);
  const g = base.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.drawImage(image, 0, 0, VIEW_W, height);
  const pixels = g.getImageData(0, 0, VIEW_W, height);
  for (let i = 0; i < pixels.data.length; i += 4) for (let c = 0; c < 3; c += 1) pixels.data[i + c] *= BACKDROP_GAIN;
  g.putImageData(pixels, 0, 0);
  quantize(base, BACKDROP_COLORS);
  const sky = makeCanvas(VIEW_W, height * 2);
  const skyCtx = sky.getContext("2d")!;
  skyCtx.drawImage(base, 0, 0);
  skyCtx.scale(1, -1);
  skyCtx.drawImage(base, 0, -height * 2);
  const dark = makeCanvas(VIEW_W, height * 2);
  const darkCtx = dark.getContext("2d")!;
  darkCtx.drawImage(sky, 0, 0);
  darkCtx.fillStyle = `rgba(0,0,0,${1 - DUG_BRIGHTNESS})`;
  darkCtx.fillRect(0, 0, VIEW_W, height * 2);
  return { sky, dark };
}

type Tile = { full: HTMLCanvasElement; cracked: HTMLCanvasElement[]; dust: string[] };

/**
 * Cracks drawn onto the tile and chunks cut out of it (the only art here that is not derived from the scene).
 * shortcut: one cracked stage, because DIG_HITS is 2; a third hit count needs a lighter first stage.
 */
function crackTile(full: HTMLCanvasElement, seed: number): HTMLCanvasElement {
  const random = mulberry32(seed);
  const out = makeCanvas(TILE, TILE);
  const g = out.getContext("2d")!;
  g.drawImage(full, 0, 0);
  g.fillStyle = "rgba(0,0,0,0.22)";
  g.fillRect(0, 0, TILE, TILE);
  const cx = 12 + Math.floor(random() * 8);
  const cy = 12 + Math.floor(random() * 8);
  const spin = random() * Math.PI * 2;
  for (let branch = 0; branch < 4; branch += 1) {
    const heading = spin + (branch * Math.PI) / 2 + (random() - 0.5) * 0.8;
    let angle = heading;
    let x = cx;
    let y = cy;
    // straight runs with sharp turns read as fractures; a smooth random walk reads as worms
    for (let run = 0; run < 5; run += 1) {
      for (let step = 3 + Math.floor(random() * 4); step > 0; step -= 1) {
        g.fillStyle = "rgba(0,0,0,0.85)";
        g.fillRect(Math.round(x), Math.round(y), 1, 1);
        g.fillStyle = "rgba(255,255,255,0.16)";
        g.fillRect(Math.round(x) + 1, Math.round(y) + 1, 1, 1);
        x += Math.cos(angle);
        y += Math.sin(angle);
      }
      angle = heading + (random() - 0.5) * 1.8;
    }
  }
  g.globalCompositeOperation = "destination-out";
  g.fillStyle = "#000";
  // two stepped corner chunks and a few pits
  const corners = [0, 1, 2, 3].sort(() => random() - 0.5).slice(0, 2);
  for (const corner of corners) {
    const size = 14 + Math.floor(random() * 5);
    for (let row = 0; row < size; row += 2) {
      const run = size - row + Math.floor(random() * 3) - 1;
      g.fillRect(corner & 1 ? TILE - run : 0, corner & 2 ? TILE - row - 2 : row, run, 2);
    }
  }
  for (let pit = 0; pit < 4; pit += 1) g.fillRect(cx - 9 + Math.floor(random() * 16), cy - 9 + Math.floor(random() * 16), 3, 3);
  return out;
}

function bakeTile(image: HTMLImageElement, crop: readonly [number, number, number], shade: number, seed: number, frame = false): Tile {
  // shortcut: plain gain, no level stretch and no mirror; level turned every crop the same neon green and the
  // mirror made wallpaper motifs. Tiles are beveled blocks instead, so their edges are meant to show.
  const full = cropTexture(image, crop, TILE, { shade });
  quantize(full, TILE_COLORS);
  const g = full.getContext("2d")!;
  // block edges: light top and left, dark bottom and right
  g.fillStyle = "rgba(255,255,255,0.14)";
  g.fillRect(0, 0, TILE, 1);
  g.fillRect(0, 0, 1, TILE);
  g.fillStyle = "rgba(0,0,0,0.4)";
  g.fillRect(0, TILE - 1, TILE, 1);
  g.fillRect(TILE - 1, 0, 1, TILE);
  if (frame) {
    g.strokeStyle = "rgba(0,0,0,0.55)";
    g.lineWidth = 2;
    g.strokeRect(1, 1, TILE - 2, TILE - 2);
    g.strokeStyle = "rgba(255,255,255,0.12)";
    g.lineWidth = 1;
    g.strokeRect(3.5, 3.5, TILE - 7, TILE - 7);
  }
  const dust = [[9, 9], [20, 12], [14, 22]].map(([x, y]) => {
    const [r, gg, b] = g.getImageData(x, y, 1, 1).data;
    return `rgb(${r},${gg},${b})`;
  });
  return { full, cracked: frame ? [] : [crackTile(full, seed * 2 + 1), crackTile(full, seed * 2 + 2)], dust };
}

/** Grass blades that stand over the top edge of the surface row. */
function bakeTufts(grass: Tile): HTMLCanvasElement {
  const random = mulberry32(7);
  const out = makeCanvas(TILE, 6);
  const g = out.getContext("2d")!;
  for (let x = 0; x < TILE; x += 1) {
    const tall = 1 + Math.floor(random() * 4) + (x % 7 === 3 ? 2 : 0);
    g.fillStyle = grass.dust[x % grass.dust.length];
    g.fillRect(x, 6 - tall, 1, tall);
  }
  return out;
}

type Mode = "idle" | "walk" | "dig" | "found";
type Particle = { x: number; y: number; vx: number; vy: number; life: number; color: string };

export function mount(ctx: WorldContext): () => void {
  const { canvas, state, look, overgrowth } = ctx;
  const g = canvas.getContext("2d")!;
  g.imageSmoothingEnabled = false;
  const input = createInput();

  const sheet = bakeSheet(look);
  const { sky, dark } = bakeBackdrop(overgrowth);
  const grass = OVERGROWTH_CROPS.grass.map((crop, n) => bakeTile(overgrowth, crop, 2.4, n));
  const flagstone = OVERGROWTH_CROPS.flagstone.map((crop, n) => bakeTile(overgrowth, crop, 2.2, 10 + n));
  const stone = DEEP_STONE_CROPS.map((crop, n) => bakeTile(overgrowth, crop, 3, 20 + n));
  const bedrock = bakeTile(overgrowth, OVERGROWTH_CROPS.stone[0], 1.6, 30, true);
  const tufts = bakeTufts(grass[0]);
  const icons = new Map<string, HTMLCanvasElement>();
  const icon = (id: string) => {
    const image = icons.has(id) ? null : ctx.relicIcon(id);
    if (image) icons.set(id, shrinkIcon(image, ICON_SIZE));
    return icons.get(id) ?? null;
  };

  const tileFor = (y: number, cell: DigCell): Tile => {
    if (y === AIR_ROWS) return grass[cell.variant & 1];
    if (y >= STONE_ROW || (y === STONE_ROW - 1 && cell.variant >= 2)) return stone[cell.variant % stone.length];
    return flagstone[cell.variant];
  };
  const diggable = (x: number, y: number) => {
    const cell = cellAt(state, x, y);
    return !!cell && !cell.blocked && cell.hits < DIG_HITS;
  };

  let cellX = state.start.x;
  let cellY = state.start.y;
  let toX = cellX;
  let toY = cellY;
  let facing: 1 | -1 = 1;
  let aim: Direction = "right";
  let mode: Mode = "idle";
  let timer = 0;
  let clock = 0;
  let steps = 0;
  let found: string | null = null;
  const particles: Particle[] = [];

  // the current cell, readable from outside the canvas (headless checks)
  const publish = () => {
    canvas.dataset.digCell = `${cellX},${cellY}`;
  };
  publish();

  const strike = () => {
    const result = dig(state, toX, toY);
    if (!result) return;
    ctx.onChange();
    found = result.relic;
    const cell = cellAt(state, toX, toY)!;
    const { dust } = tileFor(toY, cell);
    const hitX = (cellX + toX + 1) * (TILE / 2);
    const hitY = (cellY + toY + 1) * (TILE / 2);
    for (let n = 0; n < (result.done ? 14 : 7); n += 1) {
      particles.push({
        x: hitX + (Math.random() - 0.5) * 10,
        y: hitY + (Math.random() - 0.5) * 10,
        vx: (cellX - toX) * 0.8 + (Math.random() - 0.5) * 2.4,
        vy: -Math.random() * 2.2,
        life: 18 + Math.floor(Math.random() * 14),
        color: dust[n % dust.length],
      });
    }
  };

  const startDig = (direction: Direction) => {
    const step = DIRECTION_STEP[direction];
    if (!diggable(cellX + step.x, cellY + step.y)) return false;
    aim = direction;
    toX = cellX + step.x;
    toY = cellY + step.y;
    mode = "dig";
    timer = 0;
    return true;
  };

  const decide = () => {
    const direction = input.direction();
    if (direction) {
      aim = direction;
      if (direction === "left") facing = -1;
      if (direction === "right") facing = 1;
      const step = DIRECTION_STEP[direction];
      // shortcut: no gravity, so the digger stands over holes and walks up shafts; add falling and
      // climbing rows to the sheet before changing that. The sky above the surface row is open in core,
      // but nothing there can be stood on, so it is not walkable.
      if (isOpen(state, cellX + step.x, cellY + step.y) && cellY + step.y >= AIR_ROWS - 1) {
        toX = cellX + step.x;
        toY = cellY + step.y;
        mode = "walk";
        timer = 0;
      } else {
        startDig(direction);
      }
    } else if (input.digHeld()) {
      // the faced cell first; when that is open (surface air, a finished hole) fall back to the ground below.
      // A pillar or the map edge does not fall back: hitting a wall must not dig some other cell.
      const step = DIRECTION_STEP[aim];
      if (!startDig(aim) && isOpen(state, cellX + step.x, cellY + step.y)) startDig("down");
    }
  };

  const tick = () => {
    clock += 1;
    for (let n = particles.length - 1; n >= 0; n -= 1) {
      const particle = particles[n];
      particle.vy += 0.22;
      particle.x += particle.vx;
      particle.y += particle.vy;
      particle.life -= 1;
      if (particle.life <= 0) particles.splice(n, 1);
    }
    timer += 1;
    if (mode === "walk" && timer >= WALK_TICKS) {
      cellX = toX;
      cellY = toY;
      steps += 1;
      mode = "idle";
      publish();
    } else if (mode === "dig") {
      if (timer === DIG_HIT_TICK) strike();
      if (timer >= DIG_TICKS) {
        mode = found ? "found" : "idle";
        timer = 0;
      }
    } else if (mode === "found" && timer >= FOUND_TICKS) {
      found = null;
      mode = "idle";
    }
    if (mode === "idle") decide();
  };

  const draw = () => {
    const progress = mode === "walk" ? timer / WALK_TICKS : 0;
    const px = Math.round((cellX + (toX - cellX) * progress) * TILE);
    const py = Math.round((cellY + (toY - cellY) * progress) * TILE);
    const viewW = canvas.width;
    const viewH = canvas.height;
    const camX = (state.width * TILE - viewW) >> 1;
    const camY = Math.max(-SKY_ABOVE, Math.min(state.height * TILE + TILE - viewH, py + TILE / 2 - viewH / 2));
    // the backdrop is baked VIEW_W wide: a narrower view shows its middle
    const skyX = (VIEW_W - viewW) >> 1;
    const drift = Math.round((camY + SKY_ABOVE) * PARALLAX);

    g.drawImage(sky, skyX, drift, viewW, viewH, 0, 0, viewW, viewH);
    const hole = (sx: number, sy: number) => g.drawImage(dark, sx + skyX, sy + drift, TILE, TILE, sx, sy, TILE, TILE);
    for (let y = Math.floor(camY / TILE); y * TILE < camY + viewH; y += 1) {
      for (let x = Math.floor(camX / TILE); x * TILE < camX + viewW; x += 1) {
        const sx = x * TILE - camX;
        const sy = y * TILE - camY;
        const cell = cellAt(state, x, y);
        if (!cell) {
          // outside the grid: bedrock below the ground line and under the grid, a ruin pillar on each side above it
          const pillar = y < AIR_ROWS && (x === -1 || x === state.width);
          if (pillar || y >= AIR_ROWS) g.drawImage(bedrock.full, sx, sy);
          continue;
        }
        if (cell.blocked) {
          g.drawImage(bedrock.full, sx, sy);
          continue;
        }
        if (y < AIR_ROWS) continue;
        if (cell.hits === 0) {
          g.drawImage(tileFor(y, cell).full, sx, sy);
        } else {
          hole(sx, sy);
          if (cell.hits < DIG_HITS) {
            g.drawImage(tileFor(y, cell).cracked[cell.variant >> 1], sx, sy);
          } else {
            // shadow cast into the hole by the solid cells around it
            g.fillStyle = "rgba(0,0,0,0.5)";
            if (!isOpen(state, x, y - 1)) g.fillRect(sx, sy, TILE, 3);
            if (!isOpen(state, x - 1, y)) g.fillRect(sx, sy, 2, TILE);
            if (!isOpen(state, x + 1, y)) g.fillRect(sx + TILE - 2, sy, 2, TILE);
            g.fillStyle = "rgba(255,255,255,0.1)";
            if (!isOpen(state, x, y + 1)) g.fillRect(sx, sy + TILE - 1, TILE, 1);
          }
        }
        if (y === AIR_ROWS && cell.hits < DIG_HITS) g.drawImage(tufts, sx, sy - 5);
      }
    }

    let row: number = SHEET_ROWS.idle;
    let frame = Math.floor(clock / 10) % 4;
    if (mode === "walk") {
      row = SHEET_ROWS.walk;
      frame = ((steps % 2) * 3 + Math.min(2, Math.floor(progress * 3))) % 6;
    } else if (mode === "dig") {
      row = aim === "down" ? SHEET_ROWS.digDown : aim === "up" ? SHEET_ROWS.digUp : SHEET_ROWS.dig;
      frame = Math.min(3, Math.floor(timer / 5));
    } else if (mode === "found") {
      row = SHEET_ROWS.found;
      frame = Math.floor(timer / 7.5) % 4;
    }
    // the sheet row 40 (first ground row) lands on the last row of the cell
    const dx = px - camX + TILE / 2 - ANCHOR_X;
    const dy = py - camY + TILE - 1 - FEET_Y;
    if (facing === 1) {
      g.drawImage(sheet, frame * CELL_W, row * CELL_H, CELL_W, CELL_H, dx, dy, CELL_W, CELL_H);
    } else {
      g.save();
      g.translate(dx + CELL_W, dy);
      g.scale(-1, 1);
      g.drawImage(sheet, frame * CELL_W, row * CELL_H, CELL_W, CELL_H, 0, 0, CELL_W, CELL_H);
      g.restore();
    }

    for (const particle of particles) {
      g.fillStyle = particle.color;
      g.fillRect(Math.round(particle.x) - camX, Math.round(particle.y) - camY, 2, 2);
    }

    if (mode === "found" && found) {
      const image = icon(found);
      if (image) {
        // rises out of the dug cell, then bobs 2 px over the hat
        const rise = Math.min(1, timer / 12);
        const overHead = [px + (TILE - ICON_SIZE) / 2, py - ICON_SIZE - 3 + Math.round(Math.sin(timer / 5) * 2)];
        const inHole = [toX * TILE + (TILE - ICON_SIZE) / 2, toY * TILE + (TILE - ICON_SIZE) / 2];
        g.drawImage(
          image,
          Math.round(inHole[0] + (overHead[0] - inHole[0]) * rise) - camX,
          Math.round(inHole[1] + (overHead[1] - inHole[1]) * rise) - camY,
        );
      }
    }
  };

  // Not fitIntegerScale(): it keeps the 640x360 canvas, which this stage can only show at 1x.
  // shortcut: a stage narrower than the field (512 px) crops the field's sides; scale the CSS size down if phones matter.
  const stage = canvas.parentElement;
  canvas.style.imageRendering = "pixelated";
  const fit = () => {
    const stageW = stage?.clientWidth || VIEW_W;
    const stageH = stage?.clientHeight || VIEW_H;
    const scale = Math.max(1, Math.min(Math.floor(stageW / (state.width * TILE)), Math.floor(stageH / MIN_VIEW_H)));
    const width = Math.min(VIEW_W, Math.floor(stageW / scale));
    const height = Math.min(VIEW_H, Math.floor(stageH / scale));
    canvas.style.width = `${width * scale}px`;
    canvas.style.height = `${height * scale}px`;
    if (canvas.width === width && canvas.height === height) return;
    // Resizing clears the canvas and resets its context state: restore and repaint before the browser paints.
    canvas.width = width;
    canvas.height = height;
    g.imageSmoothingEnabled = false;
    draw();
  };
  const observer = new ResizeObserver(fit);
  if (stage) observer.observe(stage);
  fit();
  const stop = startLoop(tick, draw);
  return () => {
    stop();
    input.dispose();
    observer.disconnect();
    delete canvas.dataset.digCell;
  };
}
