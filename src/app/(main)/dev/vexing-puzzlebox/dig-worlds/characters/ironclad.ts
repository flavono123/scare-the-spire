/**
 * Ironclad for the dig world: a side-view sprite facing right, read at its setup pose (the combat stance),
 * where every slot wears its base region. "r"/"top" slots are the near side, "l"/"bottom" the far side.
 */
import type { CharacterDef } from "../character-kit";

const ironclad: CharacterDef = {
  scale: 0.28,
  skip: ["shadow"],
  parts: {
    hips: { bone: "hips", slots: ["hips", "belt", "belt 2", "belt 3"], cell: 56, rings: 5 },
    tassetR: { bone: "skirt_r", parent: "hips", up: 90, slots: ["hip armor right back", "hip armor bottom back", "r hip armor bottom", "r hip armor top"], cell: 48, rings: 4 },
    tassetL: { bone: "skirt_l", parent: "hips", up: 90, slots: ["hip bottom armor", "hip top bottom", "l hip armor bottom", "l hip armor top"], cell: 48, rings: 4 },
    torso: { bone: "bod_lower", parent: "hips", up: 90, slots: ["bod", "neck", "collar_back", "l neck armor", "r neck armor"], cell: 84, rings: 7 },
    head: { bone: "head", parent: "torso", slots: ["head", "hair", "back mask", "top mask"], cell: 104, rings: 9 },
    pauldronR: { bone: "shoulder_plate_r", parent: "torso", up: 90, slots: ["r shoulder armor bottom", "r shoulder armor top"], cell: 60, rings: 6 },
    pauldronL: { bone: "shoulder_plate_l", parent: "torso", up: 90, slots: ["l shoulder armor bottom", "l shoulder armor top"], cell: 52, rings: 6 },
    upperArmR: { bone: "arm_upper_r", parent: "torso", slots: ["top upper arm"], cell: 52, rings: 4 },
    forearmR: { bone: "arm_lower_r", parent: "upperArmR", slots: ["top lower arm", "top hand"], cell: 64, rings: 6 },
    upperArmL: { bone: "arm_upper_l", parent: "torso", slots: ["bottom upper arm"], cell: 44, rings: 4 },
    forearmL: { bone: "arm_lower_l", parent: "upperArmL", slots: ["bottom lower arm", "bottom_hand", "bottom_hand_fingers"], cell: 56, rings: 6 },
    thighR: { bone: "leg_upper_r", parent: "hips", slots: ["r upper leg"], cell: 60, rings: 4 },
    shinR: { bone: "leg_lower_r", joint: "leg_r_knee_ik", parent: "thighR", slots: ["r lower leg", "r knee"], cell: 68, rings: 6 },
    footR: { bone: "foot_r1", parent: "shinR", up: 90, slots: ["r foot"], cell: 36, rings: 4 },
    thighL: { bone: "leg_upper_l", parent: "hips", slots: ["l upper leg"], cell: 52, rings: 4 },
    shinL: { bone: "leg_lower_l", joint: "leg_l_knee_ik", parent: "thighL", slots: ["l lower leg", "l knee"], cell: 60, rings: 6 },
    footL: { bone: "foot_l1", parent: "shinL", up: 90, slots: ["l foot"], cell: 32, rings: 4 },
    sword: { bone: "sword", parent: "torso", slots: ["sword_handle", "sword blade"], cell: 160, card: true },
  },
  drive: {
    // Long legs take a shorter stride than the table's; the trailing knee and the leading elbow bend.
    legA: { thighR: 0.6, shinR: [0, 0.7] },
    legB: { thighL: 0.6, shinL: [0, 0.7] },
    armShovel: { upperArmR: 1, forearmR: [0.25, 0] },
    armFree: { upperArmL: 1, forearmL: [0.25, 0] },
    lean: { torso: 1 },
  },
  shovel: { part: "forearmR", bone: "land_r" },
  handSet: {
    // The rest-site art, seen from above, gives the proportions: a head as wide as it is deep, pauldrons wider than the head.
    thick: { hips: 1, tassetR: 0.55, tassetL: 0.55, torso: 1, head: 1, pauldronR: 1.25, pauldronL: 1.25, footR: 0.6, footL: 0.6 },
    pairs: [
      ["tassetR", "tassetL", 95],
      ["pauldronR", "pauldronL", 155],
      ["upperArmR", "upperArmL", 150],
      ["thighR", "thighL", 75],
    ],
    place: {
      // The greatsword rides the back, hilt over the right shoulder.
      sword: { at: [-90, 330, -95], turn: [0, Math.PI / 2, Math.PI + 0.5] },
      // A planted stance: arms and legs a little off the body.
      upperArmR: { turn: [0, 0, -0.1] },
      upperArmL: { turn: [0, 0, 0.1] },
      thighR: { turn: [0, 0, -0.05] },
      thighL: { turn: [0, 0, 0.05] },
    },
  },
};

export default ironclad;
