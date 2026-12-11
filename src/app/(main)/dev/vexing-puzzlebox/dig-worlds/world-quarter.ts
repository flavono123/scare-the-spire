/**
 * Dig world "quarter": a quarter-view pixel world on 2:1 dimetric diamond tiles (classic 4X strategy map family).
 *
 * 640x360 internal canvas at most, 64x32 grid with interlocking 64x31 diamonds, 8 px elevation steps
 * (ground 2, partly dug 1, fully dug 0, ruin pillar 5), cells drawn back to front by x + y.
 * The zoom is the fixed number (2 CSS px per art px), the view extent is not: the dev stage cannot hold
 * 1280x720, so the canvas shrinks to what the stage shows at 2x (see `fit` in mount).
 *
 * Digger sheet (generated in memory at mount, never a file): 576x768, 6 columns x 8 rows of 96x96 cells,
 * feet anchor (48, 80), 10 flat colours with a 1 px dilated outline, and a bake guard that reports any frame touching its cell edge.
 *   rows 0-3  front diagonal, facing down-right (+x): idle (4 frames), walk (6), dig (6), found (6)
 *   rows 4-7  back diagonal, facing up-right (-y): the same four rows
 * Down-left (+y) is the front rows mirrored, up-left (-x) the back rows mirrored.
 * The digger is an original placeholder figure drawn from DiggerLook colours only.
 */
import { cellAt, dig, DIG_HITS, type DigCell } from "./core";
import {
  createInput,
  cropTexture,
  DIRECTION_STEP,
  makeCanvas,
  OVERGROWTH_CROPS,
  quantize,
  shrinkIcon,
  startLoop,
  type DiggerLook,
  type Direction,
  type WorldContext,
} from "./shared";

/** Largest view, in art px. */
const VIEW_W = 640;
const VIEW_H = 360;
/** Art px are doubled on screen when the stage then still shows this share of the largest view; else 1:1. */
const ZOOM_MIN_VIEW = 0.6;
const TILE_W = 64;
const TILE_H = 31;
const HALF_W = 32;
const HALF_H = 16;
const STEP = 8;
const GROUND_LEVEL = 2;
const PILLAR_LEVEL = 5;
const BACKDROP = "#080c0a";

const CELL = 96;
const ANCHOR_X = 48;
// 80, not the 88 of a side-on sheet: the front-diagonal strike lands on the tile edge 14 px below the feet.
const ANCHOR_Y = 80;
const [IDLE, WALK, DIG, FOUND] = [0, 1, 2, 3];
const FRAMES = [4, 6, 6, 6];
const SHEET_COLUMNS = 6;
const LAMP = "#ffe27a";
const LAMP_CORE = "#fff8d6";

/** 60 Hz ticks: 250 ms per tile, 12 fps action frames (5 ticks), 8 fps idle. */
const STEP_TICKS = 15;
const FRAME_TICKS = 5;
const DIG_TICKS = FRAMES[DIG] * FRAME_TICKS;
const DIG_IMPACT = 2 * FRAME_TICKS;
const FOUND_TICKS = 60;
const FOUND_FRAMES = [0, 1, 2, 3, 4, 5, 4, 5, 4, 5, 4, 5];
/** A tap shorter than this only turns the digger, so any neighbour can be faced without walking into it. */
const TURN_TICKS = 6;
const ICON = 32;

/** Extra [x, y, size] crops of overgrowth-a.webp around the glowing ferns on the flagstone band. */
const FERN_CROPS = [
  [480, 650, 100],
  [1450, 690, 100],
] as const;
/** The bare teal stone of the arch pillar: pit floors and the side faces of the ground. */
const BEDROCK_CROP = [1010, 190, 120] as const;

