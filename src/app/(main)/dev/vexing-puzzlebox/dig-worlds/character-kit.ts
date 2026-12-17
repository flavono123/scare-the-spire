/**
 * Character kit of the dig world: turns a character's Spine art into a painted low-poly rig.
 * The art rule is .codex/skills/painted-lowpoly/SKILL.md. One character is one file in ./characters, which the
 * page reads as source and the world runs outside the bundle: such a file imports types only.
 *
 *   source sheet  the game's Spine actor: the combat skeleton wearing the merchant-room atlas (its sharpest)
 *   dig sheet     one 256 px sheet baked at mount: each part's slots drawn upright into a cell, with edge
 *                 colours spread into what the 2D art never shows
 *   rig           each cell lofted into rings on its silhouette (or cut out as a card) and hung on the joints
 *                 the skeleton gives
 *
 * Units: Spine units for everything read off the skeleton and for every hand-set length in a character file;
 * the rig's root scales them by WORLD_SCALE x the character's in-game scale.
 * Build axes: x is depth (the sprite's viewer stands at -x), y is up, z is the sprite's right. A "side"
 * character faces +z as built; a "front" one is turned a quarter so the sprite's viewer side becomes its front.
 */
import * as THREE from "three";
import type { Skeleton, Slot, TextureAtlasRegion } from "@esotericsoftware/spine-player";
import { loadSpinePlayerRuntime, type SpinePlayerRuntime } from "@/lib/spine-player-runtime";
import { loadImage, makeCanvas, type SpineArt } from "./shared";

/** World units per game pixel (a Spine unit x the in-game scale): the Ironclad stands about 1.7 units tall. */
export const WORLD_SCALE = 0.0059;
/** Side of the dig sheet in px. */
const SHEET = 256;
/** Alpha from which a sheet pixel counts as the part. */
const OPAQUE = 128;
/** Bilinear taps per sheet pixel and axis when a cell is drawn. */
const SUPERSAMPLE = 3;
/** Vertices around a loft ring. */
const SEGMENTS = 8;
/** Sheet px a painted back reaches past each side of the silhouette. */
const BACK = 4;
/** Px per Spine unit of drawBody(). */
const BODY_SCALE = 0.5;

type Vec3 = readonly [number, number, number];

/** One row of the world's pose table: [legA, legB, armShovel, armFree, shovelPitch, lean, bob]; radians, bob in world units. */
export type Pose = readonly [number, number, number, number, number, number, number];
/** The channels a character maps to its joints. A negative value swings a hanging limb forward; a positive lean pitches forward. */
export type JointChannel = "legA" | "legB" | "armShovel" | "armFree" | "lean";
const CHANNEL_INDEX: Record<JointChannel, number> = { legA: 0, legB: 1, armShovel: 2, armFree: 3, lean: 5 };

export type PartDef = {
  /** Bone that carries the part: its cell is drawn upright along it, and its origin is the joint to the parent. */
  bone: string;
  /** Bone whose origin is the joint instead (a shin hangs from the knee, though its bone starts at the ankle). */
  joint?: string;
  /** Slots drawn into the cell, in the skeleton's draw order. */
  slots: string[];
  /** Parent part, listed before this one. Exactly one part, the root, has none. */
  parent?: string;
  /**
   * Direction that stands upright in the cell and in the rest pose, as a world angle in degrees at the reference
   * pose (90 keeps the part as the pose shows it). Default: along `bone`, toward whichever end is higher, so a
   * limb hangs and a trunk stands; a limb the pose holds raised needs its bone's angle + 180 to hang.
   */
  up?: number;
  /** Long side of the cell in sheet px. */
  cell: number;
  /** A double-sided alphaTest cutout in the sprite's plane instead of a loft: for what is thin and jagged. */
  card?: boolean;
  /** Rings of the loft (default 8), placed where the silhouette bends most. */
  rings?: number;
  /** Paint the far half with stretched edge colours instead of mirroring the near half: a face must not repeat on the back of a "front" head. */
  paintBack?: boolean;
};

/** What the source art cannot give, set by eye. Lengths in Spine units, angles in radians, axes as built (see the header). */
export type HandSet = {
  /** Depth over width of each loft's rings; 1 (round) where a part is not listed. */
  thick: Record<string, number>;
  /** Near/far pairs of a side view: both joints move to their mean and `gap` apart in depth to either side. */
  pairs?: [near: string, far: string, gap: number][];
  /**
   * Rest placement in the parent's frame. `depth` pushes the joint the skeleton gives away from the sprite's
   * viewer (negative: toward); `at` replaces that joint outright; `turn` spins in the sprite's plane (x), then
   * yaws about up (y), then rolls about the sprite's right (z).
   */
  place?: Record<string, { depth?: number; at?: Vec3; turn?: Vec3 }>;
  /** Height the lowest point of the parts hovers above the ground; they stand on it when omitted. */
  lift?: number;
};

