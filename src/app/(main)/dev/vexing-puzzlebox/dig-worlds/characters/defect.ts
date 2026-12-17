/**
 * Defect for the dig world. The sprite is a three-quarter front view, so it is built as a "front" character:
 * left and right limbs are already apart in the sprite's plane, and only depth is set by hand.
 * It is read at the setup pose, a plain stand where every slot wears its base region.
 * In this skeleton "l" is the sprite's left: the robot's own right, the near side, and here the shovel hand.
 */
import type { CharacterDef } from "../character-kit";

const defect: CharacterDef = {
  scale: 0.125,
  view: "front",
  // The glows are additive effects over the orb. The toe that points at the viewer is drawn foreshortened under
  // its foot, where a front view would hang it below the ground: toeL and toeR turn a side toe forward instead.
  skip: ["shadow", "glow1", "glow2", "glow3", "glow4", "l toe middle"],
  parts: {
    hips: { bone: "pelvis", up: 90, slots: ["hip joint bottom", "hip", "hip joint top"], cell: 32, rings: 4 },
    // The glass orb is the chest and reads first: the largest cell, and rings enough for a ball.
    orb: { bone: "orb", parent: "hips", up: 90, slots: ["orb", "orb patch", "orb sparkles", "orb shine"], cell: 96, rings: 9 },
    // The grey dome that caps the orb, and the neck: mostly under the cowl.
    torso: { bone: "torso_upper", parent: "orb", up: 90, slots: ["bod", "neck"], cell: 56, rings: 5 },
    // "cowl back" is the back half of the cloth, drawn from its lining: a shell behind the body (see custom).
    cape: { bone: "torso", parent: "torso", up: 90, slots: ["cowl back"], cell: 56, rings: 6 },
    // The cowl's edge wanders: with fewer rings the loft falls short of it and the shoulders poke through.
    cowl: { bone: "torso_upper", parent: "torso", up: 90, slots: ["cowl 2", "cowl 1"], cell: 112, rings: 11 },
    // The eye must not repeat on the back of the head plate.
    head: { bone: "head", parent: "torso", slots: ["head", "eye", "eye shine"], cell: 72, rings: 8, paintBack: true },
    // up: 90 keeps a part as the pose shows it. The hoses need it: their bone lies across them, and along it
    // they would stand on end.
    hose: { bone: "head_pipe_attach", parent: "head", up: 90, slots: ["pipe 2", "pipe 1"], cell: 36, rings: 5 },
    upperArmL: { bone: "arm_upper_l", parent: "torso", slots: ["l upper arm"], cell: 48, rings: 4 },
    forearmL: { bone: "arm_lower_l", parent: "upperArmL", slots: ["l lower arm"], cell: 44, rings: 4 },
    // A cutout keeps the three prongs a loft would fill into a mitten.
    handL: { bone: "hand_l", parent: "forearmL", slots: ["l hand"], cell: 40, card: true },
    upperArmR: { bone: "arm_upper_r", parent: "torso", slots: ["r upper arm"], cell: 48, rings: 4 },
    forearmR: { bone: "arm_lower_r", parent: "upperArmR", slots: ["r lower arm"], cell: 44, rings: 4 },
    handR: { bone: "hand_r", parent: "forearmR", slots: ["r hand"], cell: 40, card: true },
    // The thigh wears its hip cup, so the cup swings with the leg.
    thighL: { bone: "leg_upper_l", parent: "hips", slots: ["l leg middle", "l leg top"], cell: 52, rings: 5 },
    shinL: { bone: "leg_lower_l", parent: "thighL", slots: ["l leg bottom"], cell: 44, rings: 4 },
    footL: { bone: "foot_l", parent: "shinL", up: 90, slots: ["l foot", "l toe right", "l toe left"], cell: 56, rings: 4 },
    toeL: { bone: "foot_l", parent: "footL", up: 90, slots: ["l toe right"], cell: 24, rings: 3 },
    thighR: { bone: "leg_upper_r", parent: "hips", slots: ["r leg middle", "r leg top"], cell: 52, rings: 5 },
    shinR: { bone: "leg_lower_r", parent: "thighR", slots: ["r leg bottom"], cell: 44, rings: 4 },
    footR: { bone: "foot_r", parent: "shinR", up: 90, slots: ["r foot", "r toe right", "r toe left"], cell: 56, rings: 4 },
    toeR: { bone: "foot_r", parent: "footR", up: 90, slots: ["r toe right"], cell: 24, rings: 3 },
  },
  drive: {
    // The feet take the leg's swing back out: wide and flat, they stay level and the robot stomps.
    legA: { thighL: 0.8, shinL: [0, 0.7], footL: [-0.8, -1.5] },
    legB: { thighR: 0.8, shinR: [0, 0.7], footR: [-0.8, -1.5] },
    // The shovel elbow starts folded (see place) and opens as the arm rises: the hand carries the shovel at the
    // shoulder, strikes from chest height so the blade lands on the ground, and is straight when held up high.
    armShovel: { upperArmL: 1, forearmL: [-0.76, 0] },
    armFree: { upperArmR: 1, forearmR: [0.25, 0] },
    // The orb leans on the hips and carries everything above it.
    lean: { orb: 1 },
  },
  // The root of the middle prong: the shaft passes between the three.
  shovel: { part: "handL", bone: "hand_l4" },
  // Set by eye; the sprite shows none of this.
  handSet: {
    // The rest-site art, seen from above, gives the proportions: a head plate under half as deep as it is wide,
    // a cowl half as deep as the shoulders are wide. Upper arms are flattened to stay inside the cowl's ends.
    thick: { hips: 0.8, cape: 0.3, cowl: 0.55, head: 0.45, hose: 0.8, upperArmL: 0.75, upperArmR: 0.75, footL: 0.4, footR: 0.4, toeL: 0.6, toeR: 0.6 },
    place: {
      // Everything above the orb sits a little behind it, so the orb's front shows under the cowl from above.
      torso: { depth: 40 },
      // The cape hangs behind the orb; the tilt tucks its top under the cowl and lets its hem clear the legs.
      cape: { depth: 190, turn: [0, 0, 0.06] },
      // The cowl rides back like a hood: its front lifts off the dome's rim, its back falls over the cape.
      cowl: { depth: 40, turn: [0, 0, -0.15] },
      // The hoses leave the back of the head: the sprite's sideways loop, turned a quarter to arc backward.
      hose: { at: [70, 153, 0], turn: [0, -Math.PI / 2, 0] },
      // Elbows out, as the sprite holds its arms, and the free wrist back in.
      upperArmL: { turn: [0.4, 0, 0] },
      upperArmR: { turn: [-0.4, 0, 0] },
      forearmR: { turn: [0.25, 0, 0] },
      // The shovel arm is folded: arms this long, hanging, would run the shaft through the cowl and bury the blade.
      forearmL: { turn: [0.1, 0, -2.23] },
      // The sprite's perspective draws the near leg longer and lower. Level hips and a near foot tucked 100 up
      // its shin stand both feet on the ground.
      thighR: { at: [0, -8, 278] },
      footL: { at: [0, -218, -24] },
      // A side toe turned a quarter about its foot points forward: three toes.
      toeL: { turn: [0, -Math.PI / 2, 0] },
      toeR: { turn: [0, -Math.PI / 2, 0] },
    },
  },
  custom: ({ parts, three }) => {
    // A cutout has no thickness from the side: each claw is two crossed ones.
    for (const hand of [parts.handL, parts.handR]) {
      const cross = hand.children[0].clone();
      cross.rotation.y = Math.PI / 2;
      hand.add(cross);
    }
    // The art shows only the cape's shaded lining. Its outside, the far half, is lit like the cowl:
    // the lining's #0f424c times this is the cowl's #3f94a2 (linear).
    const cape = parts.cape.children[0];
    if (cape instanceof three.Mesh) {
      const { position } = cape.geometry.attributes;
      const colors: number[] = [];
      for (let i = 0; i < position.count; i += 1) colors.push(...(position.getX(i) > 1 ? [10, 5.4, 5] : [1, 1, 1]));
      cape.geometry.setAttribute("color", new three.Float32BufferAttribute(colors, 3));
      cape.material = cape.material.clone();
      cape.material.vertexColors = true;
    }
  },
};

export default defect;
