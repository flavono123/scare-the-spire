/**
 * Necrobinder for the dig world. Her sprite faces the viewer, so the view is "front".
 * It is read at relaxed_loop: there the game itself stands her upright, hands on her hips, with the scythe slung
 * across her back. The setup pose holds the scythe out in one hand, and idle_loop leans her into a side view.
 * In this skeleton "l" and "r" name the sides of the screen: the "l" arm is the one on the viewer's left.
 */
import type { CharacterDef } from "../character-kit";

const necrobinder: CharacterDef = {
  scale: 0.27,
  view: "front",
  pose: ["relaxed_loop", 0],
  // The glow behind the skull is translucent, and the world does not blend. Every other slot that shows is in a part.
  skip: ["shadow", "glow"],
  // up: 90 keeps a part as the pose shows it. Here that is most of her: the pose is already the one she rests in.
  parts: {
    // The belt alone is the root, so the skirt under it can trail and sway without taking the chest along.
    hips: { bone: "hips", up: 90, slots: ["belts", "belt top"], cell: 40, rings: 3 },
    // The thighs are drawn into the skirt's cell, where the cloth covers them. A painted back keeps the coral flap in front.
    skirt: { bone: "hips", parent: "hips", up: 90, slots: ["skirt back", "r upper leg", "l upper leg", "skirt top", "skirt flap"], cell: 116, rings: 8, paintBack: true },
    // The shins hang inside the skirt and only the feet show below its hem. The pose plants the right foot sideways,
    // so it is a part of its own: drawn along its bone it hangs toes down, as the left one is drawn.
    shinL: { bone: "leg_l_lower", parent: "skirt", slots: ["l lower leg", "l foot"], cell: 48, rings: 5 },
    shinR: { bone: "leg_r_lower", parent: "skirt", slots: ["r lower leg"], cell: 36, rings: 3 },
    footR: { bone: "foot_r", parent: "shinR", slots: ["r foot"], cell: 24, rings: 3 },
    // Spine, ribcage and neck as one loft. The neck is the "back flame neck" region: a dark column with a blue rim
    // that carries the skull. Mirrored onto the far half, its rim comes around the back.
    torso: { bone: "body_lower", parent: "hips", up: 90, slots: ["back neck flame", "spine", "chest"], cell: 100, rings: 8 },
    // The skull reads first from above, so it gets the largest cell and the most rings.
    head: { bone: "head", parent: "torso", up: 90, slots: ["head"], cell: 100, rings: 9, paintBack: true },
    // The two points of the collar, leaning out as the pose has them.
    wingL: { bone: "collar_l", parent: "torso", up: 90, slots: ["l shoulder bottom", "l shoulder"], cell: 52, rings: 4 },
    wingR: { bone: "collar_r", parent: "torso", up: 90, slots: ["bottom shoulder"], cell: 52, rings: 4 },
    // A sleeve is longer than the arm it covers. It hangs from the shoulder, not from the arm, so a raised arm
    // slips out of it instead of lifting a stiff plank; the custom hook lets it go a little way with the arm.
    sleeveL: { bone: "arm_l_upper", parent: "torso", up: 90, slots: ["l sleeve bottom", "l sleeve top"], cell: 100, rings: 7 },
    sleeveR: { bone: "arm_r_upper", parent: "torso", up: 90, slots: ["bottom sleeve"], cell: 100, rings: 7 },
    // The free arm stays as posed, elbow out and hand on the hip.
    upperArmL: { bone: "arm_l_upper", parent: "torso", up: 90, slots: ["l upper arm"], cell: 30, rings: 3 },
    forearmL: { bone: "arm_l_lower", parent: "upperArmL", up: 90, slots: ["l lower arm"], cell: 32, rings: 4 },
    handL: { bone: "hand_l", parent: "forearmL", up: 90, slots: ["l hand"], cell: 24, rings: 3 },
    // The shovel arm takes the default: drawn along its bones, it is one straight limb that can swing a shovel.
    upperArmR: { bone: "arm_r_upper", parent: "torso", slots: ["r upper arm"], cell: 30, rings: 3 },
    forearmR: { bone: "arm_r_lower", parent: "upperArmR", slots: ["r lower arm"], cell: 32, rings: 4 },
    handR: { bone: "hand_r", parent: "forearmR", slots: ["r hand"], cell: 24, rings: 3 },
    // A cutout keeps the thin shaft and the crescent. Drawn along its bone the cell is narrow and sharper than a
    // slanted one; place.scythe lays it back at the pose's slant.
    scythe: { bone: "scythe_slide", parent: "torso", slots: ["scythe"], cell: 176, card: true },
  },
  drive: {
    // She floats: the feet only paddle a little under the skirt.
    legA: { shinR: 0.2 },
    legB: { shinL: 0.2 },
    armShovel: { upperArmR: 1, forearmR: [0.25, 0] },
    // The hand on the hip takes under half the table's swing: enough to gesture, not enough to flap the elbow.
    armFree: { upperArmL: 0.45 },
    lean: { torso: 1 },
  },
  // The hand on the viewer's right: the scythe's blade hangs over the other shoulder.
  shovel: { part: "handR", bone: "hand_r" },
  // Set by eye; the sprite shows none of this.
  handSet: {
    // The belt is deeper than the skirt's top so it shows all the way around. The arm parts kept as posed are
    // cut across a slanted limb, so their rings are wider than the limb is thick.
    thick: { hips: 0.95, skirt: 0.8, torso: 0.75, head: 1.05, sleeveL: 0.8, sleeveR: 0.8, upperArmL: 0.7, forearmL: 0.7 },
    place: {
      // The sprite is a three-quarter view: a small yaw brings the face to the front.
      head: { turn: [0, -0.3, 0] },
      // The collar stands behind the jaw.
      wingL: { depth: 25 },
      wingR: { depth: 25 },
      // The upper arm's paint starts a hair off the ribs. Elbow and hand come forward of the sleeve they would hide in.
      upperArmL: { at: [0, 143, -60], turn: [0, 0.4, -0.3] },
      // As far out as the pose holds the upper arm (39 degrees), so the limb runs down the inside of its sleeve
      // and the shovel stands clear of the collar.
      upperArmR: { turn: [-0.686, 0, 0] },
      // Behind the back at the pose's slant (the bone's 124.6 degrees), yawed so the blade trails away from the
      // collar and the cutout is not edge-on from the side.
      scythe: { depth: 55, turn: [-0.604, -0.3, 0] },
    },
    // Her lowest point in the game's idle_loop.
    lift: 120,
  },
  custom: ({ parts, shovel }) => {
    // The grip sits in the palm; the hand's bone starts at the wrist.
    shovel.position.y -= 18;
    return ({ pose, t }) => {
      // A sleeve goes a little way with its arm and never further than cloth would.
      const follow = (arm: number) => 0.3 * Math.tanh(arm / 0.6);
      // She glides, so the forward lean of the walk is read as speed: skirt and sleeves trail and sway by it.
      const speed = Math.min(1, Math.max(0, (pose[5] - 0.03) / 0.05));
      const sway = Math.sin(t * 7) * 0.05 * speed;
      parts.skirt.rotation.z += 0.14 * speed + sway;
      parts.sleeveL.rotation.z += follow(pose[3]) + 0.2 * speed - sway;
      parts.sleeveR.rotation.z += follow(pose[2]) + 0.2 * speed + sway;
    };
  },
};

export default necrobinder;
