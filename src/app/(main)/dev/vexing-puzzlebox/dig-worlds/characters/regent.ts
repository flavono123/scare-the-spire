/**
 * Regent for the dig world, read at the setup pose: seated on the throne two minions carry, chin in hand.
 * The sprite faces right, so the kit's default side view fits, but it is drawn turned YAW toward its viewer:
 * the throne shows its near side and its front at once. custom() rebuilds the throne square from that picture
 * and hangs it turned as the sprite shows it; at rest the throne's joint turns back by YAW and squares it up.
 * What rides the throne keeps the place the sprite gives it across and up: `depth` is the distance along the
 * line of sight that lands it on the squared throne, and its turn takes the YAW back out.
 * In this skeleton "top" names the near side (his right), "bottom" the far side; the "left guy" carries the
 * back of the throne and the "right guy" its front.
 * He never leaves the throne: the front minion holds the shovel and digs, and the king points.
 */
import type { CharacterDef } from "../character-kit";

type Rig = Parameters<NonNullable<CharacterDef["custom"]>>[0];
type Mesh = InstanceType<Rig["three"]["Mesh"]>;
type Point = readonly [number, number, number];
/** A level rectangle of the squared throne: [up, near, far, back, front]. */
type Ring = readonly [number, number, number, number, number];

/** How far the sprite is turned toward its viewer: the throne's base shows a side of 327 beside a front of 178, and it is square. */
const YAW = 0.5;
const SIN = Math.sin(YAW);
const COS = Math.cos(YAW);
/** Rest turn of what rides the throne, pitched forward by a negative `pitch`. */
const riding = (pitch = 0) => [pitch, -YAW, 0] as const;