export type Frame = { pose: Pose; mode: string; /** Seconds in this mode. */ t: number };

export type CharacterDef = {
  /** Scale of the creature's visuals in the game (res://scenes/creature_visuals/<c>.tscn). */
  scale: number;
  /** Where the sprite is seen from: "side" (default, it faces right) or "front" (it faces the viewer). */
  view?: "side" | "front";
  /** Reference pose as [animation, seconds]; the setup pose when omitted. */
  pose?: [string, number];
  /** Slots that show at the reference pose and are left out (shadow, effects). Every other showing slot belongs in a part. */
  skip: string[];
  parts: Record<string, PartDef>;
  /**
   * Parts each joint channel turns, with the share of the channel's value each takes. A joint that bends one way
   * (a knee, an elbow) takes [share of a negative value, share of a positive value].
   */
  drive: Partial<Record<JointChannel, Record<string, number | readonly [number, number]>>>;
  /** The hand that holds the shovel: the socket sits at `bone`'s origin and rides `part`. */
  shovel: { part: string; bone: string };
  handSet: HandSet;
  /**
   * The one escape hatch: runs once on the assembled rig, and may return a hook that runs every frame after the
   * pose table has turned the joints and before the rig is stood on the ground.
   */
  custom?: (rig: Rig) => void | ((frame: Frame) => void);
};

export type Rig = {
  /** Add to a holder at the feet; the character faces the holder's +z. */
  root: THREE.Group;
  /** Joint nodes by part name: each holds its mesh and its child joints, in Spine units. */
  parts: Record<string, THREE.Group>;
  /** Grip of the shovel hand, in world units; its -z to +z is the shaft. */
  shovel: THREE.Group;
  /** The baked dig sheet. */
  sheet: ImageData;
  /** The sheet's materials and three itself, for meshes a `custom` hook adds (a character file cannot import). */
  loft: THREE.Material;
  card: THREE.Material;
  three: typeof THREE;
  /** World units per Spine unit. */
  unit: number;
  triangles: number;
  /** Poses the rig from a row of the pose table and stands it on the ground, or poses it as the sprite's reference pose when `pose` is null. */
  apply: (pose: Pose | null, mode?: string, t?: number) => void;
  dispose: () => void;
};

export type Actor = { runtime: SpinePlayerRuntime; skeleton: Skeleton; pages: Map<string, ImageData> };

