/**
 * Dig world "topdown": a full 2D pixel, top-down tile world in the handheld RPG style family.
 * 240x160 internal canvas, 16x16 tiles, 1 px per tick grid walk (16 ticks per tile), camera locked
 * to the digger in whole pixels, one 15-colour terrain palette, integer CSS scale.
 *
 * Digger sprite sheet (an in-memory canvas built once at mount from DiggerLook, never a file).
 * 128 x 544, cells of 32 x 32:
 *   y =   0..127  facing down   rows: idle, walk, dig, found; columns: frames 0..3
 *   y = 128..255  facing up     same rows
 *   y = 256..383  facing right  same rows
 *   y = 384..511  facing left   the right block mirrored cell by cell
 *   y = 512..543  the shovel in use, one cell per facing (down, up, right, left)
 * Frames used: idle 2 (columns 2..3 repeat them), walk 4, dig 4, found 2 (always drawn facing down).
 * Feet anchor: bottom-centre of the cell on the bottom-centre of the tile; boots end on row 30 and
 * row/column 0 and 31 stay free for the 1 px outline. The carried shovel is part of the idle, walk
 * and found frames; the dig frames have empty hands and the shovel cell is drawn at DIG_HANDS.
 * The digger uses 9 colours (DiggerLook plus the lamp), under the 15-colour limit by construction.
 *
 * Input: a direction steps one tile (held, it chains); the dig key swings at the faced cell; the dig
 * key with a direction turns in place and digs that neighbour, then walks on once it is dug out.
 */
import { cellAt, dig, DIG_HITS, type DigCell } from "./core";
import {
  createInput,
  cropTexture,
  DIRECTION_STEP,
  fitIntegerScale,
  makeCanvas,
  OVERGROWTH_CROPS,
  quantize,
  shrinkIcon,
  startLoop,
  type DiggerLook,
  type Direction,
  type WorldContext,
  type WorldModule,
} from "./shared";

const VIEW_W = 240;
const VIEW_H = 160;
const TILE = 16;
const CELL = 32;
/** Ruin wall tiles around the dig field, so the camera has a world edge to stop at. */
const MARGIN = 2;
const PALETTE = 15;
const ICON = 16;
/** Pixels a pillar rises over the cell behind it. shortcut: 6 px instead of the spec's 16 (a 16x32 pillar hides the dig state of the cell behind it); raise it if pillars get their own art. */
const PILLAR_RISE = 6;

const STEP_TICKS = 16;
const WALK_FRAME_TICKS = 8;
const IDLE_FRAME_TICKS = 27;
const DIG_FRAME_TICKS = 6;
const DIG_STRIKE_TICK = 12;
const DIG_TICKS = 24;
const FOUND_TICKS = 60;
const FOUND_FRAME_TICKS = 15;

/** Palette steps a dug pixel moves toward the darkest terrain colour (the spec's 1 and 2 steps were too close to tell apart). */
const PARTLY_STEPS = 3;
const DUG_STEPS = 6;
/** The brightest palette index the inside of a fully dug hole may keep. */
const DUG_DARKEST = 1;
/** Output range of the shared terrain level, and how much darker a pillar front is than its top. */
const TONE_LOW = 14;
const TONE_HIGH = 190;
const FRONT_SHADE = 0.4;
const TOP_LIGHT = "rgba(200,215,170,0.2)";
/** A glowing vine flower on overgrowth-a.webp as [x, y, size], measured on the image, and its size as a ground overlay. */
const FLOWER_CROP = [1289, 386, 24] as const;
const FLOWER_SIZE = 8;
const FLOWER_KEY = 90;
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

const LAMP = "#ffe98a";
const ROW_IDLE = 0;
const ROW_WALK = 1;
const ROW_DIG = 2;
const ROW_FOUND = 3;
type View = "down" | "up" | "right";
const VIEWS: View[] = ["down", "up", "right"];
const BLOCK: Record<Direction, number> = { down: 0, up: 1, right: 2, left: 3 };
const TOOL_Y = CELL * 16;

/** Where the hands hold the shovel in each dig frame, in cell pixels (left mirrors right). */
const DIG_HANDS: Record<View, [number, number][]> = {
  down: [[15, 16], [15, 20], [15, 24], [15, 20]],
  up: [[15, 20], [15, 17], [15, 14], [15, 17]],
  right: [[19, 14], [21, 17], [22, 21], [21, 17]],
};
/** The grip of the shovel inside its own cell. */
const TOOL_GRIP: Record<View, [number, number]> = { down: [15, 4], up: [15, 23], right: [6, 10] };

