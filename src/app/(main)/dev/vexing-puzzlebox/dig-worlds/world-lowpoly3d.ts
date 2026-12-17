/**
 * Dig world "lowpoly3d": full 3D in the look of early-2000s BioWare RPGs: few polygons, hand-painted
 * textures, smooth shading. The art rule is .codex/skills/painted-lowpoly/SKILL.md.
 *
 * Look: the canvas renders at its shown size x min(devicePixelRatio, 2), antialiased. Textures keep three's
 * defaults (Linear magnification, LinearMipmapLinear minification, generated mipmaps) in SRGBColorSpace.
 * Materials are MeshLambertMaterial under one sun plus ambient; cutouts use alphaTest. No flat shading,
 * blending, post-processing or shadow maps.
 *
 * World: 1 cell = 1 unit, cell (x, y) spans X x..x+1 and Z y..y+1, Y is up, 64 texels per unit.
 * The field is a plateau 0.6 above a grass plane; dug cells step down to -0.25 and -0.5.
 *
 * Terrain atlas (512x256, built at mount from the overgrowth crops): 4x2 cells of 128 px, each a 64 px tile
 * that fades into plain moss at its rim, inside a 32 px gutter of that moss. Any two tiles meet without a seam,
 * and filtering and mipmaps never mix two of them.
 *   row 0: flagstone variants 0..3 (cell.variant)
 *   row 1: light soil 0..1 (partly dug tops, hole walls, plateau skirt), dark soil 0..1 (fully dug floors)
 * Stone (pillars, far ruin columns) and grass are separate 128x128 repeating textures (2 units).
 *
 * Character: a rig character-kit.ts builds from the slot's own file in ./characters (the game's Spine art baked
 * into one sheet, each part lofted and hung on the skeleton's joints). It faces +Z with its feet at y = 0, and
 * the shovel hangs in the rig's grip socket. The page hands the file over as source, so a slot whose file is
 * missing or broken keeps only the shadow and every other slot is untouched.
 * The pose table has 8 rows a second (idle half as fast): idle 4, walk 4, dig 6 (the hit lands on the fourth),
 * found 2 looped for 1 s. The shown pose eases toward the table between its rows and across mode changes.
 * Position, turning and the camera move at the 60 Hz tick.
 *
 * Props: props.ts makes the shovel and the tent from their relic icons, each a sheet baked at mount and one mesh.
 * The tent stands on the cells the state keeps for it: they block like pillars but keep their ground. A staged
 * capture looks at the character without it.
 *
 * Where this leaves the research numbers, and why:
 *   - The character is a model, not a right-facing billboard sheet, so it has every facing and a walk cycle;
 *     that also frees the camera to orbit (Q/E) instead of holding a fixed yaw.
 *   - Space digs the cell DIG_REACH ahead (outlined), not the one under the feet, where the body would hide it.
 *   - The field is the contract's 16x16, not 32x32.
 *   - No backdrop cylinder: at pitch 35 / FOV 50 the view never reaches the horizon and anything that far
 *     is past the fog, so fogged stone columns around the field stand in for the ruins.
 *   - The relic icon is one 256 px texture redrawn per find, not an atlas of all of them, and it follows the
 *     page rule (1 s above the head, then gone) instead of bobbing over the hole.
 */
import * as THREE from "three";
import { cellAt, dig, inTent, isOpen } from "./core";
import { buildRig, drawBody, loadActor, type Actor, type CharacterDef, type Pose, type Rig } from "./character-kit";
import { shovelModel, tentModel } from "./props";
import { createInput, cropTexture, makeCanvas, OVERGROWTH_CROPS, SHOVEL_SRC, startLoop, TENT_SRC, type WorldContext } from "./shared";

/** Texels per unit, and the side of a terrain tile. */
const TILE = 64;
/** An atlas cell is a tile inside a gutter of the moss its rim fades into, so no linear or mipmap sample reaches the next tile. */
const GUTTER = TILE / 2;
const CELL = TILE + GUTTER * 2;
/** Relic icons are 256 px. */
const ICON = 256;
/** The source floor is painted foreshortened about 3:1, so a tile is a 3:1 strip squeezed square. */
const FLOOR_SQUEEZE = 3;
/**
 * The source art is very dark. Grades as [saturation, r, g, b] lift it to mid tones, a step below the game's
 * character art: one for the floor tiles and the fog, a darker one for the grass so the plateau's edge reads.
 */