export async function loadActor(art: SpineArt): Promise<Actor> {
  const get = async (url: string) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${response.status} ${url}`);
    return response;
  };
  const [runtime, atlasText, binary] = await Promise.all([
    loadSpinePlayerRuntime(),
    get(art.atlasUrl).then((response) => response.text()),
    get(art.binaryUrl).then((response) => response.arrayBuffer()),
  ]);
  // The runtime's own parser: it knows bounds, offsets and rotate:90.
  const atlas = new runtime.TextureAtlas(atlasText);
  const pages = new Map<string, ImageData>();
  await Promise.all(
    atlas.pages.map(async (page) => {
      const url = art.textureUrls.find((candidate) => candidate.split("?")[0].endsWith(`/${page.name}`));
      if (!url) throw new Error(`no texture for atlas page ${page.name}`);
      const image = await loadImage(url);
      const context = makeCanvas(image.naturalWidth, image.naturalHeight).getContext("2d", { willReadFrequently: true })!;
      context.drawImage(image, 0, 0);
      pages.set(page.name, context.getImageData(0, 0, image.naturalWidth, image.naturalHeight));
    }),
  );
  const data = new runtime.SkeletonBinary(new runtime.AtlasAttachmentLoader(atlas)).readSkeletonData(new Uint8Array(binary));
  return { runtime, skeleton: new runtime.Skeleton(data), pages };
}

function poseActor({ runtime, skeleton }: Actor, pose?: [string, number]): void {
  skeleton.setToSetupPose();
  if (pose) {
    const state = new runtime.AnimationState(new runtime.AnimationStateData(skeleton.data));
    state.setAnimation(0, pose[0], true).trackTime = pose[1];
    state.apply(skeleton);
  }
  skeleton.updateWorldTransform(runtime.Physics.pose);
}

/** One slot's triangles at the current pose: world vertices, page uvs, and the page they sample. */
type Shape = { verts: number[]; uvs: ArrayLike<number>; indices: ArrayLike<number>; page: ImageData; tint: number[] };

function shapeOf({ runtime, skeleton, pages }: Actor, slot: Slot): Shape | null {
  const attachment = slot.getAttachment();
  let verts: number[];
  let indices: ArrayLike<number>;
  if (attachment instanceof runtime.RegionAttachment) {
    verts = new Array<number>(8);
    attachment.computeWorldVertices(slot, verts, 0, 2);
    indices = [0, 1, 2, 2, 3, 0];
  } else if (attachment instanceof runtime.MeshAttachment) {
    verts = new Array<number>(attachment.worldVerticesLength);
    attachment.computeWorldVertices(slot, 0, attachment.worldVerticesLength, verts, 0, 2);
    indices = attachment.triangles;
  } else return null;
  const page = pages.get((attachment.region as TextureAtlasRegion).page.name);
  const tint = (["r", "g", "b", "a"] as const).map((c) => skeleton.color[c] * slot.color[c] * attachment.color[c]);
  return page && slot.bone.active && tint[3] > 0 ? { verts, uvs: attachment.uvs, indices, page, tint } : null;
}

/**
 * Draws shapes in order into a width x height straight-alpha image. A world point (x, y) lands on pixel
 * (m[0]x + m[1]y + m[2], m[3]x + m[4]y + m[5]). A software rasterizer with samples^2 bilinear taps per pixel:
 * shrinking the source needs no mipmaps, triangles that share an edge leave no seam, and colours never pass
 * through a premultiplied canvas.
 */
function rasterize(shapes: Shape[], m: readonly number[], width: number, height: number, samples = SUPERSAMPLE): ImageData {
  const w = width * samples;
  const h = height * samples;
  // Premultiplied.
  const acc = new Float32Array(w * h * 4);
  const corner = new Float64Array(12);
  for (const { verts, uvs, indices, page, tint } of shapes) {
    const src = page.data;
    const stride = page.width * 4;
    for (let i = 0; i < indices.length; i += 3) {
      for (let n = 0; n < 3; n += 1) {
        const v = indices[i + n] * 2;
        corner[n * 4] = (m[0] * verts[v] + m[1] * verts[v + 1] + m[2]) * samples;
        corner[n * 4 + 1] = (m[3] * verts[v] + m[4] * verts[v + 1] + m[5]) * samples;
        corner[n * 4 + 2] = uvs[v] * page.width - 0.5;
        corner[n * 4 + 3] = uvs[v + 1] * page.height - 0.5;
      }
      const [x0, y0, u0, v0, x1, y1, u1, v1, x2, y2, u2, v2] = corner;
      const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
      if (area === 0) continue;
      const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
      const maxX = Math.min(w - 1, Math.ceil(Math.max(x0, x1, x2)));
      const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
      const maxY = Math.min(h - 1, Math.ceil(Math.max(y0, y1, y2)));
      for (let y = minY; y <= maxY; y += 1) {
        for (let x = minX; x <= maxX; x += 1) {
          const px = x + 0.5;
          const py = y + 0.5;
          const b0 = ((x1 - px) * (y2 - py) - (x2 - px) * (y1 - py)) / area;
          const b1 = ((x2 - px) * (y0 - py) - (x0 - px) * (y2 - py)) / area;
          const b2 = 1 - b0 - b1;
          if (b0 < 0 || b1 < 0 || b2 < 0) continue;
          const u = Math.min(page.width - 1, Math.max(0, b0 * u0 + b1 * u1 + b2 * u2));
          const v = Math.min(page.height - 1, Math.max(0, b0 * v0 + b1 * v1 + b2 * v2));
          const iu = Math.floor(u);
          const iv = Math.floor(v);
          const fu = u - iu;
          const fv = v - iv;
          const right = iu + 1 < page.width ? 4 : 0;
          const below = iv + 1 < page.height ? stride : 0;
          const at = iv * stride + iu * 4;
          let r = 0;
          let g = 0;
          let b = 0;
          let a = 0;
          for (let tap = 0; tap < 4; tap += 1) {
            const from = at + (tap & 1 ? right : 0) + (tap & 2 ? below : 0);
            const weight = ((tap & 1 ? fu : 1 - fu) * (tap & 2 ? fv : 1 - fv) * src[from + 3]) / 255;
            r += src[from] * weight;
            g += src[from + 1] * weight;
            b += src[from + 2] * weight;
            a += weight;
          }
          a *= tint[3];
          const to = (y * w + x) * 4;
          const under = 1 - a;
          acc[to] = r * tint[0] * tint[3] + acc[to] * under;
          acc[to + 1] = g * tint[1] * tint[3] + acc[to + 1] * under;
          acc[to + 2] = b * tint[2] * tint[3] + acc[to + 2] * under;
          acc[to + 3] = a + acc[to + 3] * under;
        }
      }
    }
  }
  const out = new ImageData(width, height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const from = ((y * samples + sy) * w + x * samples + sx) * 4;
          r += acc[from];
          g += acc[from + 1];
          b += acc[from + 2];
          a += acc[from + 3];
        }
      }
      if (a <= 0) continue;
      out.data.set([r / a, g / a, b / a, (a / (samples * samples)) * 255], (y * width + x) * 4);
    }
  }
  return out;
}

/** Spreads the colours of opaque pixels into all the others, nearest first; alpha is left alone. */
function bleed({ data, width, height }: ImageData): void {
  let filled = new Uint8Array(width * height);
  for (let i = 0; i < filled.length; i += 1) filled[i] = Number(data[i * 4 + 3] >= OPAQUE);
  for (let changed = true; changed; ) {
    changed = false;
    const next = filled.slice();
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (filled[y * width + x]) continue;
        let count = 0;
        let r = 0;
        let g = 0;
        let b = 0;
        for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny += 1) {
          for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx += 1) {
            if (!filled[ny * width + nx]) continue;
            count += 1;
            r += data[(ny * width + nx) * 4];
            g += data[(ny * width + nx) * 4 + 1];
            b += data[(ny * width + nx) * 4 + 2];
          }
        }
        if (!count) continue;
        data.set([r / count, g / count, b / count], (y * width + x) * 4);
        next[y * width + x] = 1;
        changed = true;
      }
    }
    filled = next;
  }
}

/** Copies a w x h block of pixels. */
function blit(from: ImageData, fx: number, fy: number, w: number, h: number, to: ImageData, tx: number, ty: number): void {
  for (let y = 0; y < h; y += 1) {
    const start = ((fy + y) * from.width + fx) * 4;
    to.data.set(from.data.subarray(start, start + w * 4), ((ty + y) * to.width + tx) * 4);
  }
}

/** Opaque span [left, right) of every row that has one. */
type Span = { y: number; left: number; right: number };

function spansOf({ data, width, height }: ImageData): Span[] {
  const rows: Span[] = [];
  for (let y = 0; y < height; y += 1) {
    let left = -1;
    let right = -1;
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] < OPAQUE) continue;
      if (left < 0) left = x;
      right = x + 1;
    }
    if (left >= 0) rows.push({ y, left, right });
  }
  return rows;
}

/** A part's cell: its slots drawn upright, origin at the joint. */
type Cell = {
  /** The drawn part inside a border the bleed fills: `pad` px left and right, 1 px above and below. */
  image: ImageData;
  pad: number;
  /** Where the sheet holds `image`. */
  x: number;
  y: number;
  /** Local position (Spine units, joint at 0, 0) of the drawn part's top left corner, and sheet px per unit. */
  minX: number;
  maxY: number;
  scale: number;
  rows: Span[];
};

/**
 * Draws shapes into a cell whose long side is `size` px. `origin` and the unit vector `up` (world) are the cell's frame.
 * Alpha stays what was drawn, so the sheet still shows each part's outline; the colours bleed under it to the cell's
 * edge, so no filter, mipmap or loft that cuts a corner ever samples nothing.
 */
function bakeCell(shapes: Shape[], origin: readonly number[], up: readonly number[], size: number, pad: number): Cell {
  const local = (x: number, y: number) => [(x - origin[0]) * up[1] - (y - origin[1]) * up[0], (x - origin[0]) * up[0] + (y - origin[1]) * up[1]];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const { verts } of shapes) {
    for (let i = 0; i < verts.length; i += 2) {
      const [x, y] = local(verts[i], verts[i + 1]);
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }
  const draw = (scale: number, samples: number) => {
    const m = [scale * up[1], -scale * up[0], -scale * (origin[0] * up[1] - origin[1] * up[0] + minX), -scale * up[0], -scale * up[1], scale * (origin[0] * up[0] + origin[1] * up[1] + maxY)];
    const drawn = rasterize(shapes, m, Math.ceil((maxX - minX) * scale), Math.ceil((maxY - minY) * scale), samples);
    const rows = spansOf(drawn);
    if (!rows.length) throw new Error("the part draws nothing");
    const left = Math.min(...rows.map((row) => row.left));
    const right = Math.max(...rows.map((row) => row.right));
    return { drawn, rows, left, top: rows[0].y, width: right - left, height: rows[rows.length - 1].y + 1 - rows[0].y };
  };
  // The attachments' hulls are looser than the paint: a cheap first pass measures it, so `size` is the long side of what shows.
  const loose = size / Math.max(maxX - minX, maxY - minY);
  const measured = draw(loose, 1);
  const scale = (loose * size) / Math.max(measured.width, measured.height);
  const { drawn, left, top, width, height } = draw(scale, SUPERSAMPLE);
  const image = new ImageData(width + pad * 2, height + 2);
  blit(drawn, left, top, width, height, image, pad, 1);
  const rows = spansOf(image).map((row) => ({ y: row.y - 1, left: row.left - pad, right: row.right - pad }));
  bleed(image);
  // A painted back wears the bled margin beside each row: show it as part of the sheet.
  for (const row of pad > 1 ? rows : []) {
    for (let x = row.left - BACK; x < row.right + BACK; x += 1) image.data[((row.y + 1) * image.width + pad + x) * 4 + 3] = 255;
  }
  return { image, pad, x: 0, y: 0, minX: minX + left / scale, maxY: maxY - top / scale, scale, rows };
}

/** Skyline packing, tallest first: each cell lands where the sheet is filled the least. The cells' own borders are the 2 px between two parts. */
function pack(cells: Cell[]): void {
  const skyline = new Int16Array(SHEET);
  for (const cell of [...cells].sort((a, b) => b.image.height - a.image.height)) {
    const { width, height } = cell.image;
    cell.y = Infinity;
    for (let x = 0; x + width <= SHEET; x += 1) {
      const top = Math.max(...skyline.subarray(x, x + width));
      if (top < cell.y) {
        cell.x = x;
        cell.y = top;
      }
    }
    if (cell.y + height > SHEET) throw new Error(`the cells do not fit the ${SHEET} px sheet: shrink "cell" sizes`);
    skyline.fill(cell.y + height, cell.x, cell.x + width);
  }
}

/** The rows a loft puts rings on: both ends, then whichever row the rings so far miss by the most. */
function pickRings(rows: Span[], count: number): Span[] {
  const picked = [...new Set([0, rows.length - 1])];
  while (picked.length < count) {
    let worst = 0.5;
    let at = -1;
    for (let n = 0; n + 1 < picked.length; n += 1) {
      const a = rows[picked[n]];
      const b = rows[picked[n + 1]];
      for (let i = picked[n] + 1; i < picked[n + 1]; i += 1) {
        const t = (rows[i].y - a.y) / (b.y - a.y);
        const miss = Math.max(Math.abs(rows[i].left - a.left - (b.left - a.left) * t), Math.abs(rows[i].right - a.right - (b.right - a.right) * t));
        if (miss > worst) {
          worst = miss;
          at = i;
        }
      }
    }
    if (at < 0) break;
    picked.push(at);
    picked.sort((a, b) => a - b);
  }
  return picked.map((i) => rows[i]);
}

/**
 * Lofts a cell: elliptical rings on its silhouette, as wide as the opaque span of their row and `thick` times as
 * deep. The uvs are the cell projected flat from the sprite's side, so the silhouette is the sprite's and both
 * halves wear the same texels; with `paintBack` the far half reaches into the bled margin instead.
 */
function loftCell(cell: Cell, thick: number, ringCount: number, paintBack: boolean): THREE.BufferGeometry {
  const rings = pickRings(cell.rows, ringCount);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const columns = SEGMENTS + 1;
  for (const { y, left, right } of rings) {
    const center = (left + right) / 2;
    const half = (right - left) / 2;
    const v = (cell.y + 1 + y + 0.5) / SHEET;
    const height = cell.maxY - (y + 0.5) / cell.scale;
    // The ring starts and ends at the middle of the far side, where the one uv seam hides.
    for (let k = 0; k < columns; k += 1) {
      const angle = (0.75 + k / SEGMENTS) * Math.PI * 2;
      const across = Math.cos(angle);
      const toward = Math.sin(angle);
      positions.push((-thick * half * toward) / cell.scale, height, cell.minX + (center + half * across) / cell.scale);
      const u = paintBack && toward < -1e-6 ? center + (k < SEGMENTS / 2 ? 1 : -1) * (half - BACK * toward) : center + (half - 0.5) * across;
      uvs.push((cell.x + cell.pad + u) / SHEET, v);
    }
  }
  for (let j = 0; j + 1 < rings.length; j += 1) {
    for (let k = 0; k < SEGMENTS; k += 1) {
      const a = j * columns + k;
      const d = a + columns;
      indices.push(a, a + 1, d + 1, a, d + 1, d);
    }
  }
  // Caps: a fan around the middle of the first and the last ring.
  for (const [ring, flip] of [[0, true], [rings.length - 1, false]] as const) {
    const { y, left, right } = rings[ring];
    const middle = positions.length / 3;
    positions.push(0, cell.maxY - (y + 0.5) / cell.scale, cell.minX + (left + right) / 2 / cell.scale);
    uvs.push((cell.x + cell.pad + (left + right) / 2) / SHEET, (cell.y + 1 + y + 0.5) / SHEET);
    for (let k = 0; k < SEGMENTS; k += 1) {
      const a = ring * columns + k;
      indices.push(middle, flip ? a + 1 : a, flip ? a : a + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  // Smooth across the seam: its two columns are one place.
  const normal = geometry.attributes.normal;
  for (let j = 0; j < rings.length; j += 1) {
    const a = j * columns;
    const b = a + SEGMENTS;
    const sum = new THREE.Vector3(normal.getX(a) + normal.getX(b), normal.getY(a) + normal.getY(b), normal.getZ(a) + normal.getZ(b)).normalize();
    normal.setXYZ(a, sum.x, sum.y, sum.z);
    normal.setXYZ(b, sum.x, sum.y, sum.z);
  }
  return geometry;
}

/** A cell as a flat cutout in the sprite's plane. */
function cardCell(cell: Cell): THREE.BufferGeometry {
  const width = cell.image.width - cell.pad * 2;
  const height = cell.image.height - 2;
  const z = [cell.minX, cell.minX + width / cell.scale];
  const y = [cell.maxY, cell.maxY - height / cell.scale];
  const u = [(cell.x + cell.pad) / SHEET, (cell.x + cell.pad + width) / SHEET];
  const v = [(cell.y + 1) / SHEET, (cell.y + 1 + height) / SHEET];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([0, y[0], z[0], 0, y[1], z[0], 0, y[1], z[1], 0, y[0], z[1]], 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute([u[0], v[0], u[0], v[1], u[1], v[1], u[1], v[0]], 2));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute([-1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  return geometry;
}

const visible = (actor: Actor, skip: string[]) => actor.skeleton.drawOrder.filter((slot) => !skip.includes(slot.data.name) && shapeOf(actor, slot));

/**
 * The first gate: every slot that shows at the reference pose and is not skipped, drawn as one lump by the same
 * rasterizer that bakes the cells. `rect` is the Spine-space rectangle [x, y, width, height] the canvas covers.
 */
export function drawBody(actor: Actor, def?: Pick<CharacterDef, "pose" | "skip">): { canvas: HTMLCanvasElement; rect: [number, number, number, number] } {
  poseActor(actor, def?.pose);
  const shapes = visible(actor, def?.skip ?? []).map((slot) => shapeOf(actor, slot)!);
  const xs = shapes.flatMap(({ verts }) => verts.filter((_, i) => i % 2 === 0));
  const ys = shapes.flatMap(({ verts }) => verts.filter((_, i) => i % 2 === 1));
  const rect: [number, number, number, number] = [Math.min(...xs) - 8, Math.min(...ys) - 8, Math.max(...xs) - Math.min(...xs) + 16, Math.max(...ys) - Math.min(...ys) + 16];
  const canvas = makeCanvas(Math.round(rect[2] * BODY_SCALE), Math.round(rect[3] * BODY_SCALE));
  const m = [BODY_SCALE, 0, -rect[0] * BODY_SCALE, 0, -BODY_SCALE, (rect[1] + rect[3]) * BODY_SCALE];
  canvas.getContext("2d")!.putImageData(rasterize(shapes, m, canvas.width, canvas.height), 0, 0);
  return { canvas, rect };
}

export function buildRig(actor: Actor, def: CharacterDef): Rig {
  poseActor(actor, def.pose);
  const { skeleton } = actor;
  const boneOf = (name: string) => {
    const bone = skeleton.findBone(name);
    if (!bone) throw new Error(`no bone "${name}"`);
    return bone;
  };
  const listed = new Set(Object.values(def.parts).flatMap((part) => part.slots));
  for (const name of listed) if (!skeleton.findSlot(name)) throw new Error(`no slot "${name}"`);
  const loose = visible(actor, def.skip).filter((slot) => !listed.has(slot.data.name));
  if (loose.length) console.warn(`character kit: slots in no part and not skipped: ${loose.map((slot) => slot.data.name).join(", ")}`);

  const front = def.view === "front";
  const { handSet } = def;
  const names = Object.keys(def.parts);
  // Each part's frame at the reference pose: the joint and the unit vector that is up in its cell (world).
  const frames = names.map((name) => {
    const part = def.parts[name];
    const joint = boneOf(part.joint ?? part.bone);
    let angle = part.up ?? boneOf(part.bone).getWorldRotationX();
    if (part.up === undefined && Math.sin((angle * Math.PI) / 180) < 0) angle += 180;
    const radians = (angle * Math.PI) / 180;
    return { origin: [joint.worldX, joint.worldY], up: [Math.cos(radians), Math.sin(radians)], radians };
  });
  const cells = names.map((name, n) => {
    const part = def.parts[name];
    const shapes = skeleton.drawOrder.filter((slot) => part.slots.includes(slot.data.name)).flatMap((slot) => shapeOf(actor, slot) ?? []);
    try {
      return bakeCell(shapes, frames[n].origin, frames[n].up, part.cell, part.paintBack ? 1 + BACK : 1);
    } catch (reason) {
      throw new Error(`part "${name}": ${reason instanceof Error ? reason.message : String(reason)}`);
    }
  });
  pack(cells);
  const sheet = new ImageData(SHEET, SHEET);
  for (const cell of cells) blit(cell.image, 0, 0, cell.image.width, cell.image.height, sheet, cell.x, cell.y);

  // A data texture keeps the colours bled under transparent texels, which a canvas would premultiply away. Its
  // defaults are nearest and no mipmaps, so it takes the linear + mipmap filters the world's canvas textures get.
  // Lofts are opaque and ignore the alpha; cards cut out along it.
  const map = new THREE.DataTexture(sheet.data, SHEET, SHEET);
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  const loft = new THREE.MeshLambertMaterial({ map });
  const card = new THREE.MeshLambertMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide });

  const unit = WORLD_SCALE * def.scale;
  const root = new THREE.Group();
  root.scale.setScalar(unit);
  if (front) root.rotation.y = Math.PI / 2;
  const parts: Record<string, THREE.Group> = {};
  const joints = names.map((name, n) => {
    const part = def.parts[name];
    const node = new THREE.Group();
    // A turn spins in the sprite's plane first (x), then yaws about up (y), then rolls about the sprite's right (z).
    node.rotation.order = "ZYX";
    parts[name] = node;
    node.add(new THREE.Mesh(part.card ? cardCell(cells[n]) : loftCell(cells[n], handSet.thick[name] ?? 1, part.rings ?? 8, !!part.paintBack), part.card ? card : loft));
    const parent = part.parent === undefined ? -1 : names.indexOf(part.parent);
    if (part.parent !== undefined && (parent < 0 || parent >= n)) throw new Error(`part "${name}": parent "${part.parent}" is not listed before it`);
    (parent < 0 ? root : parts[names[parent]]).add(node);
    // The joint in the parent's frame, as [across, up]. The root's is its place in the skeleton.
    const { origin, radians } = frames[n];
    const base = parent < 0 ? { origin: [0, 0], up: [0, 1], radians: Math.PI / 2 } : frames[parent];
    const offset = [origin[0] - base.origin[0], origin[1] - base.origin[1]];
    const at = [offset[0] * base.up[1] - offset[1] * base.up[0], offset[0] * base.up[0] + offset[1] * base.up[1]];
    return { name, node, parent, at, ref: new THREE.Vector3(0, at[1], at[0]), refTurn: base.radians - radians, rest: new THREE.Vector3(0, at[1], at[0]), turn: [0, 0, 0] as Vec3, swing: [] as [number, number, number][] };
  });
  for (const [near, far, gap] of handSet.pairs ?? []) {
    const a = joints.find((joint) => joint.name === near);
    const b = joints.find((joint) => joint.name === far);
    if (!a || !b) throw new Error(`pair "${near}" / "${far}": no such part`);
    const mean = [(a.at[0] + b.at[0]) / 2, (a.at[1] + b.at[1]) / 2];
    a.rest.set(-gap, mean[1], mean[0]);
    b.rest.set(gap, mean[1], mean[0]);
    a.ref.x = -gap;
    b.ref.x = gap;
  }
  for (const joint of joints) {
    const place = handSet.place?.[joint.name];
    if (joint.parent < 0) joint.rest.set(0, 0, 0);
    if (place?.at) joint.rest.set(...place.at);
    joint.rest.x += place?.depth ?? 0;
    joint.ref.x += place?.depth ?? 0;
    if (place?.turn) joint.turn = place.turn;
  }
  for (const [channel, shares] of Object.entries(def.drive) as [JointChannel, Record<string, number | readonly [number, number]>][]) {
    for (const [name, share] of Object.entries(shares)) {
      const joint = joints.find((candidate) => candidate.name === name);
      if (!joint) throw new Error(`drive ${channel}: no part "${name}"`);
      joint.swing.push([CHANNEL_INDEX[channel], ...(typeof share === "number" ? [share, share] : share)] as [number, number, number]);
    }
  }

  const shovel = new THREE.Group();
  shovel.scale.setScalar(1 / unit);
  const hand = names.indexOf(def.shovel.part);
  if (hand < 0) throw new Error(`shovel: no part "${def.shovel.part}"`);
  const grip = boneOf(def.shovel.bone);
  const reach = [grip.worldX - frames[hand].origin[0], grip.worldY - frames[hand].origin[1]];
  shovel.position.set(0, reach[0] * frames[hand].up[0] + reach[1] * frames[hand].up[1], reach[0] * frames[hand].up[1] - reach[1] * frames[hand].up[0]);
  parts[def.shovel.part].add(shovel);

  const rig: Rig = { root, parts, shovel, sheet, loft, card, three: THREE, unit, triangles: 0, apply: () => {}, dispose: () => {} };
  const hook = def.custom?.(rig);
  const meshes = joints.map((joint) => joint.node.children[0]);
  const bounds = new THREE.Box3();
  const held = new THREE.Quaternion();
  const aim = new THREE.Quaternion();
  const pitch = new THREE.Quaternion();
  const point = new THREE.Vector3();
  rig.apply = (pose, mode = "", t = 0) => {
    for (const joint of joints) {
      if (!pose) {
        joint.node.position.copy(joint.ref);
        joint.node.rotation.set(joint.refTurn, 0, 0);
        continue;
      }
      // A swing turns about the model's left-right axis: build x for a side view, build z for a front view.
      const swing = joint.swing.reduce((sum, [channel, back, fore]) => sum + pose[channel] * (pose[channel] < 0 ? back : fore), 0);
      joint.node.position.copy(joint.rest);
      joint.node.rotation.set(joint.turn[0] + (front ? 0 : swing), joint.turn[1], joint.turn[2] + (front ? swing : 0));
    }
    root.position.y = 0;
    shovel.quaternion.identity();
    if (!pose) return;
    hook?.({ pose, mode, t });
    // Stand it on the ground: whatever the legs do, the lowest point of the parts rests there (plus lift and bob).
    root.updateWorldMatrix(true, true);
    bounds.makeEmpty();
    for (const mesh of meshes) bounds.expandByObject(mesh, true);
    const ground = root.parent ? point.setFromMatrixPosition(root.parent.matrixWorld).y : 0;
    root.position.y = (handSet.lift ?? 0) * unit + pose[6] - (bounds.min.y - ground);
    // The shaft keeps its pitch against the body's facing whatever the arm does: lean plus the shovel's own channel.
    shovel.parent!.getWorldQuaternion(held);
    if (root.parent) root.parent.getWorldQuaternion(aim);
    else aim.identity();
    shovel.quaternion.copy(held.invert()).multiply(aim).multiply(pitch.setFromAxisAngle(point.set(1, 0, 0), pose[5] + pose[4]));
  };

  // Say so when a part does not reach its parent at rest: the usual way a built model fails.
  rig.apply([0, 0, 0, 0, 0, 0, 0]);
  root.updateMatrixWorld(true);
  for (const joint of joints) {
    if (joint.parent < 0) continue;
    const own = new THREE.Box3().setFromObject(meshes[joints.indexOf(joint)]);
    const base = new THREE.Box3().setFromObject(meshes[joint.parent]);
    // The gap between the two bounding boxes, in Spine units as the rig is turned in the world.
    const gap = (["x", "y", "z"] as const).map((axis) => Math.round(Math.max(0, own.min[axis] - base.max[axis], base.min[axis] - own.max[axis]) / unit));
    if (gap.some(Boolean)) console.warn(`character kit: part "${joint.name}" does not touch its parent "${names[joint.parent]}": ${gap.join(", ")} apart in x, y, z`);
  }
  root.traverse((object) => {
    const geometry = (object as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    if (geometry) rig.triangles += (geometry.index?.count ?? geometry.attributes.position.count) / 3;
  });
  rig.dispose = () => {
    // Whatever a custom hook hung on the rig goes with it.
    root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      mesh.geometry?.dispose();
      for (const material of [mesh.material ?? []].flat()) material.dispose();
    });
    map.dispose();
  };
  return rig;
}