function paintDigger(g: CanvasRenderingContext2D, ox: number, oy: number, facing: View, row: number, frame: number, look: DiggerLook) {
  const found = row === ROW_FOUND;
  const view = found ? "down" : facing;
  const lift = found ? frame & 1 : 0;
  const r = (x: number, y: number, w: number, h: number, color: string) => {
    g.fillStyle = color;
    g.fillRect(ox + x, oy + y - lift, w, h);
  };
  const stride = row === ROW_WALK ? [0, 1, 0, -1][frame] : 0;
  const crouch = row === ROW_DIG && frame === 2 ? 1 : 0;
  const top = 5 - Math.abs(stride) + crouch;
  const head = top + (row === ROW_IDLE ? frame & 1 : 0);
  const hip = 26 - Math.abs(stride) + crouch;
  const side = view === "right";

  if (row !== ROW_DIG) {
    const sx = view === "down" ? 8 : view === "up" ? 23 : 22;
    r(sx, top + 9, 1, 12, look.handle);
    r(sx - 1, top + 9, 3, 1, look.handle);
    r(sx - 1, top + 21, 3, 4, look.blade);
    r(sx, top + 25, 1, 1, look.blade);
  }

  // Legs and boots: [back or screen-left, front or screen-right].
  const raised = side ? [stride > 0 ? 1 : 0, stride < 0 ? 1 : 0] : [stride > 0 ? 2 : 0, stride < 0 ? 2 : 0];
  if (side && stride === 0) {
    r(14, hip, 4, 29 - hip, look.bodyDark);
    r(14, 29, 5, 2, look.boots);
  } else {
    // Side view: the far leg is a shade darker, so the two strides of the walk read as different legs.
    r(12, hip, 3, 29 - hip - raised[0], side && stride > 0 ? look.hat : look.bodyDark);
    r(11, 29 - raised[0], 4, 2, look.boots);
    r(17, hip, 3, 29 - hip - raised[1], side && stride < 0 ? look.hat : look.bodyDark);
    r(17, 29 - raised[1], side ? 5 : 4, 2, look.boots);
  }

  const bx = side ? 12 : 11;
  const bw = side ? 8 : 10;
  r(bx, top + 12, bw, hip - top - 12, look.body);
  r(bx, hip - 2, bw, 2, look.bodyDark);

  const hx = side ? 12 : 11;
  const hw = side ? 9 : 10;
  r(hx, head + 6, hw, 5, look.skin);
  r(hx + 1, head + 11, hw - 2, 1, look.skin);
  if (view === "down") {
    r(13, head + 8, 1, 2, look.outline);
    r(18, head + 8, 1, 2, look.outline);
    if (found) r(15, head + 10, 2, 1, look.outline);
  } else if (side) {
    r(18, head + 8, 1, 2, look.outline);
    r(12, head + 6, 2, 3, look.hat);
  } else {
    r(11, head + 6, 10, 3, look.hat);
  }

  const brim = side ? 1 : 0;
  r(9 + brim, head + 3, 14, 1, look.hat);
  r(8 + brim, head + 4, 16, 1, look.hat);
  r(9 + brim, head + 5, 14, 1, look.hat);
  r(hx + 1, head, hw - 2, 1, look.hat);
  r(hx, head + 1, hw, 2, look.hat);
  r(hx, head + 3, hw, 1, look.body);
  if (view === "down") r(15, head + 1, 2, 2, LAMP);
  if (side) r(20, head + 1, 2, 2, LAMP);

  const shoulder = top + 12;
  if (found) {
    for (const ax of [9, 21]) {
      r(ax, head + 2, 2, shoulder - head, look.bodyDark);
      r(ax, head, 2, 2, look.skin);
    }
  } else if (row === ROW_DIG) {
    const [handX, handY] = DIG_HANDS[view][frame];
    if (view === "down") {
      const length = Math.max(2, Math.min(6, handY - shoulder));
      r(9, shoulder, 2, length, look.bodyDark);
      r(21, shoulder, 2, length, look.bodyDark);
      r(11, handY - 1, 3, 2, look.bodyDark);
      r(18, handY - 1, 3, 2, look.bodyDark);
      r(14, handY - 1, 4, 2, look.skin);
    } else if (view === "up") {
      const up = [2, 1, 0, 1][frame];
      r(9, shoulder - up, 2, 6, look.bodyDark);
      r(21, shoulder - up, 2, 6, look.bodyDark);
    } else {
      const from = Math.min(handY - 1, shoulder);
      r(15, from, 2, Math.max(handY, shoulder + 1) - from + 1, look.bodyDark);
      r(16, handY - 1, handX - 16, 2, look.bodyDark);
      r(handX, handY - 1, 2, 2, look.skin);
    }
  } else if (side) {
    r(15, shoulder, 2, 4, look.bodyDark);
    r(17, shoulder + 2, 4, 2, look.bodyDark);
    r(21, shoulder + 2, 1, 2, look.skin);
  } else {
    r(9, shoulder, 2, 6 - stride, look.bodyDark);
    r(9, shoulder + 6 - stride, 2, 1, look.skin);
    r(21, shoulder, 2, 6 + stride, look.bodyDark);
    r(21, shoulder + 6 + stride, 2, 1, look.skin);
  }
}

