/**
 * Props of the dig world: the shovel, made from its relic icon the way character-kit.ts makes a character from
 * Spine art. The art rule is .codex/skills/painted-lowpoly/SKILL.md.
 *
 *   source  the relic's icon as the site serves it (256 px)
 *   sheet   baked at mount: regions of the icon redrawn into cells (the shovel straightened along its shaft), each
 *           with 2 px clear around it
 *   model   one geometry wearing the sheet; the world gives it the texture and the material
 *
 * A sheet is ImageData for a data texture: the colours bled under its transparent texels survive there, and a
 * canvas would premultiply them away. Sheet positions are px from the top left; a uv is one over the sheet's side.
 */
import * as THREE from "three";
import { makeCanvas } from "./shared";

type Vec2 = readonly [number, number];
/** A triangle's corner: its place, then its sheet px. */
type Corner = readonly [number, number, number, number, number];
type Triangle = readonly [group: number, a: Corner, b: Corner, c: Corner];

export type PropModel = { geometry: THREE.BufferGeometry; sheet: ImageData };

/**
 * Alpha from which an icon pixel is the art. The icons carry a dark halo baked around the art (alpha 127, behind an
 * edge 1 to 3 px soft) and lossy alpha inside it (never below 208 in these two): 250 would prick holes in the art.
 */
const ART = 200;
/** Alpha from which a sheet texel counts as painted. */
const OPAQUE = 128;
/** Sheet px a cell keeps clear on each side: its art grows 1 px into it, which leaves 2 px between two cells. */
const PAD = 2;

/** The icon without its halo. */
function artOf(icon: HTMLImageElement): HTMLCanvasElement {
  const canvas = makeCanvas(icon.naturalWidth, icon.naturalHeight);
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.drawImage(icon, 0, 0);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 3; i < image.data.length; i += 4) image.data[i] = image.data[i] >= ART ? 255 : 0;
  context.putImageData(image, 0, 0);
  return canvas;
}

/**
 * Draws `art` into the sheet so that three of its points land on three sheet points, inside the polygon `clip`
 * grown by 1 px: two cells cut along one line of the art then overlap instead of leaving a seam.
 */
function warp(sheet: CanvasRenderingContext2D, art: HTMLCanvasElement, from: readonly Vec2[], to: readonly Vec2[], clip: readonly Vec2[] = to): void {
  const [[x0, y0], [x1, y1], [x2, y2]] = from;
  const [[u0, v0], [u1, v1], [u2, v2]] = to;
  const det = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
  const a = ((u1 - u0) * (y2 - y0) - (u2 - u0) * (y1 - y0)) / det;
  const c = ((u2 - u0) * (x1 - x0) - (u1 - u0) * (x2 - x0)) / det;
  const b = ((v1 - v0) * (y2 - y0) - (v2 - v0) * (y1 - y0)) / det;
  const d = ((v2 - v0) * (x1 - x0) - (v1 - v0) * (x2 - x0)) / det;
  // Unit normals of the clip's edges, pointing out whichever way the polygon winds.
  const area = clip.reduce((sum, [x, y], n) => sum + x * clip[(n + 1) % clip.length][1] - clip[(n + 1) % clip.length][0] * y, 0);
  const normals = clip.map(([x, y], n) => {
    const [nx, ny] = clip[(n + 1) % clip.length];
    const length = Math.hypot(nx - x, ny - y) * Math.sign(area);
    return [(ny - y) / length, (x - nx) / length];
  });
  sheet.save();
  sheet.beginPath();
  clip.forEach(([x, y], n) => {
    // Each corner moves out along both its edges' normals; a sharp corner's mitre stops at 2 px.
    const before = normals[(n + clip.length - 1) % clip.length];
    const mitre = Math.min(2, 1 / (1 + before[0] * normals[n][0] + before[1] * normals[n][1]));
    sheet.lineTo(x + (before[0] + normals[n][0]) * mitre, y + (before[1] + normals[n][1]) * mitre);
  });
  sheet.clip();
  sheet.setTransform(a, b, c, d, u0 - a * x0 - c * y0, v0 - b * x0 - d * y0);
  sheet.drawImage(art, 0, 0);
  sheet.restore();
}