// Terrain atlas: one row of 64x31 tops, one row of side-face pairs below it.
const TOP_GROUND = [...OVERGROWTH_CROPS.flagstone, ...OVERGROWTH_CROPS.grass, ...FERN_CROPS];
const TOP_PARTLY = TOP_GROUND.length;
const TOP_DUG = TOP_PARTLY + 1;
const TOP_PILLAR = TOP_DUG + 1;
const SIDE_Y = TILE_H + 1;
const MOSS_COLORS = 9;
/** Diamond distance where the partly dug tile's turf ring gives way to bare stone. */
const SCOOP = 0.62;
/** Side sprite slot by level; a side is 16 + level * 8 px tall and hangs from the tile's middle row. */
const SIDE_SLOT: Record<number, number> = { 1: 0, [GROUND_LEVEL]: 1, [PILLAR_LEVEL]: 2 };

/** Half width of the diamond on `row`: 4 px at the tips, 64 px in the middle, so neighbours interlock. */
function diamondHalf(row: number): number {
  return 2 * Math.min(row, TILE_H - 1 - row) + 2;
}

function bakeTerrain(image: HTMLImageElement): HTMLCanvasElement {
  const atlas = makeCanvas((TOP_PILLAR + 1) * TILE_W, SIDE_Y + HALF_H + PILLAR_LEVEL * STEP);
  const g = atlas.getContext("2d")!;
  let out = g.createImageData(atlas.width, atlas.height);
  type Texture = { data: Uint8ClampedArray; size: number };
  // cropTexture only averages down, so crops smaller than a tile are taken at half size and doubled.
  const texture = (crop: readonly [number, number, number]): Texture => {
    const size = crop[2] >= TILE_W ? TILE_W : TILE_W >> 1;
    const data = cropTexture(image, crop, size, { level: true }).getContext("2d")!.getImageData(0, 0, size, size).data;
    // cropTexture levels to the single brightest pixel, so one glowing flower leaves a crop dark: level to the 97th percentile.
    const peaks: number[] = [];
    for (let i = 0; i < data.length; i += 4) peaks.push(Math.max(data[i], data[i + 1], data[i + 2]));
    const gain = 210 / (peaks.sort((a, b) => a - b)[Math.floor(peaks.length * 0.97)] || 210);
    if (gain > 1) for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c += 1) data[i + c] *= gain;
    return { data, size };
  };
  /** Quantizes what was painted since the last call to its own share of the 16 terrain colours. */
  const flush = (colors: number) => {
    const layer = makeCanvas(atlas.width, atlas.height);
    layer.getContext("2d")!.putImageData(out, 0, 0);
    quantize(layer, colors);
    g.drawImage(layer, 0, 0);
    out = g.createImageData(atlas.width, atlas.height);
  };
  /** Writes atlas pixel (x, y) from texel (u, v) of a 64-unit square. */
  const set = (x: number, y: number, { data: source, size }: Texture, u: number, v: number, shade: number) => {
    const texel = (n: number) => (Math.max(0, Math.min(TILE_W - 1, n)) * size) >> 6;
    const from = (texel(v) * size + texel(u)) * 4;
    const to = (y * atlas.width + x) * 4;
    for (let c = 0; c < 3; c += 1) out.data[to + c] = source[from + c] * shade;
    out.data[to + 3] = 255;
  };
  // Square texture (u, v) lands on ((u - v) * 32 + 32, (u + v) * 16); this is the inverse, nearest sampled.
  // `within` limits the paint to a band of diamond distance (0 at the centre, 1 on the edge).
  const top = (slot: number, source: Texture, shade: number, within: readonly [number, number] = [0, 2]) => {
    for (let row = 0; row < TILE_H; row += 1) {
      const half = diamondHalf(row);
      for (let x = HALF_W - half; x < HALF_W + half; x += 1) {
        const a = (x + 0.5 - HALF_W) / HALF_W;
        const b = (row + 0.5) / (TILE_H / 2);
        const distance = Math.abs(a) + Math.abs(b - 1);
        if (distance < within[0] || distance >= within[1]) continue;
        // The two lower edges get a darker lip so equal-height tiles still read as a grid.
        const lip = row > HALF_H && (x < HALF_W - half + 2 || x >= HALF_W + half - 2) ? 0.72 : 1;
        set(slot * TILE_W + x, row, source, Math.floor((a + b) * HALF_W), Math.floor((b - a) * HALF_W), shade * lip);
      }
    }
  };
  // Left face 0.62, right face 0.42, sheared 1 px down per 2 px toward the bottom corner.
  const side = (slot: number, source: Texture, level: number) => {
    for (let x = 0; x < TILE_W; x += 1) {
      const start = (x < HALF_W ? x : TILE_W - 1 - x) >> 1;
      for (let depth = 0; depth < level * STEP; depth += 1) {
        set(slot * TILE_W + x, SIDE_Y + start + depth, source, x, depth, (x < HALF_W ? 0.62 : 0.42) * (depth === 0 ? 1.25 : 1));
      }
    }
  };
  const bedrock = texture(BEDROCK_CROP);
  const pillar = texture(OVERGROWTH_CROPS.stone[1]);
  TOP_GROUND.forEach((crop, slot) => top(slot, texture(crop), 1));
  // Partly dug keeps a ring of turf around a stone scoop, so it cannot be mistaken for a finished pit.
  top(TOP_PARTLY, texture(OVERGROWTH_CROPS.grass[1]), 0.8, [SCOOP, 2]);
  // Moss and stone get separate palettes: in one median cut the far larger moss area swallows the stone's hue.
  flush(MOSS_COLORS);
  top(TOP_PARTLY, bedrock, 0.75, [0, SCOOP]);
  top(TOP_PARTLY, bedrock, 0.45, [SCOOP - 0.1, SCOOP]);
  top(TOP_DUG, bedrock, 0.55);
  top(TOP_PILLAR, pillar, 1);
  side(SIDE_SLOT[1], bedrock, 1);
  side(SIDE_SLOT[GROUND_LEVEL], bedrock, GROUND_LEVEL);
  side(SIDE_SLOT[PILLAR_LEVEL], pillar, PILLAR_LEVEL);
  flush(16 - MOSS_COLORS);
  return atlas;
}