/** The shovel as it is swung: grip at TOOL_GRIP, blade toward the faced cell. */
function paintTool(g: CanvasRenderingContext2D, ox: number, oy: number, view: View, look: DiggerLook) {
  const r = (x: number, y: number, w: number, h: number, color: string) => {
    g.fillStyle = color;
    g.fillRect(ox + x, oy + y, w, h);
  };
  if (view === "right") {
    for (let i = 0; i < 8; i += 1) r(6 + i, 10 + (i >> 1), 2, 1, look.handle);
    r(14, 13, 4, 4, look.blade);
    r(18, 14, 1, 3, look.blade);
    return;
  }
  const flip = (y: number, h: number) => (view === "down" ? y : 27 - y - h + 1);
  r(14, flip(4, 1), 3, 1, look.handle);
  r(15, flip(5, 12), 1, 12, look.handle);
  r(13, flip(17, 4), 5, 4, look.blade);
  r(14, flip(21, 1), 3, 1, look.blade);
}

function buildSheet(look: DiggerLook): HTMLCanvasElement {
  const sheet = makeCanvas(CELL * 4, TOOL_Y + CELL);
  const g = sheet.getContext("2d", { willReadFrequently: true })!;
  g.imageSmoothingEnabled = false;
  const mirror = (sx: number, sy: number, dx: number, dy: number) => {
    g.setTransform(-1, 0, 0, 1, dx + CELL, dy);
    g.drawImage(sheet, sx, sy, CELL, CELL, 0, 0, CELL, CELL);
    g.setTransform(1, 0, 0, 1, 0, 0);
  };
  VIEWS.forEach((view, block) => {
    for (let row = 0; row < 4; row += 1) {
      for (let frame = 0; frame < 4; frame += 1) {
        const y = (block * 4 + row) * CELL;
        paintDigger(g, frame * CELL, y, view, row, frame, look);
        if (view === "right") mirror(frame * CELL, y, frame * CELL, y + CELL * 4);
      }
    }
    paintTool(g, block * CELL, TOOL_Y, view, look);
  });
  mirror(BLOCK.right * CELL, TOOL_Y, BLOCK.left * CELL, TOOL_Y);

  // 1 px outline: 4-neighbour dilation of the alpha mask. The art never touches a cell edge, so cells cannot bleed.
  const image = g.getImageData(0, 0, sheet.width, sheet.height);
  const pixels = new Uint32Array(image.data.buffer);
  const solid = pixels.map((value) => value >>> 24);
  g.fillStyle = look.outline;
  for (let i = 0; i < pixels.length; i += 1) {
    if (!solid[i] && (solid[i - 1] || solid[i + 1] || solid[i - sheet.width] || solid[i + sheet.width])) {
      g.fillRect(i % sheet.width, Math.floor(i / sheet.width), 1, 1);
    }
  }
  return sheet;
}

const css = (packed: number) => `rgb(${packed & 255},${(packed >> 8) & 255},${(packed >> 16) & 255})`;

