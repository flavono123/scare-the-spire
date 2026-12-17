/**
 * Props of the dig world: the shovel and the tent, each made from its relic icon the way character-kit.ts makes a
 * character from Spine art. The art rule is .codex/skills/painted-lowpoly/SKILL.md.
 *
 *   source  the relic's icon as the site serves it (256 px)
 *   sheet   baked at mount: regions of the icon redrawn into cells (the shovel straightened along its shaft, the
 *           tent's faces unfolded flat), each with 2 px clear around it
 *   model   one geometry wearing the sheet; the world gives it the texture and the material
 *
 * A sheet is ImageData for a data texture: the colours bled under its transparent texels survive there, and a
 * canvas would premultiply them away. Sheet positions are px from the top left; a uv is one over the sheet's side.
 */
import * as THREE from "three";
import { makeCanvas } from "./shared";

type Vec2 = readonly [number, number];
type Vec3 = readonly [number, number, number];
/** A triangle's corner: its place, then its sheet px. */
type Corner = readonly [number, number, number, number, number];
type Triangle = readonly [group: number, a: Corner, b: Corner, c: Corner, flat?: boolean];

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

/** Skyline packing as character-kit.ts packs its cells, but largest first (the tent's roof is a wide fan, not a tall one): where each [width, height] lands in a square sheet, PAD clear around it. */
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
 * shades smooth and two groups meet in a crease. A flat triangle keeps its own normal, a panel creased all round;
 * the rest of its group still leans on it where they meet.
 */
function modelOf(sheet: CanvasRenderingContext2D, triangles: readonly Triangle[]): PropModel {
  const { width, height } = sheet.canvas;
  const image = sheet.getImageData(0, 0, width, height);
  bleed(image);
  const sums = new Map<string, THREE.Vector3>();
  /** Per corner: the key of the normal it shares, or its triangle's own. */
  const normals: (string | THREE.Vector3)[] = [];
  const position: number[] = [];
  const uv: number[] = [];
  for (const [group, first, second, third, flat] of triangles) {
    const corners = [first, second, third];
    const [a, b, c] = corners.map(([x, y, z]) => new THREE.Vector3(x, y, z));
    // Not normalized: a larger face weighs more.
    const normal = b.sub(a).cross(c.sub(a));
    for (const [x, y, z, u, v] of corners) {
      const key = `${group}:${[x, y, z].map((n) => Math.round(n * 1e4)).join()}`;
      sums.set(key, (sums.get(key) ?? new THREE.Vector3()).add(normal));
      normals.push(flat ? normal : key);
      position.push(x, y, z);
      uv.push(u / width, v / height);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals.flatMap((normal) => (typeof normal === "string" ? sums.get(normal)! : normal).clone().normalize().toArray()), 3));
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

  // Cutout cards along the shaft, each crossed with a second one so none is ever a line: the crescent guard and the D handle.
  const cards = (group: number, cell: number, [u0, v0, u1, v1]: readonly number[]) => {
    for (const upright of [false, true]) {
      const at = (u: number, v: number) => corner(cell, u, v, upright ? 0 : v * unit, upright ? v * unit : 0);
      quad(group + Number(upright), at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1));
    }
  };
  cards(2, SHAFT, [72, -24, 98, 24]);
  cards(4, HANDLE, SHOVEL_CELLS[HANDLE]);
  return modelOf(sheet, triangles);
}

// --- Tent.

const TENT_SHEET = 256;
/** Sheet px per world unit (the terrain has 64). */
const TENT_TEXELS = 56;
/**
 * The icon read as a bell tent seen from the front, about 20 degrees up and a little from the right: an octagon
 * whose front corner an upright door cuts off, under two flat roof panels that meet in a ridge from the tent's apex
 * to the door's. Eave radius and height, apex height, the radius the wall narrows to on the ground, and the height
 * of the door's apex.
 */
const EAVE = 1.4;
const EAVE_Y = 0.65;
const APEX_Y = 2.4;
const FOOT = 1.16;
const DOOR_Y = 1.78;
/** The cut front leaves the octagon's middle this far behind the middle of the tent's footprint. */
const TENT_BACK = 0.29;

