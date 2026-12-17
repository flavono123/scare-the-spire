/**
 * Ironclad for the dig world. The sprite is a side view facing right, so the kit's default view fits.
 * It is read at the setup pose (the combat stance): there every slot wears its base region, while
 * relaxed_loop swaps the legs and shoulders for their attack/ regions.
 * In this skeleton "r" and "top" name the near side (his right), "l" and "bottom" the far side.
 */
import type { CharacterDef } from "../character-kit";

const ironclad: CharacterDef = {
  scale: 0.28,
  // Everything else that shows at the setup pose is in a part below; the kit warns about any slot left over.
  skip: ["shadow"],
  // Read off the skeleton: which bone carries each part, which slots it draws, where it hangs.
  // The plates that sit left and right of the body (tassets, pauldrons) are parts of their own so they can be
  // paired below: lofted with the hips or the torso, the sprite's three-quarter spread would become depth.
  parts: {
    hips: { bone: "hips", slots: ["hips", "belt", "belt 2", "belt 3"], cell: 56, rings: 5 },
    tassetR: { bone: "skirt_r", parent: "hips", up: 90, slots: ["hip armor right back", "hip armor bottom back", "r hip armor bottom", "r hip armor top"], cell: 48, rings: 4 },
    tassetL: { bone: "skirt_l", parent: "hips", up: 90, slots: ["hip bottom armor", "hip top bottom", "l hip armor bottom", "l hip armor top"], cell: 48, rings: 4 },
    torso: { bone: "bod_lower", parent: "hips", up: 90, slots: ["bod", "neck", "collar_back", "l neck armor", "r neck armor"], cell: 84, rings: 7 },
    // The head reads first from above, so it gets the largest cell and the most rings.
    head: { bone: "head", parent: "torso", slots: ["head", "hair", "back mask", "top mask"], cell: 104, rings: 9 },
    // up: 90 keeps a plate as the stance shows it; along its bone it would stand on end.
    pauldronR: { bone: "shoulder_plate_r", parent: "torso", up: 90, slots: ["r shoulder armor bottom", "r shoulder armor top"], cell: 60, rings: 6 },
    pauldronL: { bone: "shoulder_plate_l", parent: "torso", up: 90, slots: ["l shoulder armor bottom", "l shoulder armor top"], cell: 52, rings: 6 },
    // Limbs take the default: drawn along their bone, so they hang straight at rest however the stance bends them.
    upperArmR: { bone: "arm_upper_r", parent: "torso", slots: ["top upper arm"], cell: 52, rings: 4 },
    forearmR: { bone: "arm_lower_r", parent: "upperArmR", slots: ["top lower arm", "top hand"], cell: 64, rings: 6 },
    upperArmL: { bone: "arm_upper_l", parent: "torso", slots: ["bottom upper arm"], cell: 44, rings: 4 },
    forearmL: { bone: "arm_lower_l", parent: "upperArmL", slots: ["bottom lower arm", "bottom_hand", "bottom_hand_fingers"], cell: 56, rings: 6 },
    thighR: { bone: "leg_upper_r", parent: "hips", slots: ["r upper leg"], cell: 60, rings: 4 },
    // The shin bones start at the ankle (they follow the foot's IK target), so the knee bone is the joint.
    shinR: { bone: "leg_lower_r", joint: "leg_r_knee_ik", parent: "thighR", slots: ["r lower leg", "r knee"], cell: 68, rings: 6 },
    footR: { bone: "foot_r1", parent: "shinR", up: 90, slots: ["r foot"], cell: 36, rings: 4 },
    thighL: { bone: "leg_upper_l", parent: "hips", slots: ["l upper leg"], cell: 52, rings: 4 },
    shinL: { bone: "leg_lower_l", joint: "leg_l_knee_ik", parent: "thighL", slots: ["l lower leg", "l knee"], cell: 60, rings: 6 },
    footL: { bone: "foot_l1", parent: "shinL", up: 90, slots: ["l foot"], cell: 32, rings: 4 },
    // A cutout keeps the chipped edge and the crescent guard a loft would fill in.
    sword: { bone: "sword", parent: "torso", slots: ["sword_handle", "sword blade"], cell: 160, card: true },
  },
  drive: {
    // Long legs take a little less than the table's stride: at 0.8 a step covers about the ground the walk does,
    // and the body bobs less. The trailing knee and the leading elbow bend.
    legA: { thighR: 0.8, shinR: [0, 0.7] },
    legB: { thighL: 0.8, shinL: [0, 0.7] },
    armShovel: { upperArmR: 1, forearmR: [0.25, 0] },
    armFree: { upperArmL: 1, forearmL: [0.25, 0] },
    lean: { torso: 1 },
  },
  // The near hand's bone: the shovel's grip.
  shovel: { part: "forearmR", bone: "land_r" },
  // Set by eye; the sprite shows none of this.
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
      // The greatsword rides the back, hilt over the right shoulder: a quarter yaw lays its flat against the
      // back, the roll points the blade down and across.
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