const MOSS_GRADE = [0.9, 2.6, 2.6, 2.6] as const;
const GRASS_GRADE = [0.9, 2.1, 2.1, 2.1] as const;
/** The flattest 64 px of the mid-ground grass, measured on the image: the grass plane, and the plain moss every floor tile fades into. */
const GRASS_CROP = [1304, 572, 64] as const;
/**
 * Dug soil as [saturation, r, g, b]: the flagstone tile darkened (about x0.7 and x0.3) and warmed so holes read
 * against the green. The dark one sits below x0.45 because a lit floor must still be darker than a shaded wall.
 */
const SOIL_GRADES = [
  [0.8, 0.9, 0.62, 0.5],
  [0.8, 0.38, 0.26, 0.2],
] as const;
/** Stone is pulled toward a cool grey so ruins separate from the floor. */
const STONE_GRADE = [0.35, 0.62, 0.72, 0.74] as const;
const DIG_STEP = 0.25;
/** Grass level around the plateau: just below the deepest hole floor (-0.5) so the two never z-fight. */
const GROUND_Y = -0.6;
/** Misty gap between the back pillars of overgrowth-a.webp: the fog and sky colour. */
const FOG_CROP = [640, 70, 60] as const;
const FOG_NEAR = 14;
const FOG_FAR = 32;
const CAMERA_FOV = 50;
const CAMERA_PITCH = (35 * Math.PI) / 180;
const CAMERA_DISTANCE = 9;
const ORBIT_PER_TICK = 1.8 / 60;
const MOVE_PER_TICK = 4 / 60;
const BODY_RADIUS = 0.28;
const DIG_REACH = 0.9;
const POSE_TICKS = 60 / 8;
const DIG_TICKS = 6 * POSE_TICKS;
const DIG_HIT_TICK = Math.ceil(3 * POSE_TICKS);
const FOUND_TICKS = 60;

type Mode = "idle" | "walk" | "dig" | "found";
/** Share of the way to the table's pose the shown pose covers each tick. */
const POSE_EASE = 0.35;
/** Rows are [legA, legB, armShovel, armFree, shovelPitch, lean, bob]: radians about X, bob in units. A character file says which joints the channels turn. */
const CARRY = -2.07;
const POSES: Record<Mode, readonly Pose[]> = {
  idle: [
    [0, 0, -0.3, 0.05, CARRY, 0, 0],
    [0, 0, -0.3, 0.05, CARRY, 0.02, -0.03],
    [0, 0, -0.32, 0.08, CARRY, 0.03, -0.06],
    [0, 0, -0.3, 0.05, CARRY, 0.02, -0.03],
  ],
  walk: [
    [-0.75, 0.75, -0.15, -0.6, CARRY, 0.08, 0],
    [0, 0, -0.3, 0, CARRY, 0.08, 0.06],
    [0.75, -0.75, -0.45, 0.6, CARRY, 0.08, 0],
    [0, 0, -0.3, 0, CARRY, 0.08, 0.06],
  ],
  dig: [
    [-0.25, 0.25, -0.8, -0.6, -1.3, -0.05, 0],
    [-0.25, 0.25, -1.9, -1.5, -1.9, -0.12, 0.03],
    [-0.25, 0.25, -2.5, -2.1, -2.3, -0.18, 0.05],
    [-0.4, 0.3, -0.9, -0.9, 0.9, 0.4, -0.06],
    [-0.4, 0.3, -0.8, -0.8, 0.5, 0.3, -0.04],
    [-0.25, 0.25, -0.6, -0.4, -0.6, 0.1, 0],
  ],
  found: [
    [0, 0, -2.8, -2.8, -Math.PI / 2, -0.1, 0],
    [0.2, -0.2, -2.9, -2.9, -Math.PI / 2, -0.14, 0.1],
  ],
};

/** The pose table between its rows: looping modes wrap, a dig holds its last row. */
function poseAt(mode: Mode, ticks: number): Pose {
  const rows = POSES[mode];
  const at = ticks / (mode === "idle" ? POSE_TICKS * 2 : POSE_TICKS);
  const row = (n: number) => rows[mode === "dig" ? Math.min(n, rows.length - 1) : n % rows.length];
  const from = row(Math.floor(at));
  const to = row(Math.floor(at) + 1);
  return from.map((value, channel) => value + (to[channel] - value) * (at % 1)) as unknown as Pose;
}

/** Dev handle of capture scripts: the game frozen on a pose ("ref" is the sprite's own) and a view. */
type Staged = { mode?: Mode | "ref"; tick?: number; heading?: number; side?: boolean };