/** Corner k of the octagon at a radius and height: 0 is the front (+z), 2 the tent's right (+x). */
const around = (radius: number, y: number, k: number): Vec3 => [radius * Math.sin((k * Math.PI) / 4), y, radius * Math.cos((k * Math.PI) / 4)];
const eave = (k: number) => around(EAVE, EAVE_Y, k);
const foot = (k: number) => around(FOOT, 0, k);
const APEX: Vec3 = [0, APEX_Y, 0];
/** Where a front roof panel ends beside the door, on the tent's right: on the plane of the apex, the side eave and the door's apex, where the icon has the eave's low corner. */
const LOW: Vec3 = [1.07, 0.54, 0.69];
/** The share of a back panel's eave its seam takes: as wide there as the icon draws a stitched seam with a little canvas beside it. */
const SEAM = 0.13;
/** The place a share t of the way along the eave from corner k to the next. */
const alongEave = (k: number, t: number): Vec3 => {
  const [x0, y0, z0] = eave(k);
  const [x1, y1, z1] = eave(k + 1);
  return [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, z0 + (z1 - z0) * t];
};
/**
 * The corners the icon shows, as [place, icon px]: the apex P, the door's apex A, and on the left and the right the
 * eave beside the door (V) and at the side (S) with the foot of the wall under them (W, G). The px sit a little
 * inside the icon's outline. For the back, which the icon does not show: J is the stitched seam that runs down
 * from the apex right of the ridge, with the canvas beside it, shaped as the edge of a roof panel; K is a stretch
 * of plain canvas between the door and the right stripe, shaped as the rest of that panel; L is the plain part of
 * the right wall from just above its eave seam, shaped as the wall under the panel.
 */
const TENT_CORNERS: Record<string, readonly [Vec3, Vec2]> = {
  P: [APEX, [130, 18]],
  A: [[0, DOOR_Y, foot(1)[2]], [115, 86]],
  VL: [[-LOW[0], LOW[1], LOW[2]], [33, 175]],
  SL: [eave(6), [20, 151]],
  WL: [foot(7), [54, 218]],
  GL: [foot(6), [21, 199]],
  VR: [LOW, [200, 179]],
  SR: [eave(2), [241, 151]],
  WR: [foot(1), [178, 220]],
  GR: [foot(2), [236, 201]],
  JP: [APEX, [129.4, 20]],
  J1: [eave(2), [136.2, 66]],
  J2: [alongEave(2, SEAM), [143.2, 65]],
  KP: [APEX, [128, 75]],
  K1: [eave(3), [164, 142]],
  K2: [alongEave(2, SEAM), [184, 142]],
  L0: [eave(3), [203, 176.5]],
  L1: [eave(2), [238, 170.5]],
  L2: [foot(2), [234, 202]],
  L3: [foot(3), [214, 224]],
};
/**
 * Cells: fans of corners round the first one, unfolded flat. `level` names two corners the cell is turned to put
 * side by side, left to right as the icon has them.
 */
const TENT_CELLS = {
  // The two front roof panels, each with its red stripe, joined along the ridge.
  roof: { fan: ["P", "SL", "VL", "A", "VR", "SR"], level: [1, 5] },
  // A roof panel of the back in two parts: the seam along one edge (laid along it, it packs small), and plain canvas for the rest.
  seam: { fan: ["JP", "J1", "J2"], level: [0, 1] },
  back: { fan: ["KP", "K1", "K2"], level: [1, 2] },
  // The door and the cheeks beside it: the dark inside (painted: three bands) in its pale frame, and the flaps folded back.
  front: { fan: ["A", "VL", "WL", "WR", "VR"], level: [2, 3] },
  // The walls under the front roof panels, as the icon has them.
  wallL: { fan: ["SL", "VL", "WL", "GL"], level: [0, 1] },
  wallR: { fan: ["SR", "GR", "WR", "VR"], level: [3, 0] },
  // A plain wall panel, the eave seam along its top.
  skirt: { fan: ["L0", "L1", "L2", "L3"], level: [0, 1] },
} as const;
type TentCell = keyof typeof TENT_CELLS;
/**
 * Faces as [smoothing group, cell, places of the cell's corners, flat]; without places a cell stands where the icon
 * shows it. The icon does not show the back half: four flat roof panels go round it, a stitched seam down every
 * edge between two panels (the last panel has one down both edges), over flat wall panels, each next to its own
 * mirror image.
 */
