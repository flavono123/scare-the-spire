/**
 * Silent for the dig world. Her head and feet are drawn in profile, facing right, but everything between them
 * is a three-quarter front: both shoulders show, the sash crosses the chest, and the cloak opens toward the
 * viewer. So she is read as a "front" character, and only the head and the feet are turned a quarter.
 * In this skeleton "top" and the "l" bones name the near side (her right), "back"/"bottom" and "r" the far side.
 */
import type { CharacterDef } from "../character-kit";

const QUARTER = Math.PI / 2;

const silent: CharacterDef = {
  scale: 0.29,
  view: "front",
  pose: ["die", 0.3],
  skip: ["shadow"],
  parts: {
    hips: { bone: "hip_cover", up: 90, slots: ["left cape"], cell: 24, rings: 3 },
    chest: { bone: "body_1", parent: "hips", up: 100, slots: ["torso copy", "neck top", "badge"], cell: 80, rings: 7 },
    head: { bone: "head", parent: "chest", slots: ["bottom hood", "hood top"], cell: 88, rings: 8 },
    skull: { bone: "head", parent: "head", slots: ["neck bottom", "head", "skull", "eye"], cell: 96, rings: 7 },
    hornR: { bone: "head", joint: "head_twist", parent: "head", slots: ["top horn"], cell: 56, card: true },
    hornL: { bone: "head", joint: "antler_b", parent: "head", slots: ["bottom horn"], cell: 48, card: true },
    braid: { bone: "hair1", parent: "head", up: 63, slots: ["hair"], cell: 80, rings: 7 },
    cape: { bone: "capeBase", parent: "chest", up: 97, slots: ["back arm cloak back", "back arm cloak", "right cape", "top arm cloak"], cell: 128, rings: 14 },
    lining: { bone: "capeBase", parent: "cape", up: 97, slots: ["cloak back"], cell: 60, card: true },
    apron: { bone: "crotch_cloth", parent: "hips", up: 102, slots: ["dress"], cell: 72, rings: 5 },
    upperArmR: { bone: "arm_upper_r", parent: "chest", slots: ["back arm"], cell: 28, rings: 4 },
    forearmR: { bone: "arm_lower_l", parent: "upperArmR", slots: ["top arm", "hand_l"], cell: 44, rings: 5 },
    upperArmL: { bone: "arm_upper_r", parent: "chest", slots: ["back arm"], cell: 28, rings: 4 },
    forearmL: { bone: "arm_lower_r", parent: "upperArmL", slots: ["back arm 2", "back hand"], cell: 40, rings: 5 },
    legR: { bone: "leg_upper_l", parent: "hips", slots: ["top leg"], cell: 88, rings: 7 },
    footR: { bone: "foot_l", parent: "legR", up: 137, slots: ["top foot"], cell: 28, rings: 4 },
    thighL: { bone: "leg_upper_r", parent: "hips", slots: ["bottom leg top"], cell: 44, rings: 4 },
    shinL: { bone: "leg_lower_r", parent: "thighL", slots: ["bottom leg bottom"], cell: 48, rings: 5 },
    footL: { bone: "foot_r", parent: "shinL", up: 24, slots: ["bottom foot"], cell: 28, rings: 4 },
    daggerR: { bone: "weapon_l", parent: "cape", slots: ["top dagger"], cell: 56, card: true },
    daggerL: { bone: "weapon_r", parent: "cape", slots: ["back dagger"], cell: 56, card: true },
  },
  drive: {
    legA: { legR: [0.85, 0.6], apron: [0.8, 0], cape: [-0.12, 0.12], braid: 0.15 },
    legB: { thighL: [0.85, 0.6], shinL: [0, 0.4], apron: [0.8, 0] },
    armShovel: { upperArmR: 1, forearmR: [0.25, 0] },
    armFree: { upperArmL: 1, forearmL: [0.25, 0] },
    lean: { chest: 1, cape: -0.6 },
  },
  shovel: { part: "forearmR", bone: "weapon_l" },
  custom: (rig) => {
    rig.parts.lining.scale.z = 0.55;
  },
  handSet: {
    thick: { hips: 1.3, chest: 0.65, head: 0.75, skull: 0.75, cape: 0.5, apron: 0.15, footR: 0.6, footL: 0.6 },
    place: {
      chest: { at: [0, -2, 0] },
      head: { at: [-15, 210, 0], turn: [0, -QUARTER, 0] },
      skull: { at: [0, 0, 20] },
      hornR: { depth: -25, turn: [0, 0.45, 0] },
      hornL: { depth: 25, turn: [0, -0.45, 0] },
      braid: { at: [0, 10, -78], turn: [0.36, 0, 0] },
      cape: { at: [-220, 175, 0], depth: 250, turn: [0, 0, 0.245] },
      lining: { depth: -57, turn: [0, 0, -0.05] },
      apron: { at: [-40, 10, 0] },
      upperArmR: { at: [-12, 125, -92] },
      upperArmL: { at: [-12, 125, 92] },
      forearmR: { at: [0, -157, 0] },
      legR: { at: [0, -8, -40] },
      thighL: { at: [0, -8, 40] },
      footR: { turn: [0, QUARTER, 0] },
      footL: { turn: [0, -QUARTER, 0] },
      daggerR: { at: [576, -270, -55], depth: -500, turn: [-0.75, 0, 0] },
      daggerL: { at: [576, -270, 55], depth: -500, turn: [0.75, 0, 0] },
    },
  },
};

export default silent;