/** Corner brackets of one diamond, marking the cell a dig would hit. */
function bakeCursor(): HTMLCanvasElement {
  const cursor = makeCanvas(TILE_W, TILE_H + 1);
  const g = cursor.getContext("2d")!;
  // A dark copy one row down keeps the pale brackets readable on the bright moss.
  for (const [drop, color] of [[1, BACKDROP], [0, LAMP]] as const) {
    g.fillStyle = color;
    for (let row = 0; row < TILE_H; row += 1) {
      if (row > 3 && row < TILE_H - 4 && Math.abs(row - 15) > 2) continue;
      const half = diamondHalf(row);
      g.fillRect(HALF_W - half, row + drop, 2, 1);
      g.fillRect(HALF_W + half - 2, row + drop, 2, 1);
    }
  }
  return cursor;
}

/** A point of the digger rig: forward along the facing diagonal, to its right-hand side, up. */
type Vec = readonly [f: number, r: number, z: number];
type Rig = {
  /** Px the upper body and shovel are raised (negative: crouched). */
  lift: number;
  /** Each foot as [forward, up]. */
  footL: readonly [number, number];
  footR: readonly [number, number];
  /** Shovel handle end (right hand) and blade tip. */
  grip: Vec;
  tip: Vec;
  /** Left hand, or null when it holds the handle. */
  handL: Vec | null;
  /** Left arm is held up beside the head, drawn between torso and head. */
  raise?: boolean;
};