const regent: CharacterDef = {
  scale: 0.29,
  // Highlights, weapons and effects wear nothing at the setup pose.
  skip: ["shadow"],
  parts: {
    // A card only to get the throne's cell on the sheet: custom() builds the stone from it.
    throne: { bone: "root", up: 90, slots: ["throne_bottom", "throne shadows", "throne top"], cell: 192, card: true },
    // A minion is one mesh, legs and all, and its slot is drawn twice: a loft that custom() closes under the belly
    // is the body, a cutout that custom() crosses with a twin is the legs a loft would fill in.
    minionB: { bone: "minion_l_cog", parent: "throne", up: 90, slots: ["left guy"], cell: 64, rings: 8 },
    legsB: { bone: "minion_l_cog", parent: "minionB", up: 90, slots: ["left guy"], cell: 72, card: true },
    armB: { bone: "minion_l_arm_1", parent: "minionB", up: 90, slots: ["left guy top arm"], cell: 32, rings: 4 },
    minionF: { bone: "minion_r_cog", parent: "throne", up: 90, slots: ["right guy"], cell: 64, rings: 8 },
    legsF: { bone: "minion_r_cog", parent: "minionF", up: 90, slots: ["right guy"], cell: 72, card: true },
    armF: { bone: "minion_r_arm_1", parent: "minionF", up: 90, slots: ["right guy bottom arm"], cell: 32, rings: 4 },
    // The arm that holds the shovel: the pose raises it along 115 degrees, so +180 lets it hang and swing.
    shovelArm: { bone: "minion_r_arm_3", parent: "minionF", up: 295, slots: ["right guy top arm"], cell: 32, rings: 4 },
    body: { bone: "body", parent: "throne", slots: ["bod", "belt", "neck", "chain"], cell: 48, rings: 6 },
    // The star and its eye read first: the largest cell after the throne.
    head: { bone: "head", parent: "body", slots: ["head", "eye", "eye add"], cell: 80, rings: 9, paintBack: true },
    sleeveN: { bone: "arm_upper_l", parent: "body", slots: ["top arm 2", "l shoulder"], cell: 44, rings: 5 },
    forearmN: { bone: "arm_lower_l", parent: "sleeveN", slots: ["top arm 1", "hand", "hand copy", "top hand 1"], cell: 48, rings: 5 },
    sleeveF: { bone: "arm_upper_r", parent: "body", slots: ["bottom arm 2", "r shoulder"], cell: 40, rings: 5 },
    forearmF: { bone: "arm_lower_r", parent: "sleeveF", slots: ["bottom arm 1", "bottom hand", "bottom fingers"], cell: 44, rings: 5 },
    // The legs hang from the throne, not the body: he leans without lifting them off the seat.
    thighN: { bone: "leg_upper_l", parent: "throne", slots: ["leg top"], cell: 40, rings: 4 },
    shinN: { bone: "leg_lower_l", parent: "thighN", slots: ["leg top bottom"], cell: 44, rings: 5 },
    thighF: { bone: "leg_r_upper", parent: "throne", slots: ["leg bottom"], cell: 40, rings: 4 },
    shinF: { bone: "leg_r_lower", parent: "thighF", slots: ["leg bottom bottom", "leg bottom bottom layering bit"], cell: 48, rings: 5 },
  },
  drive: {
    // The bearers rock in turn; custom() rolls the throne with them.
    legA: { minionF: 0.25 },
    legB: { minionB: 0.25 },
    // The front minion digs. The king points: his bent arm turns at the shoulder.
    armShovel: { shovelArm: 0.6 },
    armFree: { sleeveN: 0.45 },
    lean: { body: 0.5 },
  },
  shovel: { part: "shovelArm", bone: "minion_r_ik1_const" },
  handSet: {
    thick: { minionB: 1, minionF: 1, armB: 0.6, armF: 0.6, shovelArm: 0.6, body: 0.85, head: 0.55, sleeveN: 0.9, sleeveF: 0.9, forearmN: 0.7, forearmF: 0.7, shinN: 0.7, shinF: 0.7 },
    pairs: [["sleeveN", "sleeveF", 75]],
    place: {
      throne: { turn: [0, YAW, 0] },
      // The bearers stand at opposite corners, as the sprite layers them: the front one before the throne, the back one behind it.
      minionF: { depth: -252, turn: riding() },
      // The sprite looks down a little and draws the far minion higher: both stand on one ground.
      minionB: { depth: 150, at: [0, 103, -178], turn: riding() },
      // Their free arms hold the throne. The back one's reaches round to the near side in the sprite; at rest it stays on its minion.
      armB: { depth: -290, at: [230, 23, -50] },
      armF: { depth: 60, at: [0, 78, -60] },
      // On the minion's outer side, held out before it: the shovel swings past the throne's side, clear of it.
      shovelArm: { depth: -100, turn: [-1.1, 0, 0] },
      body: { depth: -21, turn: riding() },
      // The star faces where he goes: a quarter yaw. Written as three quarter turns it can also tip back, 0.2 toward the camera above.
      head: { turn: [Math.PI / 2, Math.PI / 2 + 0.2, Math.PI / 2] },
      // His far hand is at his chin. His near hand hangs over the armrest, before it in the sprite: `depth` says so
      // for the reference pose and `at` takes it back, since at rest the forearm leans out over the armrest instead.
      forearmN: { depth: -100, at: [100, -138, 0], turn: [0, 0, 0.5] },
      sleeveF: { turn: [-0.8, 0, 0] },
      forearmF: { turn: [0.9, 0, 0.5] },
      // Thighs along the seat, shins over its edge: one hangs, one is stretched as the sprite has it.
      thighN: { depth: -67, turn: riding(-1.4) },
      thighF: { depth: 7, turn: riding(-1.4) },
      shinN: { turn: [1.4, 0, 0] },
      shinF: { turn: [0.8, 0, 0] },
    },
  },
  custom: (rig) => {
    const { three } = rig;
    const meshOf = (part: string) => rig.parts[part].children[0] as Mesh;

    // --- The throne: stone with edges, where a loft would turn it into a cone.
    const throne = meshOf("throne");
    const card = throne.geometry.attributes;
    /** Sheet uv of a point of the sprite, read off the card's corners; kept inside the cell. */
    const paint = (x: number, y: number) => {
      const s = (x - card.position.getZ(0)) / (card.position.getZ(2) - card.position.getZ(0));
      const t = (y - card.position.getY(0)) / (card.position.getY(2) - card.position.getY(0));
      return [card.uv.getX(0) + Math.min(1, Math.max(0, s)) * (card.uv.getX(2) - card.uv.getX(0)), card.uv.getY(0) + Math.min(1, Math.max(0, t)) * (card.uv.getY(2) - card.uv.getY(0))];
    };
    /** Where the sprite shows a point of the squared throne. */
    const seen = ([x, y, z]: Point) => [x * SIN + z * COS, y];
    const positions: number[] = [];
    const uvs: number[] = [];
    /** A face, corners counter-clockwise from outside, each wearing the sprite's paint at `wear`: its own place where the sprite shows the face. */
    const face = (corners: Point[], wear: (point: Point) => number[] = seen) => {
      for (const n of [0, 1, 2, 0, 2, 3]) {
        positions.push(...corners[n]);
        const [x, y] = wear(corners[n]);
        uvs.push(...paint(x, y));
      }
    };
    /** The four walls between two rings. The far wall wears the near one's paint; the back wall wears the point of the near side `backOf` names: by default the base's, turned a quarter. */
    const walls = ([y0, n0, f0, b0, t0]: Ring, [y1, n1, f1, b1, t1]: Ring, backOf = (x: number, y: number): Point => [-175, y, x + 10]) => {
      face([[n0, y0, b0], [n0, y0, t0], [n1, y1, t1], [n1, y1, b1]]);
      face([[f0, y0, t0], [f0, y0, b0], [f1, y1, b1], [f1, y1, t1]], ([x, y, z]) => seen([-x, y, z]));
      face([[n0, y0, t0], [f0, y0, t0], [f1, y1, t1], [n1, y1, t1]]);
      face([[f0, y0, b0], [n0, y0, b0], [n1, y1, b1], [f1, y1, b1]], ([x, y]) => seen(backOf(x, y)));
    };
    /** A ring's top. The sprite shows tops edge-on, so `wear` says which paint they get. */
    const cap = ([y, n, f, b, t]: Ring, wear: (point: Point) => number[]) => face([[n, y, t], [f, y, t], [f, y, b], [n, y, b]], wear);
    // Measured on the sprite's outline and unturned by YAW: a block with a flared foot, a seat between two armrests,
    // and an obelisk of a back that thins and narrows to a ridge. Its recess is paint.
    const SEAT = 530;
    const ARMREST = 574;
    const foot: Ring = [125, -190, 190, -183, 198];
    const waist: Ring = [400, -166, 166, -155, 177];
    const seat: Ring = [SEAT, -175, 175, -163, 186];
    walls(foot, waist);
    walls(waist, seat);
    // The seat is as dark as the recess behind it.
    cap(seat, ([x, , z]) => [-20 + x * 0.2, 700 + z * 0.4]);
    for (const [near, far] of [[-175, -130], [130, 175]]) {
      walls([SEAT, near, far, -30, 180], [ARMREST, near, far, -30, 180]);
      cap([ARMREST, near, far, -30, 180], ([x, y, z]) => [-Math.abs(x) * SIN + z * COS, y - 8 - (175 - Math.abs(x)) * 0.7]);
    }
    // The back of the obelisk wears the middle of the base's near side, clear of the shadows the minions cast on it.
    const behind = (x: number, y: number): Point => [-175, 170 + (y - SEAT) * 0.45, x * 0.65 + 5];
    const back: Ring[] = [[SEAT, -185, 185, -150, -5], [740, -188, 188, -102, -6], [985, -174, 174, -94, -15], [1185, 0, 0, -82, -14]];
    for (let n = 0; n + 1 < back.length; n += 1) walls(back[n], back[n + 1], behind);
    const stone = new three.BufferGeometry();
    stone.setAttribute("position", new three.Float32BufferAttribute(positions, 3));
    stone.setAttribute("uv", new three.Float32BufferAttribute(uvs, 2));
    // Unshared corners: every face keeps its own normal and the stone its edges.
    stone.computeVertexNormals();
    throne.geometry.dispose();
    throne.geometry = stone;
    throne.material = rig.loft;
    // As the sprite shows it; the joint's rest turn squares it.
    throne.rotation.y = -YAW;

    // --- The minions: the rings below the belly close into its underside, and the cutout gets a twin across it.
    for (const [body, legs, belly] of [["minionB", "legsB", -33], ["minionF", "legsF", -25]] as const) {
      const ring = meshOf(body).geometry.attributes.position;
      for (let n = 0; n < ring.count; n += 1) if (ring.getY(n) < belly) ring.setXYZ(n, 0, belly, 0);
      const twin = meshOf(legs).clone();
      twin.rotation.y = Math.PI / 2;
      rig.parts[legs].add(twin);
    }

    // --- A minion's shovel: at full size it is nearly three times its bearer's height.
    rig.shovel.scale.multiplyScalar(0.45);

    return ({ pose }) => {
      // The bearers waddle: the litter rolls with the stride.
      rig.parts.throne.rotation.z = pose[0] * 0.06;
      // The shovel rides beside the throne, clear of it. Only the blow (the one time its pitch is positive) swings
      // inward, to land before the throne where the world digs.
      rig.parts.shovelArm.rotation.y = Math.max(0, pose[4]) * 0.8;
    };
  },
};

export default regent;
