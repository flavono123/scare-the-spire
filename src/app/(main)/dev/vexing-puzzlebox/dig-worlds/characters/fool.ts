/**
 * FOOL for the dig world. The sprite faces its viewer, so it is built as a "front" view: left and right limbs
 * are already apart in the sprite's plane and only their depth is set by hand.
 * It is read at the setup pose, the one stance with both arms down and every sleeve in its base region: each
 * animation raises the bow arm and swaps its sleeves for the _b regions.
 * In this skeleton "r" is the side at the viewer's right and "l" the side at the viewer's left.
 */
import type { CharacterDef } from "../character-kit";

const fool: CharacterDef = {
  scale: 0.34,
  view: "front",
  skip: [
    "shadow",
    // At the setup pose this slot wears shawl_beads_b, the fringe of the raised-arm shawl, over the base shawl.
    "shawl_beads",
    // Sleeve laces: 2 to 4 units wide, less than a sheet texel, and a loft would web them to the hand.
    "laces_l2",
    "l_knot",
    "l_laces",
    "r_laces_2",
    "r_laces",
    "r_knot",
  ],
  // Read off the skeleton: which bone carries each part, which slots it draws, where it hangs.
  parts: {
    // The band of the tunic under the vest. Everything that hangs around the legs hangs from it, so a lean of
    // the torso leaves the cloths and the skirt plumb.
    hips: { bone: "hips", slots: ["blue_skirt"], cell: 44, rings: 3 },
    // Limbs take the default: drawn along their bone, so they hang straight at rest however the stance splays them.
    thighR: { bone: "leg_upper_r", parent: "hips", slots: ["r_upper_leg"], cell: 48, rings: 4 },
    shinR: { bone: "leg_lower_r", parent: "thighR", slots: ["r_lower_leg"], cell: 36, rings: 5 },
    // up: 90 keeps the planted shoe as the pose shows it, sole down.
    footR: { bone: "foot_1_r", parent: "shinR", up: 90, slots: ["r_foot"], cell: 28, rings: 3 },
    thighL: { bone: "leg_upper_l", parent: "hips", slots: ["l_upper_leg"], cell: 48, rings: 4 },
    shinL: { bone: "leg_lower_l", parent: "thighL", slots: ["l_lower_leg"], cell: 36, rings: 5 },
    // This shoe points at the viewer and is drawn foreshortened, toe down: its bone's angle + 270 lays the sole flat.
    footL: { bone: "foot_1_l", parent: "shinL", up: 132, slots: ["l_foot"], cell: 28, rings: 3 },
    // The mustard panel behind the legs, the striped cloth with the orange band on the left hip, the plain strip on the right.
    skirt: { bone: "yellow_skirt_base", parent: "hips", up: 90, slots: ["yellow_skirt"], cell: 44, rings: 4 },
    sash: { bone: "white_stripes", parent: "hips", up: 90, slots: ["white_fabric_beads_2", "white_fabric_1", "white_fabric_beads_1", "orange_fabric"], cell: 48, rings: 4 },
    cloth: { bone: "white_cloth1", parent: "hips", slots: ["white_fabric_2"], cell: 36, rings: 4 },
    // One round body: the shirt, the vest over it, the shawl around the neck, and the teal back panel, whose
    // edge is what paintBack spreads over the back. The far half must not repeat the vest.
    torso: { bone: "body_lower", parent: "hips", up: 90, slots: ["back_blue", "yellow_shirt", "front_flap", "shawl"], cell: 84, rings: 8, paintBack: true },
    // The head reads first from above, so of the body it gets the largest cell and the most rings; the face stays on the front.
    head: { bone: "head", parent: "torso", up: 90, slots: ["veil", "eyes", "hood"], cell: 88, rings: 9, paintBack: true },
    // A horn is lofted along the line from its root to its tip, so its rings cut it square; place.turn lays it back down.
    earL: { bone: "ear_l1", parent: "head", up: 46, slots: ["top_ear"], cell: 44, rings: 5 },
    bellL: { bone: "bell_l", parent: "earL", slots: ["bell_1"], cell: 12, rings: 3 },
    earR: { bone: "ear_r1", parent: "head", up: 129, slots: ["bottom_ear"], cell: 44, rings: 5 },
    bellR: { bone: "bell_r", parent: "earR", slots: ["bell_2"], cell: 12, rings: 3 },
    // The teal cap sleeve and the puff under it turn with the upper arm; the lower puff, the cuff and the glove with the forearm.
    upperArmR: { bone: "arm_upper_r", parent: "torso", slots: ["r_sleeve_short_bottom", "r_sleeve_long", "r_sleeve_short"], cell: 52, rings: 5 },
    forearmR: { bone: "arm_lower_r", parent: "upperArmR", slots: ["r_hand", "r_cuff_a", "r_arm_a"], cell: 48, rings: 5 },
    upperArmL: { bone: "arm_upper_l", parent: "torso", slots: ["l_sleeve_long", "l_sleeve_short"], cell: 48, rings: 5 },
    forearmL: { bone: "arm_lower_l", parent: "upperArmL", slots: ["l_sleeve_hole", "l_hand_a", "l_cuff_a", "l_arm_a"], cell: 48, rings: 5 },
    // The cape hangs from the shoulders and leans with the torso. A thin loft, not a card: it must show edge-on.
    cape: { bone: "cape_base", parent: "torso", up: 90, slots: ["back_cape"], cell: 72, rings: 6 },
    // A cutout keeps the notched limbs and the leaves. The strings are too thin for the sheet: custom strings them again.
    // It rides the cape, so the two swing as one and the cape never swallows it.
    bow: { bone: "bow", parent: "cape", up: 90, slots: ["bow_t_pose", "bow_leaf_1", "bow_leaf_2", "bow_leaf_3", "bow_leaf_4", "bow_leaf_5", "strings", "bow_knobs"], cell: 170, card: true },
  },
  drive: {
    // Short legs take the table's whole stride. A leg that swings back takes the skirt and the cape with it,
    // and one that swings forward lifts the cloth that lies on it.
    legA: { thighR: 1, shinR: [0, 0.7], cloth: [0.8, 0], skirt: [0, 0.5], cape: [0, 0.3] },
    legB: { thighL: 1, shinL: [0, 0.7], sash: [0.8, 0], skirt: [0, 0.5], cape: [0, 0.3] },
    armShovel: { upperArmR: 1, forearmR: [0.25, 0] },
    armFree: { upperArmL: 1, forearmL: [0.25, 0] },
    lean: { torso: 1 },
  },
  // The bow hand takes the shovel now that the bow is slung. custom moves the grip from the wrist into the palm.
  shovel: { part: "forearmR", bone: "hand_r" },
  // Set by eye; the sprite shows none of this. There is no rest-site art of this character seen from above:
  // the depths follow the combat art, a body about as deep as it is wide.
  handSet: {
    thick: {
      hips: 0.85,
      torso: 0.8,
      head: 0.95,
      earL: 0.9,
      earR: 0.9,
      upperArmR: 0.85,
      upperArmL: 0.85,
      forearmR: 0.85,
      forearmL: 0.85,
      thighR: 0.85,
      thighL: 0.85,
      footR: 0.45,
      footL: 0.45,
      // Cloth: a slab, not a tube.
      cape: 0.25,
      skirt: 0.2,
      sash: 0.2,
      cloth: 0.4,
    },
    // `depth` also layers the reference pose, where a part must clear what the sprite draws it over; where the
    // rest pose wants another depth, `at` carries the difference (the rest depth is at[0] + depth).
    place: {
      // The hood drapes over the shawl: forward, or the collar swallows the stitched mouth.
      head: { depth: -45 },
      // The spin that lays each horn back as the setup pose has it: out to the side and drooping.
      earL: { turn: [0.77, 0, 0] },
      earR: { turn: [-0.68, 0, 0] },
      // The sprite draws both arms across the belly. At rest they hang beside it instead, from shoulders tucked
      // under the shawl (rest depth -30), spread a little and a touch forward.
      upperArmR: { depth: -165, at: [135, 320, 118], turn: [-0.25, 0, -0.08] },
      upperArmL: { depth: -165, at: [135, 298, -100], turn: [0.25, 0, -0.08] },
      forearmL: { turn: [-0.2, 0, 0] },
      // Toes forward and a little out; the sprite has the shoes in profile.
      footR: { turn: [0, -Math.PI / 2 + 0.2, 0] },
      footL: { turn: [0, Math.PI / 2 - 0.2, 0] },
      // Back to front behind the legs: the skirt, then the cape, centred on the back (the sprite's three-quarter view has it off to the left).
      skirt: { depth: 90 },
      cape: { depth: 128, at: [0, 296, 62] },
      // The striped cloth wraps the left hip; the strip lies on the right one (rest depth -45), not out under the hem.
      sash: { depth: -95, turn: [0, -0.6, 0] },
      cloth: { depth: -100, at: [55, 48, 138] },
      // The setup pose floats the bow beside the body. It rides the back instead, just clear of the cape: slanted
      // across it, a little askew so it never turns edge-on to the camera, its top tipped toward the head.
      bow: { at: [72, -55, 45], turn: [-0.6, 0.25, 0.15] },
    },
  },
  custom: (rig) => {
    const { three, parts } = rig;
    // hand_r starts at the wrist; the palm that closes on the shaft is 42 units down the hand.
    rig.shovel.position.y -= 42;
    // The harp's three strings are 2 units wide in the art and fall under the sheet's cutout threshold. They are
    // strung again 6 wide in the card's plane, between the ends the strings mesh has at the setup pose
    // ([across, up] from the bow bone, top then bottom), in the colour the art paints them.
    const strings = [
      [-233, 297, -229, -294],
      [-147, 226, -150, -218],
      [-68, 194, -68, -187],
    ];
    const geometry = new three.BufferGeometry();
    geometry.setAttribute("position", new three.Float32BufferAttribute(strings.flatMap(([topZ, topY, bottomZ, bottomY]) => [0, topY, topZ - 3, 0, bottomY, bottomZ - 3, 0, bottomY, bottomZ + 3, 0, topY, topZ + 3]), 3));
    geometry.setAttribute("normal", new three.Float32BufferAttribute(strings.flatMap(() => [-1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0]), 3));
    geometry.setIndex(strings.flatMap((_, n) => [n * 4, n * 4 + 1, n * 4 + 2, n * 4, n * 4 + 2, n * 4 + 3]));
    parts.bow.add(new three.Mesh(geometry, new three.MeshLambertMaterial({ color: "#9ea546", side: three.DoubleSide })));
    return ({ pose }) => {
      // The horn tips hang over the shoulders: an arm raised past the horizontal sweeps its horn back, clear of the sleeve.
      parts.earR.rotation.z = 0.55 * Math.max(0, -pose[2] - 1.2);
      parts.earL.rotation.z = 0.55 * Math.max(0, -pose[3] - 1.2);
    };
  },
};

export default fool;