/** Floor tiles in their three dig states and the pillars, all on one 15-colour palette. */
function buildTerrain(image: HTMLImageElement) {
  const floors = [...OVERGROWTH_CROPS.flagstone, ...OVERGROWTH_CROPS.grass];
  const stones = OVERGROWTH_CROPS.stone.map((crop) => cropTexture(image, crop, TILE));
  const sources = [...floors.map((crop) => cropTexture(image, crop, TILE, { mirror: true })), ...stones, ...stones];
  const atlas = makeCanvas(TILE * (sources.length + 1), TILE);
  const g = atlas.getContext("2d", { willReadFrequently: true })!;
  sources.forEach((tile, n) => g.drawImage(tile, n * TILE, 0));
  // One shared level for all terrain (the source art is very dark), so stone stays darker than the floor as painted.
  const raw = g.getImageData(0, 0, atlas.width, TILE);
  let low = 255;
  let high = 0;
  for (let i = 0; i < raw.data.length; i += 1) {
    if (i % 4 === 3) continue;
    low = Math.min(low, raw.data[i]);
    // The white point comes from the floor tiles only: the stone crops hold a few glowing flower pixels.
    if ((i >> 2) % atlas.width < floors.length * TILE) high = Math.max(high, raw.data[i]);
  }
  for (let i = 0; i < raw.data.length; i += 1) {
    if (i % 4 !== 3) raw.data[i] = TONE_LOW + ((raw.data[i] - low) * (TONE_HIGH - TONE_LOW)) / (high - low);
  }
  g.putImageData(raw, 0, 0);
  // The first copy of each stone tile is the lit top of a pillar, the second its shaded front face.
  g.fillStyle = TOP_LIGHT;
  g.fillRect(floors.length * TILE, 0, stones.length * TILE, TILE);
  g.fillStyle = `rgba(0,0,0,${FRONT_SHADE})`;
  g.fillRect((floors.length + stones.length) * TILE, 0, stones.length * TILE, TILE);
  // The flower joins the atlas after the level (it is leveled on its own) so its glow gets palette entries.
  g.drawImage(cropTexture(image, FLOWER_CROP, FLOWER_SIZE, { level: true }), sources.length * TILE, 0);
  quantize(atlas, PALETTE);

  const luma = (v: number) => (v & 255) * 0.299 + ((v >> 8) & 255) * 0.587 + ((v >> 16) & 255) * 0.114;
  const palette = [...new Set(new Uint32Array(g.getImageData(0, 0, atlas.width, TILE).data.buffer))]
    .filter((value) => value >>> 24)
    .sort((a, b) => luma(a) - luma(b));
  const darker = (value: number, steps: number) => palette[Math.max(0, palette.indexOf(value) - steps)];
  // Nearly the whole tile, so a hole in the cell above the digger still shows around the hat and head.
  const inHole = (x: number, y: number) => ((x - 7.5) / 7.5) ** 2 + ((y - 7.5) / 6.5) ** 2 <= 1;

  const floor = floors.map((_, n) =>
    [0, 1, 2].map((hits) => {
      const tile = makeCanvas(TILE, TILE);
      const tileCtx = tile.getContext("2d")!;
      tileCtx.drawImage(atlas, n * TILE, 0, TILE, TILE, 0, 0, TILE, TILE);
      if (hits === 0) return tile;
      const data = tileCtx.getImageData(0, 0, TILE, TILE);
      const pixels = new Uint32Array(data.data.buffer);
      for (let y = 0; y < TILE; y += 1) {
        for (let x = 0; x < TILE; x += 1) {
          if (!inHole(x, y)) continue;
          const i = y * TILE + x;
          const rim = !inHole(x - 1, y) || !inHole(x + 1, y) || !inHole(x, y - 1) || !inHole(x, y + 1);
          if (hits === 1) {
            if (BAYER4[(y & 3) * 4 + (x & 3)] < 8) pixels[i] = darker(pixels[i], PARTLY_STEPS);
          } else {
            // Capped to the darkest colours, so a hole in a bright tile is a pit too and not a ring around lit floor.
            pixels[i] = rim ? palette[0] : palette[Math.min(DUG_DARKEST, palette.indexOf(darker(pixels[i], DUG_STEPS)))];
          }
        }
      }
      tileCtx.putImageData(data, 0, 0);
      return tile;
    }),
  );

  const pillars = OVERGROWTH_CROPS.stone.map((_, n) => {
    const height = TILE + PILLAR_RISE;
    const pillar = makeCanvas(TILE, height);
    const pillarCtx = pillar.getContext("2d")!;
    pillarCtx.drawImage(atlas, (floors.length + n) * TILE, 0, TILE, 12, 0, 0, TILE, 12);
    pillarCtx.drawImage(atlas, (floors.length + 2 + n) * TILE, 0, TILE, height - 12, 0, 12, TILE, height - 12);
    pillarCtx.fillStyle = css(palette[0]);
    pillarCtx.fillRect(0, 0, TILE, 1);
    pillarCtx.fillRect(0, 12, TILE, 1);
    pillarCtx.fillRect(0, height - 1, TILE, 1);
    pillarCtx.fillRect(0, 0, 1, height);
    pillarCtx.fillRect(TILE - 1, 0, 1, height);
    return pillar;
  });

  // Only the glowing petals stay; the dark vine behind them is keyed out.
  const flower = makeCanvas(FLOWER_SIZE, FLOWER_SIZE);
  const flowerCtx = flower.getContext("2d")!;
  flowerCtx.drawImage(atlas, sources.length * TILE, 0, FLOWER_SIZE, FLOWER_SIZE, 0, 0, FLOWER_SIZE, FLOWER_SIZE);
  const petals = flowerCtx.getImageData(0, 0, FLOWER_SIZE, FLOWER_SIZE);
  const petalPixels = new Uint32Array(petals.data.buffer);
  petalPixels.forEach((value, i) => {
    if (luma(value) < FLOWER_KEY) petalPixels[i] = 0;
  });
  flowerCtx.putImageData(petals, 0, 0);

  return { floor, pillars, flower, shadow: css(palette[0]) };
}