/** Colour grade in place: pull saturation toward grey, then multiply the channels. */
function grade(canvas: HTMLCanvasElement, [saturation, ...tint]: readonly number[]): void {
  const context = canvas.getContext("2d")!;
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const { data } = image;
  for (let i = 0; i < data.length; i += 4) {
    const grey = data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
    for (let c = 0; c < 3; c += 1) data[i + c] = (grey + (data[i + c] - grey) * saturation) * tint[c];
  }
  context.putImageData(image, 0, 0);
}

type Vec = readonly [number, number, number];
type Buffers = { pos: number[] | Float32Array; uv: number[] | Float32Array; nor: number[] | Float32Array };

/** Writes quad number `index` (two triangles). a..d run counter-clockwise from the bottom left as seen from the front. */
function writeQuad(buf: Buffers, index: number, a: Vec, b: Vec, c: Vec, d: Vec, u0: number, v0: number, u1: number, v1: number): void {
  const nx = (b[1] - a[1]) * (d[2] - a[2]) - (b[2] - a[2]) * (d[1] - a[1]);
  const ny = (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]);
  const nz = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
  // A collapsed quad (an unused slot) still needs a finite normal.
  const length = Math.hypot(nx, ny, nz) || 1;
  const corners = [a, b, c, a, c, d];
  const uvs = [u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1];
  for (let n = 0; n < 6; n += 1) {
    for (let k = 0; k < 3; k += 1) buf.pos[index * 18 + n * 3 + k] = corners[n][k];
    buf.nor[index * 18 + n * 3] = nx / length;
    buf.nor[index * 18 + n * 3 + 1] = nx || ny || nz ? ny / length : 1;
    buf.nor[index * 18 + n * 3 + 2] = nz / length;
    buf.uv[index * 12 + n * 2] = uvs[n * 2];
    buf.uv[index * 12 + n * 2 + 1] = uvs[n * 2 + 1];
  }
}

/** A vertical quad over the ground segment (xa, za) -> (xb, zb); it faces the left of that direction. */
function writeWall(buf: Buffers, index: number, seg: readonly number[], lo: number, hi: number, u0: number, v0: number, u1: number, v1: number): void {
  const [xa, za, xb, zb] = seg;
  writeQuad(buf, index, [xa, lo, za], [xb, lo, zb], [xb, hi, zb], [xa, hi, za], u0, v0, u1, v1);
}

/** Cell sides as [neighbour dx, neighbour dy, inward-facing wall segment]. */
const SIDES = [
  [0, -1, [0, 0, 1, 0]],
  [0, 1, [1, 1, 0, 1]],
  [-1, 0, [0, 1, 0, 0]],
  [1, 0, [1, 0, 1, 1]],
] as const;