const CARRY = { grip: [5, 5, 20], tip: [-14, 5, 40] } as const;
const WALK_SWING = [5, 3, -2, -5, -3, 2];
const WALK_BOB = [-2, -1, 0, -2, -1, 0];
const WALK_LIFT_L = [0, 2, 3, 0, 0, 0];
const WALK_LIFT_R = [0, 0, 0, 0, 2, 3];
/** [grip forward, grip up, tip forward, tip up, lift]: raise, wind up, strike at the tile edge, push, lever, recover. */
const DIG_POSES = [
  [2, 36, 13, 12, 0],
  [0, 41, 11, 17, 1],
  [7, 29, 15, 2, -2],
  [8, 27, 16, 3, -3],
  [2, 23, 17, 9, -1],
  [2, 32, 14, 12, 0],
];
const FOUND_LIFT = [-2, -1, 0, 3, 1, -1];
const FOUND_HAND = [22, 34, 48, 50, 50, 48];

function rigFor(row: number, frame: number): Rig {
  if (row === WALK) {
    const swing = WALK_SWING[frame];
    return { ...CARRY, lift: WALK_BOB[frame], footL: [-swing, WALK_LIFT_L[frame]], footR: [swing, WALK_LIFT_R[frame]], handL: [swing * 0.6, -9, 15] };
  }
  if (row === DIG) {
    const [gripF, gripZ, tipF, tipZ, lift] = DIG_POSES[frame];
    return { lift, footL: [3, 0], footR: [-3, 0], grip: [gripF, 4, gripZ], tip: [tipF, 4, tipZ], handL: null };
  }
  if (row === FOUND) {
    const hop = Math.max(0, FOUND_LIFT[frame]);
    return { lift: FOUND_LIFT[frame], footL: [0, hop], footR: [0, hop], grip: [0, 10, 32], tip: [0, 10, 0], handL: [1, -18, FOUND_HAND[frame]], raise: true };
  }
  return { ...CARRY, lift: frame < 2 ? 0 : -1, footL: [0, 0], footR: [0, 0], handL: [1, -9, 15] };
}