const TENT_FACES: readonly (readonly [number, TentCell, (readonly Vec3[])?, boolean?])[] = [
  [0, "roof"],
  ...[2, 3, 4, 5].flatMap((k) => [
    [0, "seam", [APEX, eave(k), alongEave(k, SEAM)], true] as const,
    [0, "back", [APEX, alongEave(k, k === 5 ? 1 - SEAM : 1), alongEave(k, SEAM)], true] as const,
  ]),
  [0, "seam", [APEX, eave(6), alongEave(5, 1 - SEAM)], true],
  [1, "wallL"],
  [1, "wallR"],
  ...[2, 3, 4, 5].map((k) => [1, "skirt", [eave(k + (k % 2)), eave(k + 1 - (k % 2)), foot(k + 1 - (k % 2)), foot(k + (k % 2))], true] as const),
  [2, "front"],
];

/** The tent, standing on y = 0 round the middle of its footprint with the door toward +z. The material is opaque and one-sided. */
export function tentModel(icon: HTMLImageElement): PropModel {
  const names = Object.keys(TENT_CELLS) as TentCell[];
  const flats = names.map((name) => {
    const { fan, level } = TENT_CELLS[name];
    const [origin, ...rest] = fan.map((corner) => new THREE.Vector3(...TENT_CORNERS[corner][0]));
    const [[x0, y0], [x1, y1], [x2, y2]] = fan.map((corner) => TENT_CORNERS[corner][1]);
    // The fan opens the way the icon turns, so the sheet is not the icon's mirror image.
    const turns = Math.sign((x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0));
    let angle = 0;
    const flat = rest.map((point, n) => {
      if (n > 0) angle += turns * rest[n - 1].clone().sub(origin).angleTo(point.clone().sub(origin));
      const reach = point.distanceTo(origin) * TENT_TEXELS;
      return [reach * Math.cos(angle), reach * Math.sin(angle)];
    });
    flat.unshift([0, 0]);
    const tilt = -Math.atan2(flat[level[1]][1] - flat[level[0]][1], flat[level[1]][0] - flat[level[0]][0]);
    return flat.map(([x, y]) => [x * Math.cos(tilt) - y * Math.sin(tilt), x * Math.sin(tilt) + y * Math.cos(tilt)]);
  });
  const lows = flats.map((flat) => [Math.min(...flat.map(([x]) => x)), Math.min(...flat.map(([, y]) => y))]);
  const places = pack(flats.map((flat, n) => [Math.max(...flat.map(([x]) => x)) - lows[n][0], Math.max(...flat.map(([, y]) => y)) - lows[n][1]]), TENT_SHEET);
  const cells = Object.fromEntries(names.map((name, n) => [name, flats[n].map(([x, y]): Vec2 => [x - lows[n][0] + places[n][0], y - lows[n][1] + places[n][1]])])) as Record<TentCell, Vec2[]>;

  const sheet = sheetOf(TENT_SHEET);
  const art = artOf(icon);
  for (const name of names) {
    const seen = TENT_CELLS[name].fan.map((corner) => TENT_CORNERS[corner][1]);
    for (let n = 1; n + 1 < seen.length; n += 1) warp(sheet, art, [seen[0], seen[n], seen[n + 1]], [cells[name][0], cells[name][n], cells[name][n + 1]]);
  }

  const inside = new THREE.Vector3(0, EAVE_Y / 2, 0);
  const triangles: Triangle[] = [];
  for (const [group, name, stands = TENT_CELLS[name].fan.map((corner) => TENT_CORNERS[corner][0]), flat] of TENT_FACES) {
    for (let n = 1; n + 1 < stands.length; n += 1) {
      const [a, b, c] = [0, n, n + 1].map((k): Corner => [...stands[k], ...cells[name][k]]);
      // Wound to face away from the tent's inside, whichever way the panel was mirrored.
      const [pa, pb, pc] = [a, b, c].map(([x, y, z]) => new THREE.Vector3(x, y, z));
      const out = pb.clone().sub(pa).cross(pc.clone().sub(pa)).dot(pa.add(pb).add(pc).divideScalar(3).sub(inside)) > 0;
      triangles.push(out ? [group, a, b, c, flat] : [group, a, c, b, flat]);
    }
  }
  const model = modelOf(sheet, triangles);
  model.geometry.translate(0, 0, TENT_BACK);
  return model;
}