export function mount(ctx: WorldContext): () => void {
  const { state } = ctx;
  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const renderer = new THREE.WebGLRenderer({ canvas: ctx.canvas, antialias: true, alpha: false });

  /** Average colour of a crop of the source art under the moss grade, as "r, g, b". */
  const artColor = (crop: readonly [number, number, number]) => {
    const pixel = cropTexture(ctx.overgrowth, crop, 1);
    grade(pixel, MOSS_GRADE);
    return pixel.getContext("2d")!.getImageData(0, 0, 1, 1).data.slice(0, 3).join(", ");
  };
  const fogColor = new THREE.Color(`rgb(${artColor(FOG_CROP)})`);
  const scene = new THREE.Scene();
  scene.background = fogColor;
  scene.fog = new THREE.Fog(fogColor, FOG_NEAR, FOG_FAR);
  scene.add(new THREE.AmbientLight(0xffffff, 1.3));
  const sun = new THREE.DirectionalLight(0xfff2d0, 2.4);
  sun.position.set(-0.5, 1, 0.35);
  scene.add(sun);
  // draw() fits the drawing buffer and this aspect to the canvas whenever its shown size changes.
  const camera = new THREE.PerspectiveCamera(CAMERA_FOV, 1, 0.5, 80);
  let fitted = "";
  // Everything but the character, so a staged side view can show the character alone.
  const land = new THREE.Group();
  scene.add(land);

  /** Filters stay three's defaults: Linear magnification, LinearMipmapLinear minification, generated mipmaps. */
  const texture = (canvas: HTMLCanvasElement, repeat = false) => {
    const map = track(new THREE.CanvasTexture(canvas));
    map.colorSpace = THREE.SRGBColorSpace;
    if (repeat) map.wrapS = map.wrapT = THREE.RepeatWrapping;
    return map;
  };
  const lambert = (params: THREE.MeshLambertMaterialParameters) => track(new THREE.MeshLambertMaterial(params));
  /** A baked sheet as a data texture, filtered as texture() does: it keeps the colours bled under its transparent texels, which a canvas would premultiply away. */
  const sheetTexture = (sheet: ImageData) => {
    const map = track(new THREE.DataTexture(sheet.data, sheet.width, sheet.height));
    map.colorSpace = THREE.SRGBColorSpace;
    map.magFilter = THREE.LinearFilter;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.generateMipmaps = true;
    map.needsUpdate = true;
    return map;
  };
  /** A baked sheet as a PNG data URL, for the page's list. */
  const sheetUrl = (sheet: ImageData) => {
    const canvas = makeCanvas(sheet.width, sheet.height);
    canvas.getContext("2d")!.putImageData(sheet, 0, 0);
    return canvas.toDataURL();
  };
  const geometryOf = (buf: Buffers) => {
    const geometry = track(new THREE.BufferGeometry());
    geometry.setAttribute("position", new THREE.BufferAttribute(Float32Array.from(buf.pos), 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(Float32Array.from(buf.nor), 3));
    geometry.setAttribute("uv", new THREE.BufferAttribute(Float32Array.from(buf.uv), 2));
    return geometry;
  };

  // --- Terrain: one flat column per cell, 5 quads each (top + 4 sides), rewritten after every dig.
  const atlas = makeCanvas(CELL * 4, CELL * 2);
  const atlasCtx = atlas.getContext("2d")!;
  const moss = artColor(GRASS_CROP);
  const floorCell = (crop: readonly [number, number, number]) => {
    const side = crop[2];
    const wide = cropTexture(ctx.overgrowth, crop, side);
    grade(wide, MOSS_GRADE);
    const cell = makeCanvas(CELL, CELL);
    const cellCtx = cell.getContext("2d")!;
    cellCtx.imageSmoothingQuality = "high";
    cellCtx.drawImage(wide, 0, side / FLOOR_SQUEEZE, side, side / FLOOR_SQUEEZE, GUTTER, GUTTER, TILE, TILE);
    // The variants do not match at their edges: each fades into the same plain moss, so any two cells meet
    // without a seam. Past the tile the gradient stays solid moss, which fills the gutter.
    const rim = cellCtx.createRadialGradient(CELL / 2, CELL / 2, TILE / 4, CELL / 2, CELL / 2, TILE / 2);
    rim.addColorStop(0, `rgba(${moss}, 0)`);
    rim.addColorStop(1, `rgb(${moss})`);
    cellCtx.fillStyle = rim;
    cellCtx.fillRect(0, 0, CELL, CELL);
    return cell;
  };
  OVERGROWTH_CROPS.flagstone.forEach((crop, n) => {
    atlasCtx.drawImage(floorCell(crop), n * CELL, 0);
    if (n < 2) {
      SOIL_GRADES.forEach((soilGrade, depth) => {
        const soil = floorCell(crop);
        grade(soil, soilGrade);
        atlasCtx.drawImage(soil, (n + depth * 2) * CELL, CELL);
      });
    }
  });
  const tileUv = (tile: number) => {
    const u = ((tile % 4) * CELL + GUTTER) / atlas.width;
    const v = 1 - ((tile >> 2) * CELL + GUTTER) / atlas.height;
    return { u0: u, u1: u + TILE / atlas.width, top: v, bottom: v - TILE / atlas.height };
  };
  const cellHeight = (x: number, y: number) => -DIG_STEP * (cellAt(state, x, y)?.hits ?? 0);
  /** A pillar stands on the cell: it is blocked, and not the ground under the tent. */
  const pillar = (x: number, y: number) => cellAt(state, x, y)?.blocked === true && !inTent(state, x, y);
  const terrain: Buffers = {
    pos: new Float32Array(state.cells.length * 5 * 18),
    uv: new Float32Array(state.cells.length * 5 * 12),
    nor: new Float32Array(state.cells.length * 5 * 18),
  };
  const terrainGeometry = geometryOf(terrain);
  const rebuildTerrain = () => {
    const none: Vec = [0, 0, 0];
    for (let y = 0; y < state.height; y += 1) {
      for (let x = 0; x < state.width; x += 1) {
        const cell = cellAt(state, x, y)!;
        const quad = (y * state.width + x) * 5;
        const h = cellHeight(x, y);
        const wall = tileUv(4 + (cell.variant & 1));
        const top = tileUv(cell.hits === 0 ? cell.variant : cell.hits === 1 ? 4 + (cell.variant & 1) : 6 + (cell.variant & 1));
        // Pillars are stone boxes in the static mesh, so their terrain quads stay collapsed.
        if (pillar(x, y)) for (let n = 0; n < 5; n += 1) writeQuad(terrain, quad + n, none, none, none, none, 0, 0, 0, 0);
        else writeQuad(terrain, quad, [x, h, y + 1], [x + 1, h, y + 1], [x + 1, h, y], [x, h, y], top.u0, top.bottom, top.u1, top.top);
        if (pillar(x, y)) continue;
        SIDES.forEach(([dx, dy, [xa, za, xb, zb]], n) => {
          const neighbour = cellAt(state, x + dx, y + dy);
          // Outside the field: a skirt facing out, down to the grass. Inside: a hole wall up to a higher neighbour.
          const [lo, hi] = neighbour ? [h, pillar(x + dx, y + dy) ? h : cellHeight(x + dx, y + dy)] : [GROUND_Y, h];
          const seg = neighbour ? [x + xa, y + za, x + xb, y + zb] : [x + xb, y + zb, x + xa, y + za];
          const span = Math.max(0, hi - lo);
          if (span === 0) writeQuad(terrain, quad + 1 + n, none, none, none, none, 0, 0, 0, 0);
          else writeWall(terrain, quad + 1 + n, seg, lo, hi, wall.u0, wall.top - span * (wall.top - wall.bottom), wall.u1, wall.top);
        });
      }
    }
    terrainGeometry.attributes.position.array.set(terrain.pos);
    terrainGeometry.attributes.normal.array.set(terrain.nor);
    terrainGeometry.attributes.uv.array.set(terrain.uv);
    for (const name of ["position", "normal", "uv"]) terrainGeometry.attributes[name].needsUpdate = true;
  };
  rebuildTerrain();
  land.add(new THREE.Mesh(terrainGeometry, lambert({ map: texture(atlas) })));

  // --- Static stone: pillars inside the field, ruin stubs and columns around it. The texture spans 2 units.
  const stoneCanvas = cropTexture(ctx.overgrowth, OVERGROWTH_CROPS.stone[0], TILE * 2, { mirror: true, level: true });
  grade(stoneCanvas, STONE_GRADE);
  const stone: Buffers = { pos: [], uv: [], nor: [] };
  let stoneQuads = 0;
  const stoneBox = (x0: number, z0: number, x1: number, z1: number, top: number) => {
    const sides = [
      [x1, z0, x0, z0],
      [x0, z1, x1, z1],
      [x0, z0, x0, z1],
      [x1, z1, x1, z0],
    ];
    for (const seg of sides) {
      const run = Math.abs(seg[2] - seg[0]) + Math.abs(seg[3] - seg[1]);
      writeWall(stone, stoneQuads, seg, GROUND_Y, top, 0, GROUND_Y / 2, run / 2, top / 2);
      stoneQuads += 1;
    }
    writeQuad(stone, stoneQuads, [x0, top, z1], [x1, top, z1], [x1, top, z0], [x0, top, z0], x0 / 2, z0 / 2, x1 / 2, z1 / 2);
    stoneQuads += 1;
  };
  state.cells.forEach((cell, index) => {
    const x = index % state.width;
    const y = Math.floor(index / state.width);
    if (pillar(x, y)) stoneBox(x, y, x + 1, y + 1, 0.6 + cell.variant * 0.3);
  });
  const centerX = state.width / 2;
  const centerZ = state.height / 2;
  for (let n = 0; n < 14; n += 1) {
    // Tall columns out in the fog, on square rings around the field. The orbiting camera stays within
    // CAMERA_DISTANCE of the field on each axis, so the innermost ring (its inner faces 1.5 closer) clears it.
    const angle = (n / 14) * Math.PI * 2 + (n % 3) * 0.1;
    const ring = (Math.max(centerX, centerZ) + CAMERA_DISTANCE + 0.5 + (n % 4) * 1.5) / Math.max(Math.abs(Math.sin(angle)), Math.abs(Math.cos(angle)));
    const x = Math.round(centerX + Math.sin(angle) * ring);
    const z = Math.round(centerZ + Math.cos(angle) * ring);
    stoneBox(x - 1, z - 1, x + 1, z + 1, 5 + (n % 4));
  }
  land.add(new THREE.Mesh(geometryOf(stone), lambert({ map: texture(stoneCanvas, true) })));

  // --- Grass plane around the plateau.
  const grassCanvas = cropTexture(ctx.overgrowth, GRASS_CROP, TILE * 2, { mirror: true });
  grade(grassCanvas, GRASS_GRADE);
  const grassMap = texture(grassCanvas, true);
  const GRASS_SIZE = 120;
  grassMap.repeat.set(GRASS_SIZE / 2, GRASS_SIZE / 2);
  const grass = new THREE.Mesh(track(new THREE.PlaneGeometry(GRASS_SIZE, GRASS_SIZE)), lambert({ map: grassMap }));
  grass.rotation.x = -Math.PI / 2;
  grass.position.set(centerX, GROUND_Y, centerZ);
  land.add(grass);

  // --- Character.
  const part = (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(track(geometry), material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  const holder = new THREE.Group();
  scene.add(holder);
  // The shovel hangs in the rig's grip socket: the origin is the grip, +z runs down the shaft to the blade.
  const shovel = new THREE.Group();
  const shovelBuilt = shovelModel(ctx.shovel);
  part(shovel, shovelBuilt.geometry, lambert({ map: sheetTexture(shovelBuilt.sheet), alphaTest: 0.5, side: THREE.DoubleSide }), 0, 0, 0);
  let actor: Actor | null = null;
  let def: CharacterDef | undefined;
  let rig: Rig | null = null;
  let body: ReturnType<typeof drawBody> | null = null;
  let gone = false;
  ctx.onSheet({ key: "character", source: ctx.spine.textureUrls, baked: null });
  ctx.onSheet({ key: "shovel", source: [SHOVEL_SRC], baked: sheetUrl(shovelBuilt.sheet) });
  // The slot's file arrives as source and runs outside the bundle: one that is missing or broken costs only this character its body.
  const settled = (async () => {
    actor = await loadActor(ctx.spine);
    const url = URL.createObjectURL(new Blob([ctx.character], { type: "text/javascript" }));
    try {
      def = ((await import(/* turbopackIgnore: true */ url)) as { default: CharacterDef }).default;
    } finally {
      URL.revokeObjectURL(url);
    }
    const built = buildRig(actor, def);
    if (gone) return built.dispose();
    rig = track(built);
    holder.add(rig.root);
    rig.shovel.add(shovel);
    ctx.onSheet({ key: "character", source: ctx.spine.textureUrls, baked: sheetUrl(rig.sheet) });
  })().catch((reason: unknown) => console.warn(`dig world: ${ctx.slot} has no body`, reason));
  // shortcut: opaque blob shadows (no blending allowed here); upgrade to a shadow map if the world gets real lighting.
  const shade = track(new THREE.MeshBasicMaterial({ color: "#16220f" }));
  const shadow = part(land, new THREE.CircleGeometry(0.36, 32), shade, 0, 0, 0);
  shadow.rotation.x = -Math.PI / 2;

  // --- Tent: a landmark in the middle of the cells the state keeps for it, its door toward the start.
  // shortcut: it blocks its whole square of cells (the pillars' collision), so the character stops 0.4 short of the door; give it its own outline once something happens at the door.
  const tent = new THREE.Group();
  tent.position.set(state.tent.x + state.tent.size / 2, 0, state.tent.y + state.tent.size / 2);
  land.add(tent);
  const tentBuilt = tentModel(ctx.tent);
  part(tent, tentBuilt.geometry, lambert({ map: sheetTexture(tentBuilt.sheet) }), 0, 0, 0);
  // Its shadow lies just under the character's: an octagon with a flat side along the door.
  part(tent, new THREE.CircleGeometry(1.3, 8, Math.PI / 8), shade, 0, 0.02, 0).rotation.x = -Math.PI / 2;
  ctx.onSheet({ key: "tent", source: [TENT_SRC], baked: sheetUrl(tentBuilt.sheet) });

  // --- Dig cursor (the cell Space will hit) and the found relic quad.
  // A four-sided ring is a square frame (0.82 to 0.9 of the cell): a line would stay one pixel wide at any resolution.
  const cursor = part(land, new THREE.RingGeometry(0.41 * Math.SQRT2, 0.45 * Math.SQRT2, 4, 1, Math.PI / 4), track(new THREE.MeshBasicMaterial({ color: "#ffe9a0", fog: false })), 0, 0, 0);
  cursor.rotation.x = -Math.PI / 2;
  const iconCanvas = makeCanvas(ICON, ICON);
  const iconMap = texture(iconCanvas);
  // shortcut: one icon texture redrawn per find (only one relic shows at a time); bake an atlas if relics ever stay in the world.
  const iconMaterial = track(new THREE.MeshBasicMaterial({ map: iconMap, alphaTest: 0.5, side: THREE.DoubleSide, fog: false }));
  const icon = part(land, new THREE.PlaneGeometry(1, 1), iconMaterial, 0, 0, 0);
  icon.visible = false;

  // --- Simulation.
  const input = createInput();
  let px = state.start.x + 0.5;
  let pz = state.start.y + 0.5;
  let footY = cellHeight(state.start.x, state.start.y);
  let heading = Math.PI;
  let modelYaw = heading;
  let cameraYaw = 0;
  const cameraTarget = new THREE.Vector3(px, 0.9, pz);
  let mode: Mode = "idle";
  let modeTicks = 0;
  const pose = [...POSES.idle[0]];
  let staged: Staged | null = null;
  const side = new THREE.OrthographicCamera();
  const handle = {
    /** Freezes the game on a pose and a view; null resumes it. The tent leaves meanwhile. A side view shows the character alone from where the sprite is seen, framed like body(). */
    stage: (next: Staged | null) => {
      staged = next;
    },
    /** The character's slots drawn as one lump at the reference pose, as a PNG data URL. */
    body: async () => {
      await settled;
      if (actor) body ??= drawBody(actor, def);
      return body?.canvas.toDataURL() ?? null;
    },
    /** Resolves once the character has loaded or failed: its triangle count and each part's joint in its parent's frame, or null without a body. */
    built: async () => {
      await settled;
      return rig && { triangles: rig.triangles, joints: Object.fromEntries(Object.entries(rig.parts).map(([name, node]) => [name, node.position.toArray().map(Math.round)])) };
    },
  };
  Object.assign(window, { __dig: handle });
  let targetX = 0;
  let targetY = 0;
  let foundRelic: string | null = null;
  let iconReady = false;
  const setMode = (next: Mode) => {
    if (next !== mode) modeTicks = 0;
    mode = next;
  };
  // shortcut: the body is a square against the cell grid, so it catches on pillar corners; use a circle sweep if that annoys.
  const walkable = (x: number, z: number) =>
    [-BODY_RADIUS, BODY_RADIUS].every((ox) =>
      [-BODY_RADIUS, BODY_RADIUS].every((oz) => cellAt(state, Math.floor(x + ox), Math.floor(z + oz))?.blocked === false),
    );
  const canDig = (x: number, y: number) => cellAt(state, x, y)?.blocked === false && !isOpen(state, x, y);

  const tick = () => {
    if (staged) return;
    if (input.codeHeld("KeyQ")) cameraYaw -= ORBIT_PER_TICK;
    if (input.codeHeld("KeyE")) cameraYaw += ORBIT_PER_TICK;
    modeTicks += 1;
    if (mode === "found") {
      if (modeTicks >= FOUND_TICKS) setMode("idle");
    } else if (mode === "dig") {
      if (modeTicks === DIG_HIT_TICK) {
        const result = dig(state, targetX, targetY);
        if (result) {
          ctx.onChange();
          rebuildTerrain();
          if (result.relic) {
            foundRelic = result.relic;
            iconReady = false;
            setMode("found");
          }
        }
      } else if (modeTicks >= DIG_TICKS) setMode("idle");
    } else {
      const forward = Number(input.held("up")) - Number(input.held("down"));
      const right = Number(input.held("right")) - Number(input.held("left"));
      if (forward || right) {
        const length = Math.hypot(forward, right);
        const dx = (-Math.sin(cameraYaw) * forward + Math.cos(cameraYaw) * right) / length;
        const dz = (-Math.cos(cameraYaw) * forward - Math.sin(cameraYaw) * right) / length;
        heading = Math.atan2(dx, dz);
        if (walkable(px + dx * MOVE_PER_TICK, pz)) px += dx * MOVE_PER_TICK;
        if (walkable(px, pz + dz * MOVE_PER_TICK)) pz += dz * MOVE_PER_TICK;
        setMode("walk");
      } else setMode("idle");
      targetX = Math.floor(px + Math.sin(heading) * DIG_REACH);
      targetY = Math.floor(pz + Math.cos(heading) * DIG_REACH);
      if (input.digHeld() && canDig(targetX, targetY)) setMode("dig");
    }
    const turn = Math.atan2(Math.sin(heading - modelYaw), Math.cos(heading - modelYaw));
    modelYaw += turn * 0.3;
    poseAt(mode, modeTicks).forEach((value, channel) => {
      pose[channel] += (value - pose[channel]) * POSE_EASE;
    });
    footY += (cellHeight(Math.floor(px), Math.floor(pz)) - footY) * 0.3;
    cameraTarget.x += (px - cameraTarget.x) * 0.15;
    cameraTarget.z += (pz - cameraTarget.z) * 0.15;
  };

  const draw = () => {
    holder.position.set(px, footY, pz);
    holder.rotation.y = staged ? staged.heading ?? 0 : modelYaw;
    if (!staged) rig?.apply(pose as unknown as Pose, mode, modeTicks / 60);
    else rig?.apply(staged.mode === "ref" ? null : poseAt(staged.mode ?? "idle", staged.tick ?? 0), staged.mode, (staged.tick ?? 0) / 60);
    land.visible = !staged?.side;
    // A staged capture is of the character, and the tent would stand right behind its head.
    tent.visible = !staged;
    shovel.visible = staged?.mode !== "ref";
    shadow.position.set(px, footY + 0.03, pz);

    cursor.visible = mode !== "found" && canDig(targetX, targetY);
    cursor.position.set(targetX + 0.5, cellHeight(targetX, targetY) + 0.04, targetY + 0.5);

    if (mode === "found" && foundRelic && !iconReady) {
      const image = ctx.relicIcon(foundRelic);
      if (image) {
        const iconCtx = iconCanvas.getContext("2d")!;
        iconCtx.clearRect(0, 0, ICON, ICON);
        iconCtx.drawImage(image, 0, 0, ICON, ICON);
        iconMap.needsUpdate = true;
        iconReady = true;
      }
    }
    icon.visible = mode === "found" && iconReady;
    if (icon.visible) {
      // Rises out of the hole to above the head, then bobs there.
      const rise = 1 - (1 - Math.min(1, modeTicks / 18)) ** 2;
      icon.position.set(
        targetX + 0.5 + (px - targetX - 0.5) * rise,
        GROUND_Y + (footY + 2.3 - GROUND_Y) * rise + Math.sin(modeTicks / 8) * 0.04,
        targetY + 0.5 + (pz - targetY - 0.5) * rise,
      );
      icon.rotation.y = cameraYaw;
    }

    // The drawing buffer follows the size the page shows the canvas at, with at most 2 device pixels per CSS pixel.
    const pixelRatio = Math.min(window.devicePixelRatio, 2);
    const { clientWidth, clientHeight } = ctx.canvas;
    const fit = `${clientWidth}x${clientHeight}@${pixelRatio}`;
    if (fit !== fitted) {
      fitted = fit;
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(clientWidth, clientHeight, false);
      camera.aspect = clientWidth / clientHeight;
      camera.updateProjectionMatrix();
    }
    const flatDistance = Math.cos(CAMERA_PITCH) * CAMERA_DISTANCE;
    camera.position.set(
      cameraTarget.x + Math.sin(cameraYaw) * flatDistance,
      cameraTarget.y + Math.sin(CAMERA_PITCH) * CAMERA_DISTANCE,
      cameraTarget.z + Math.cos(cameraYaw) * flatDistance,
    );
    camera.lookAt(cameraTarget);
    if (staged?.side && actor && rig) {
      // The rectangle body() draws, seen from where the sprite's viewer stands: -x of a side view, +z of a front view.
      const [x, y, width, height] = (body ??= drawBody(actor, def)).rect;
      const half = (height * rig.unit) / 2;
      const across = (x + width / 2) * rig.unit;
      const front = def?.view === "front";
      side.left = (-half * clientWidth) / clientHeight;
      side.right = -side.left;
      side.top = half;
      side.bottom = -half;
      side.far = 20;
      side.updateProjectionMatrix();
      side.position.set(px + (front ? across : -10), footY + (y + height / 2) * rig.unit, pz + (front ? 10 : across));
      side.lookAt(px + (front ? across : 0), side.position.y, pz + (front ? 0 : across));
    }
    renderer.render(scene, staged?.side ? side : camera);
  };

  const stopLoop = startLoop(tick, draw);
  return () => {
    stopLoop();
    input.dispose();
    gone = true;
    Reflect.deleteProperty(window, "__dig");
    for (const item of disposables) item.dispose();
    // The page can mount again on this same canvas (Fast Refresh): hand the context back in its default state.
    renderer.resetState();
    renderer.dispose();
  };
}