/** Paints one frame with its feet at (ax, ay). `back` draws the up-right facing instead of the down-right one. */
function paintDigger(g: CanvasRenderingContext2D, ax: number, ay: number, back: boolean, rig: Rig, look: DiggerLook): void {
  const k = back ? -1 : 1;
  type Point = readonly [number, number];
  const at = ([f, r, z]: Vec): Point => [ax + Math.round(f - k * r), ay + Math.round(0.5 * k * f + 0.5 * r - z)];
  /** Larger is nearer the viewer. */
  const depth = ([f, r]: Vec) => 0.5 * k * f + 0.5 * r;
  const raised = ([f, r, z]: Vec): Vec => [f, r, z + rig.lift];
  const mix = (a: Point, b: Point, t: number): Point => [Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t)];
  const rect = (x: number, y: number, w: number, h: number, color: string) => {
    g.fillStyle = color;
    g.fillRect(x, y, w, h);
  };
  const line = (a: Point, b: Point, size: number, color: string) => {
    const steps = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]), 1);
    for (let i = 0; i <= steps; i += 1) {
      const [x, y] = mix(a, b, i / steps);
      rect(x - (size >> 1), y - (size >> 1), size, size, color);
    }
  };
  /** An ellipse from its top row down to row `last` (relative to the centre). */
  const disc = (cx: number, cy: number, rx: number, ry: number, color: string, last = ry) => {
    for (let dy = -ry; dy <= last; dy += 1) {
      const half = Math.floor(rx * Math.sqrt(1 - (dy * dy) / ((ry + 0.5) * (ry + 0.5))) + 0.5);
      rect(cx - half, cy + dy, half * 2, 1, color);
    }
  };

  const grip = at(raised(rig.grip));
  const tip = at(raised(rig.tip));
  const length = Math.hypot(tip[0] - grip[0], tip[1] - grip[1]) || 1;
  const shovel = () => {
    const neck = mix(grip, tip, 1 - 5 / length);
    line(grip, neck, 2, look.handle);
    line(neck, tip, 6, look.blade);
  };
  const middle: Vec = [(rig.grip[0] + rig.tip[0]) / 2, (rig.grip[1] + rig.tip[1]) / 2, 0];
  /** 0 behind the body, 1 between torso and head (over the shoulder), 2 in front. */
  const shovelLayer = depth(middle) > 1 ? 2 : depth(middle) < -1 ? 0 : 1;
  const handR = mix(grip, tip, 0.06);
  const handL = rig.handL ? at(raised(rig.handL)) : mix(grip, tip, 0.5);
  const frontR = depth(rig.grip) > 0;
  const frontL = !rig.raise && depth(rig.handL ?? middle) > 0;
  const arm = (shoulder: number, hand: Point) => line(at([0, shoulder, 27 + rig.lift]), hand, 4, look.bodyDark);
  const hand = (point: Point) => rect(point[0] - 2, point[1] - 2, 4, 4, look.skin);

  if (shovelLayer === 0) shovel();
  if (!frontL && !rig.raise) {
    arm(-7, handL);
    hand(handL);
  }
  if (!frontR) {
    arm(7, handR);
    hand(handR);
  }
  const legs = [
    { r: -3, foot: rig.footL },
    { r: 3, foot: rig.footR },
  ].sort((a, b) => depth([a.foot[0], a.r, 0]) - depth([b.foot[0], b.r, 0]));
  for (const { r, foot } of legs) {
    const sole = at([foot[0], r, foot[1]]);
    line(at([0, r, 11 + rig.lift]), [sole[0], sole[1] - 5], 5, look.hat);
    rect(sole[0] - 3, sole[1] - 4, 8, 4, look.boots);
  }
  const torso = ay - 30 - rig.lift;
  rect(ax - 7, torso, 14, 20, look.body);
  rect(ax - 8, torso + 1, 16, 18, look.body);
  rect(ax - 8, torso + 14, 16, 2, look.bodyDark);
  if (back) rect(ax - 1, torso + 1, 2, 13, look.bodyDark);
  if (shovelLayer === 1) shovel();
  if (rig.raise) {
    arm(-7, handL);
    hand(handL);
  }
  const [hx, hy] = at([1, 0, 38 + rig.lift]);
  disc(hx, hy, 9, 9, look.skin);
  // From behind the hat's neck flap covers the head down to a sliver of neck.
  if (back) disc(hx, hy, 9, 9, look.hat, 3);
  disc(hx, hy - 6, 9, 8, look.hat, 0);
  disc(hx, hy - 5, 14, 3, look.hat);
  if (back) {
    rect(hx + 7, hy - 13, 3, 4, LAMP);
  } else {
    rect(hx + 2, hy - 14, 6, 6, LAMP);
    rect(hx + 3, hy - 13, 4, 4, LAMP_CORE);
    rect(hx + 1, hy, 2, 4, look.outline);
    rect(hx + 6, hy, 2, 4, look.outline);
  }
  if (frontL) arm(-7, handL);
  if (frontR) arm(7, handR);
  if (shovelLayer === 2) shovel();
  if (frontL) hand(handL);
  if (frontR) hand(handR);
}

function bakeSheet(look: DiggerLook): HTMLCanvasElement {
  const sheet = makeCanvas(SHEET_COLUMNS * CELL, 8 * CELL);
  const g = sheet.getContext("2d")!;
  for (const back of [false, true]) {
    FRAMES.forEach((count, row) => {
      for (let frame = 0; frame < count; frame += 1) {
        paintDigger(g, frame * CELL + ANCHOR_X, ((back ? 4 : 0) + row) * CELL + ANCHOR_Y, back, rigFor(row, frame), look);
      }
    });
  }
  // 1 px outline: every empty pixel with a filled 4-neighbour.
  const image = g.getImageData(0, 0, sheet.width, sheet.height);
  const filled = image.data.slice();
  const ink = parseInt(look.outline.slice(1), 16);
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < sheet.width && y < sheet.height && filled[(y * sheet.width + x) * 4 + 3] > 0;
  for (let y = 0; y < sheet.height; y += 1) {
    for (let x = 0; x < sheet.width; x += 1) {
      if (solid(x, y) || !(solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1))) continue;
      image.data.set([ink >> 16, (ink >> 8) & 255, ink & 255, 255], (y * sheet.width + x) * 4);
    }
  }
  // Bake guard: a frame that reaches its cell border bleeds into the neighbouring frame.
  const onEdge = (n: number) => n % CELL === 0 || n % CELL === CELL - 1;
  for (let n = 0; n < sheet.width * sheet.height; n += 1) {
    if (image.data[n * 4 + 3] === 0 || !(onEdge(n % sheet.width) || onEdge(Math.floor(n / sheet.width)))) continue;
    console.error("dig-worlds quarter: a digger frame touches its sheet cell edge");
    break;
  }
  g.putImageData(image, 0, 0);
  return sheet;
}