/** Spreads the colours of painted texels a few texels into the unpainted ones, nearest first (what character-kit.ts does for its cells); alpha is left alone. */
function bleed({ data, width, height }: ImageData, reach = 8): void {
  let painted = new Uint8Array(width * height);
  for (let i = 0; i < painted.length; i += 1) painted[i] = Number(data[i * 4 + 3] >= OPAQUE);
  for (let pass = 0; pass < reach; pass += 1) {
    const next = painted.slice();
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (painted[y * width + x]) continue;
        let count = 0;
        let r = 0;
        let g = 0;
        let b = 0;
        for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny += 1) {
          for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx += 1) {
            if (!painted[ny * width + nx]) continue;
            count += 1;
            r += data[(ny * width + nx) * 4];
            g += data[(ny * width + nx) * 4 + 1];
            b += data[(ny * width + nx) * 4 + 2];
          }
        }
        if (!count) continue;
        data.set([r / count, g / count, b / count], (y * width + x) * 4);
        next[y * width + x] = 1;
      }
    }
    painted = next;
  }
}

/** Skyline packing as character-kit.ts packs its cells, but largest first: where each [width, height] lands in a square sheet, PAD clear around it. */
function pack(sizes: readonly Vec2[], side: number): Vec2[] {
  const skyline = new Int16Array(side);
  const places: Vec2[] = [];
  for (const n of sizes.map((_, index) => index).sort((a, b) => sizes[b][0] * sizes[b][1] - sizes[a][0] * sizes[a][1])) {
    const width = Math.ceil(sizes[n][0]) + PAD * 2;
    let best: Vec2 = [0, Infinity];
    for (let x = 0; x + width <= side; x += 1) {
      const top = Math.max(...skyline.subarray(x, x + width));
      if (top < best[1]) best = [x, top];
    }
    const bottom = best[1] + Math.ceil(sizes[n][1]) + PAD * 2;
    if (bottom > side) throw new Error(`the cells do not fit the ${side} px sheet: bake them smaller`);
    skyline.fill(bottom, best[0], best[0] + width);
    places[n] = [best[0] + PAD, best[1] + PAD];
  }
  return places;
}

/**
 * The model of a painted sheet and its triangles. Corners at one place in one group share a normal, so a group
 * shades smooth and two groups meet in a crease.
 */