export const mount: WorldModule["mount"] = (ctx: WorldContext) => {
  const { canvas, state, look } = ctx;
  canvas.width = VIEW_W;
  canvas.height = VIEW_H;
  const g = canvas.getContext("2d")!;
  g.imageSmoothingEnabled = false;
  // shortcut: whole CSS multiples only, so a fractional devicePixelRatio (browser zoom, 125% displays) gives uneven pixels; size from devicePixelContentBox if that matters.
  const unfit = fitIntegerScale(canvas);
  const input = createInput();
  const sheet = buildSheet(look);
  const terrain = buildTerrain(ctx.overgrowth);
  const icons = new Map<string, HTMLCanvasElement>();
  const worldW = (state.width + MARGIN * 2) * TILE;
  const worldH = (state.height + MARGIN * 2) * TILE;

  let { x, y } = state.start;
  let facing: Direction = "down";
  let mode: "idle" | "walk" | "dig" | "found" = "idle";
  let ticks = 0;
  let steps = 0;
  let foundId: string | null = null;
  // Read by the headless check to follow the digger; nothing in the app depends on it.
  const publish = () => (canvas.dataset.digAt = `${x},${y}`);
  publish();

  const faced = () => ({ x: x + DIRECTION_STEP[facing].x, y: y + DIRECTION_STEP[facing].y });

  const tick = () => {
    ticks += 1;
    if (mode === "walk" && ticks === STEP_TICKS) {
      ({ x, y } = faced());
      steps += 1;
      mode = "idle";
      publish();
    } else if (mode === "dig") {
      if (ticks === DIG_STRIKE_TICK) {
        const target = faced();
        const result = dig(state, target.x, target.y);
        if (result) {
          foundId = result.relic;
          ctx.onChange();
        }
      } else if (ticks === DIG_TICKS) {
        mode = foundId ? "found" : "idle";
        ticks = 0;
      }
    } else if (mode === "found" && ticks === FOUND_TICKS) {
      foundId = null;
      mode = "idle";
    }
    if (mode !== "idle") return;
    // Input is read only here, when a step or a swing has completed, so a held key chains.
    const direction = input.direction();
    if (direction) facing = direction;
    const target = faced();
    const cell = cellAt(state, target.x, target.y);
    if (!cell || cell.blocked) return;
    // The dig key wins over walking, so dig + direction turns in place and digs that neighbour
    // (a direction alone always steps); once the cell is dug out the held direction walks on.
    if (input.digHeld() && cell.hits < DIG_HITS) mode = "dig";
    else if (direction) mode = "walk";
    else return;
    ticks = 0;
  };

  const icon = (id: string) => {
    let small = icons.get(id);
    const image = small ? null : ctx.relicIcon(id);
    if (image) {
      small = shrinkIcon(image, ICON);
      quantize(small, PALETTE);
      icons.set(id, small);
    }
    return small ?? null;
  };

  const floorOf = (cell: DigCell, cx: number, cy: number) =>
    terrain.floor[(cx * 7 + cy * 13 + cell.variant) % 3 === 0 ? 4 + (cell.variant & 1) : cell.variant][cell.hits];

  const draw = () => {
    const moved = mode === "walk" ? ticks : 0;
    const px = (x + MARGIN) * TILE + DIRECTION_STEP[facing].x * moved;
    const py = (y + MARGIN) * TILE + DIRECTION_STEP[facing].y * moved;
    const camX = Math.max(0, Math.min(worldW - VIEW_W, px + TILE / 2 - VIEW_W / 2));
    const camY = Math.max(0, Math.min(worldH - VIEW_H, py + TILE / 2 - VIEW_H / 2));
    const firstX = Math.floor(camX / TILE);
    const firstY = Math.floor(camY / TILE);
    const diggerRow = Math.floor((py + TILE - 1) / TILE);

    for (let ty = firstY; ty <= firstY + VIEW_H / TILE; ty += 1) {
      for (let tx = firstX; tx <= firstX + VIEW_W / TILE; tx += 1) {
        const cell = cellAt(state, tx - MARGIN, ty - MARGIN);
        if (!cell || cell.blocked) continue;
        g.drawImage(floorOf(cell, tx, ty), tx * TILE - camX, ty * TILE - camY);
        if (cell.hits === 0 && (tx * 31 + ty * 17) % 9 === 0) {
          g.drawImage(terrain.flower, tx * TILE + 2 + cell.variant * 2 - camX, ty * TILE + 4 + (cell.variant & 1) * 3 - camY);
        }
      }
    }

    // Pillars and the digger, back to front by row. One row past the view for the pillar tops that rise into it.
    for (let ty = firstY; ty <= firstY + VIEW_H / TILE + 1; ty += 1) {
      for (let tx = firstX; tx <= firstX + VIEW_W / TILE; tx += 1) {
        const cell = cellAt(state, tx - MARGIN, ty - MARGIN);
        if (cell && !cell.blocked) continue;
        const variant = cell ? cell.variant & 1 : (tx * 7 + ty * 13) & 1;
        g.drawImage(terrain.pillars[variant], tx * TILE - camX, ty * TILE - PILLAR_RISE - camY);
      }
      if (ty !== diggerRow) continue;
      const sx = px - (CELL - TILE) / 2 - camX;
      const sy = py - (CELL - TILE) - camY;
      g.fillStyle = terrain.shadow;
      g.fillRect(sx + 10, sy + 29, 12, 3);
      g.fillRect(sx + 9, sy + 30, 14, 1);
      const frame =
        mode === "walk"
          ? ((steps & 1) * 2 + Math.floor(ticks / WALK_FRAME_TICKS) + 1) & 3
          : mode === "dig"
            ? Math.min(3, Math.floor(ticks / DIG_FRAME_TICKS))
            : mode === "found"
              ? Math.floor(ticks / FOUND_FRAME_TICKS) & 1
              : Math.floor(ticks / IDLE_FRAME_TICKS) & 1;
      const row = mode === "walk" ? ROW_WALK : mode === "dig" ? ROW_DIG : mode === "found" ? ROW_FOUND : ROW_IDLE;
      const body = () => g.drawImage(sheet, frame * CELL, (BLOCK[facing] * 4 + row) * CELL, CELL, CELL, sx, sy, CELL, CELL);
      if (mode !== "dig") {
        body();
      } else {
        const view = facing === "left" ? "right" : facing;
        const [handX, handY] = DIG_HANDS[view][frame];
        const [gripX, gripY] = TOOL_GRIP[view];
        const offsetX = facing === "left" ? gripX - handX : handX - gripX;
        const tool = () => g.drawImage(sheet, BLOCK[facing] * CELL, TOOL_Y, CELL, CELL, sx + offsetX, sy + handY - gripY, CELL, CELL);
        // Facing up the shovel is beyond the digger, so it goes under the sprite.
        if (facing === "up") tool();
        body();
        if (facing !== "up") tool();
      }
      const held = mode === "found" && foundId ? icon(foundId) : null;
      if (held) g.drawImage(held, sx + (CELL - ICON) / 2, sy - ICON + 3 - (frame & 1));
    }
  };

  const stop = startLoop(tick, draw);
  return () => {
    stop();
    input.dispose();
    unfit();
  };
};