type Spot = { x: number; y: number };

export function mount(ctx: WorldContext): () => void {
  const { canvas, state, look } = ctx;
  const g = canvas.getContext("2d")!;
  const atlas = bakeTerrain(ctx.overgrowth);
  const cursor = bakeCursor();
  const sheet = bakeSheet(look);
  const dirt = Array.from(atlas.getContext("2d")!.getImageData(TOP_PARTLY * TILE_W + 20, 15, 24, 1).data);
  const icons = new Map<string, HTMLCanvasElement>();
  const iconFor = (id: string) => {
    const cached = icons.get(id);
    if (cached) return cached;
    const image = ctx.relicIcon(id);
    if (!image) return null;
    const icon = shrinkIcon(image, ICON);
    quantize(icon, 16);
    icons.set(id, icon);
    return icon;
  };

  let spot: Spot = { ...state.start };
  let facing: Direction = "down";
  let move: { from: Spot; to: Spot; t: number } | null = null;
  let digT = -1;
  let target: Spot = spot;
  let found: { id: string; x: number; y: number; t: number } | null = null;
  let clock = 0;
  let walkClock = 0;
  let turnWait = 0;
  /** True while steps chain, so turning a corner mid-walk skips the tap-to-turn wait. */
  let chained = false;
  let bits: { x: number; y: number; vx: number; vy: number; life: number; color: string }[] = [];

  const levelOf = (cell: DigCell) => (cell.blocked ? PILLAR_LEVEL : GROUND_LEVEL - cell.hits);
  const diggable = (cell: DigCell | null): cell is DigCell => !!cell && !cell.blocked && cell.hits < DIG_HITS;
  const facedSpot = (): Spot => ({ x: spot.x + DIRECTION_STEP[facing].x, y: spot.y + DIRECTION_STEP[facing].y });
  /** World px of a cell centre at `level`. */
  const centre = (x: number, y: number, level: number) => ({ x: (x - y) * HALF_W, y: (x + y) * HALF_H - level * STEP + HALF_H });

  const input = createInput();
  const tick = () => {
    clock += 1;
    bits = bits.filter((bit) => (bit.life -= 1) > 0);
    for (const bit of bits) {
      bit.x += bit.vx;
      bit.y += bit.vy;
      bit.vy += 0.25;
    }
    if (found) {
      found.t += 1;
      if (found.t >= FOUND_TICKS) found = null;
      return;
    }
    if (digT >= 0) {
      digT += 1;
      if (digT === DIG_IMPACT) {
        const result = dig(state, target.x, target.y);
        if (result) {
          ctx.onChange();
          const at = centre(target.x, target.y, GROUND_LEVEL - result.hits);
          for (let n = 0; n < 8; n += 1) {
            const color = `rgb(${dirt.slice((n % 6) * 16, (n % 6) * 16 + 3).join(",")})`;
            bits.push({ x: at.x, y: at.y - 2, vx: ((n * 37) % 9) / 3 - 1.3, vy: -1.6 - ((n * 53) % 7) / 4, life: 16 + (n % 4) * 3, color });
          }
          if (result.relic) {
            found = { id: result.relic, ...target, t: 0 };
            digT = -1;
          }
        }
      }
      if (digT >= DIG_TICKS) digT = -1;
      return;
    }
    if (move) {
      move.t += 1;
      walkClock += 1;
      if (move.t < STEP_TICKS) return;
      spot = move.to;
      move = null;
    }
    const direction = input.direction();
    // Turn before digging, so a direction pressed together with the dig key picks the cell that is dug.
    if (direction && direction !== facing) {
      facing = direction;
      turnWait = chained ? 0 : TURN_TICKS;
    }
    if (input.digHeld()) {
      target = facedSpot();
      if (diggable(cellAt(state, target.x, target.y))) {
        digT = 0;
        chained = false;
        walkClock = 0;
        return;
      }
    }
    if (!direction) {
      chained = false;
      turnWait = 0;
      walkClock = 0;
      return;
    }
    if (turnWait > 0) {
      turnWait -= 1;
      walkClock = 0;
      return;
    }
    const to = facedSpot();
    const next = cellAt(state, to.x, to.y);
    chained = !!next && !next.blocked;
    if (chained) move = { from: spot, to, t: 0 };
    else walkClock = 0;
  };

  const draw = () => {
    const viewW = canvas.width;
    const viewH = canvas.height;
    // Where the digger stands: cell position and height tween, and the cell that draws it.
    let at = centre(spot.x, spot.y, levelOf(cellAt(state, spot.x, spot.y)!));
    let owner = spot;
    if (move) {
      const t = move.t / STEP_TICKS;
      const fromLevel = levelOf(cellAt(state, move.from.x, move.from.y)!);
      const toLevel = levelOf(cellAt(state, move.to.x, move.to.y)!);
      const climb = Math.max(0, Math.min(1, (t - 0.3) / 0.4));
      at = centre(
        move.from.x + (move.to.x - move.from.x) * t,
        move.from.y + (move.to.y - move.from.y) * t,
        fromLevel + (toLevel - fromLevel) * climb,
      );
      // Level ground: the nearer cell owns the digger. Across a step: the cell under its feet, so a pit rim hides the legs.
      // shortcut: a pillar on the other near neighbour stops hiding the digger's boot for the first half of a step;
      // upgrade to per-column clipping if pillars ever get taller or the digger wider.
      const toIsNearer = move.to.x + move.to.y > move.from.x + move.from.y;
      owner = (fromLevel === toLevel ? toIsNearer : t >= 0.5) ? move.to : move.from;
    }
    const feetX = Math.round(at.x);
    const feetY = Math.round(at.y) + 2;
    const camX = feetX - (viewW >> 1);
    const camY = feetY - (viewH >> 1) - 28;

    let row = IDLE;
    let frame = Math.floor((clock * 8) / 60) % FRAMES[IDLE];
    if (found) [row, frame] = [FOUND, FOUND_FRAMES[Math.min(FOUND_FRAMES.length - 1, Math.floor(found.t / FRAME_TICKS))]];
    else if (digT >= 0) [row, frame] = [DIG, Math.min(FRAMES[DIG] - 1, Math.floor(digT / FRAME_TICKS))];
    else if (move) [row, frame] = [WALK, Math.floor(walkClock / FRAME_TICKS) % FRAMES[WALK]];

    const faced = digT >= 0 ? target : facedSpot();
    const icon = found ? iconFor(found.id) : null;
    // The relic rises out of its pit (hidden by the front rim), then floats over to the digger's head.
    const emerge = found ? Math.min(1, found.t / 12) : 0;
    const carry = found ? Math.max(0, Math.min(1, (found.t - 12) / 12)) : 0;

    g.fillStyle = BACKDROP;
    g.fillRect(0, 0, viewW, viewH);
    for (let diagonal = 0; diagonal <= state.width + state.height - 2; diagonal += 1) {
      for (let x = Math.max(0, diagonal - state.height + 1); x <= Math.min(state.width - 1, diagonal); x += 1) {
        const y = diagonal - x;
        const cell = cellAt(state, x, y)!;
        const level = levelOf(cell);
        const left = (x - y) * HALF_W - HALF_W - camX;
        const topY = diagonal * HALF_H - level * STEP - camY;
        if (left <= -TILE_W || left >= viewW || topY >= viewH || topY + TILE_H + level * STEP <= -CELL) continue;
        if (level > 0) {
          const height = HALF_H + level * STEP;
          g.drawImage(atlas, SIDE_SLOT[level] * TILE_W, SIDE_Y, TILE_W, height, left, topY + HALF_H, TILE_W, height);
        }
        let slot = TOP_PILLAR;
        if (!cell.blocked) {
          const pick = Math.imul((x * 73856093) ^ (y * 19349663), 0x9e3779b1) >>> 28;
          const ground = pick < 2 ? 6 + pick : pick < 7 ? 4 + (cell.variant & 1) : cell.variant;
          slot = cell.hits === 0 ? ground : cell.hits < DIG_HITS ? TOP_PARTLY : TOP_DUG;
        }
        g.drawImage(atlas, slot * TILE_W, 0, TILE_W, TILE_H, left, topY, TILE_W, TILE_H);
        if (!found && x === faced.x && y === faced.y && diggable(cell)) g.drawImage(cursor, left, topY);
        if (found && icon && carry === 0 && x === found.x && y === found.y) {
          g.drawImage(icon, left + HALF_W - (ICON >> 1), topY + HALF_H + 4 - ICON - Math.round(emerge * 40));
        }
        if (x !== owner.x || y !== owner.y) continue;
        const dx = feetX - camX;
        const dy = feetY - camY;
        g.fillStyle = "rgba(0, 0, 0, 0.35)";
        for (let line = -3; line <= 3; line += 1) {
          const half = 12 - Math.abs(line) * 2;
          g.fillRect(dx - half, dy - 1 + line, half * 2, 1);
        }
        const sourceX = frame * CELL;
        const sourceY = ((facing === "up" || facing === "left" ? 4 : 0) + row) * CELL;
        if (facing === "down" || facing === "left") {
          g.save();
          g.translate(dx + CELL - ANCHOR_X, dy - ANCHOR_Y);
          g.scale(-1, 1);
          g.drawImage(sheet, sourceX, sourceY, CELL, CELL, 0, 0, CELL, CELL);
          g.restore();
        } else {
          g.drawImage(sheet, sourceX, sourceY, CELL, CELL, dx - ANCHOR_X, dy - ANCHOR_Y, CELL, CELL);
        }
      }
    }
    for (const bit of bits) {
      g.fillStyle = bit.color;
      g.fillRect(Math.round(bit.x) - camX, Math.round(bit.y) - camY, 2, 2);
    }
    if (found && icon && carry > 0) {
      const pit = centre(found.x, found.y, 0);
      const fromY = pit.y + 4 - ICON - 40;
      const overHead = feetY - 62 - ICON + [0, -1, -2, -1][Math.floor(found.t / 8) % 4];
      g.drawImage(
        icon,
        Math.round(pit.x + (feetX - pit.x) * carry) - (ICON >> 1) - camX,
        Math.round(fromY + (overHead - fromY) * carry) - camY,
      );
    }
  };

  // Not fitIntegerScale(): it keeps a fixed 640x360 canvas, which this stage shows at 1x (half the intended zoom)
  // and at a fractional scale on narrow screens. Here the scale stays whole and the view extent gives way.
  const stage = canvas.parentElement;
  canvas.style.imageRendering = "pixelated";
  const fit = () => {
    const stageW = stage?.clientWidth || VIEW_W;
    const stageH = stage?.clientHeight || VIEW_H;
    const scale = stageW >= 2 * ZOOM_MIN_VIEW * VIEW_W && stageH >= 2 * ZOOM_MIN_VIEW * VIEW_H ? 2 : 1;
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
    observer.disconnect();
    input.dispose();
  };
}