function modelOf(sheet: CanvasRenderingContext2D, triangles: readonly Triangle[]): PropModel {
  const { width, height } = sheet.canvas;
  const image = sheet.getImageData(0, 0, width, height);
  bleed(image);
  const sums = new Map<string, THREE.Vector3>();
  const keys: string[] = [];
  const position: number[] = [];
  const uv: number[] = [];
  for (const [group, ...corners] of triangles) {
    const [a, b, c] = corners.map(([x, y, z]) => new THREE.Vector3(x, y, z));
    // Not normalized: a larger face weighs more.
    const normal = b.sub(a).cross(c.sub(a));
    for (const [x, y, z, u, v] of corners) {
      const key = `${group}:${[x, y, z].map((n) => Math.round(n * 1e4)).join()}`;
      keys.push(key);
      sums.set(key, (sums.get(key) ?? new THREE.Vector3()).add(normal));
      position.push(x, y, z);
      uv.push(u / width, v / height);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(keys.flatMap((key) => sums.get(key)!.clone().normalize().toArray()), 3));
  return { geometry, sheet: image };
}

function sheetOf(side: number): CanvasRenderingContext2D {
  const context = makeCanvas(side, side).getContext("2d", { willReadFrequently: true })!;
  context.imageSmoothingQuality = "high";
  return context;
}

// --- Shovel.

const SHOVEL_SHEET = 128;
/** The shaft's axis on the icon, from the handle's top end to the blade's tip, measured on the image. */
const SHOVEL_AXIS = [[229.6, 24.6], [9.1, 234]] as const;
/** Sheet px per icon px. */
const SHOVEL_SCALE = 0.6;
/** World units from the handle's top to the blade's tip, and from the top to where the hand holds it: what the placeholder had. */
const SHOVEL_LENGTH = 1.18;
const SHOVEL_GRIP = 0.25;
/** The shaft is this many times as thick as the icon draws it, so it still reads from the game camera. */
const SHAFT_GIRTH = 1.3;
/**
 * Cells as [u0, v0, u1, v1] on the straightened icon: u is px down the shaft from the handle's top, v px across it.
 * They overlap where one part runs into the next.
 */
const SHOVEL_CELLS = [
  // The D handle: two arms and the wrapped bar across them.
  [0, -31, 46, 29],
  // The wrapped grip, the crescent guard and the bare shaft.
  [39, -25, 162, 25],
  // The blade from its socket to its tip.
  [153, -59, 306, 54],
] as const;
const [HANDLE, SHAFT, BLADE] = [0, 1, 2];

/**
 * The shovel for the rig's grip socket: the origin is where the hand holds it, +z runs down the shaft to the blade
 * and the blade lies flat in xz, its hollow side toward +y. The material cuts it out (alphaTest) and shows both sides.
 */
export function shovelModel(icon: HTMLImageElement): PropModel {
  const [top, tip] = SHOVEL_AXIS;
  const length = Math.hypot(tip[0] - top[0], tip[1] - top[1]);
  const along = [(tip[0] - top[0]) / length, (tip[1] - top[1]) / length];
  const onIcon = (u: number, v: number): Vec2 => [top[0] + along[0] * u - along[1] * v, top[1] + along[1] * u + along[0] * v];
  const places = pack(SHOVEL_CELLS.map(([u0, v0, u1, v1]) => [(u1 - u0) * SHOVEL_SCALE, (v1 - v0) * SHOVEL_SCALE]), SHOVEL_SHEET);
  const onSheet = (cell: number, u: number, v: number): Vec2 => [places[cell][0] + (u - SHOVEL_CELLS[cell][0]) * SHOVEL_SCALE, places[cell][1] + (v - SHOVEL_CELLS[cell][1]) * SHOVEL_SCALE];
  const sheet = sheetOf(SHOVEL_SHEET);
  const art = artOf(icon);
  SHOVEL_CELLS.forEach(([u0, v0, u1, v1], cell) => {
    const corners = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
    warp(sheet, art, corners.map(([u, v]) => onIcon(u, v)), corners.map(([u, v]) => onSheet(cell, u, v)));
  });

  const unit = SHOVEL_LENGTH / length;
  /** The corner at (x, y) across the shaft and u px down it, wearing (u, v) of a cell. */
  const corner = (cell: number, u: number, v: number, x: number, y: number): Corner => [x, y, u * unit - SHOVEL_GRIP, ...onSheet(cell, u, v)];
  const triangles: Triangle[] = [];
  const quad = (group: number, a: Corner, b: Corner, c: Corner, d: Corner) => triangles.push([group, a, b, c], [group, a, c, d]);

  // Blade: a cutout folded along its ridge and scooped up toward its tip, so no view finds all of it edge on.
  const rows = [155, 230, 305];
  const columns = [-58, -3, 53];
  const lift = [
    [0.05, 0, 0.05],
    [0.06, 0, 0.06],
    [0.12, 0.07, 0.12],
  ];
  const onBlade = (row: number, column: number) => corner(BLADE, rows[row], columns[column], columns[column] * unit, lift[row][column]);
  for (const row of [0, 1]) for (const column of [0, 1]) quad(0, onBlade(row, column), onBlade(row + 1, column), onBlade(row + 1, column + 1), onBlade(row, column + 1));

  // Shaft: a four-sided prism as wide as the icon draws the wrap and the wood, wearing the icon as seen from the blade's flat side.
  const rings = [
    [41, 8],
    [77, 8],
    [96, 4.6],
    [160, 4.6],
  ];
  const onShaft = (ring: number, side: number) => {
    const [u, half] = rings[ring];
    const across = Math.cos((side * Math.PI) / 2);
    // The uv stays 1.5 px inside the shaft's edge: an opaque prism must not reach the cut-out texels.
    return corner(SHAFT, u, (half - 1.5) * across, half * unit * SHAFT_GIRTH * across, half * unit * SHAFT_GIRTH * Math.sin((side * Math.PI) / 2));
  };
  for (let ring = 0; ring + 1 < rings.length; ring += 1) {
    for (let side = 0; side < 4; side += 1) quad(1, onShaft(ring, side), onShaft(ring, side + 1), onShaft(ring + 1, side + 1), onShaft(ring + 1, side));
  }

  // Cutout cards along the shaft: the crescent guard flat with the blade, the D handle as two crossed cards.
  const card = (group: number, cell: number, [u0, v0, u1, v1]: readonly number[], upright: boolean) => {
    const at = (u: number, v: number) => corner(cell, u, v, upright ? 0 : v * unit, upright ? v * unit : 0);
    quad(group, at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1));
  };
  card(2, SHAFT, [72, -24, 98, 24], false);
  card(3, HANDLE, SHOVEL_CELLS[HANDLE], false);
  card(4, HANDLE, SHOVEL_CELLS[HANDLE], true);
  return modelOf(sheet, triangles);
}
