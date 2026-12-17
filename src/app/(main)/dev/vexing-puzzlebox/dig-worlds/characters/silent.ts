/**
 * Silent for the dig world. Her head and feet are drawn in profile, facing right, but everything between them
 * is a three-quarter front: both shoulders show, the sash crosses the chest and the cloak opens toward the
 * viewer. So she is read as a "front" character, and only the head and the feet are turned a quarter.
 * She is read 0.3 s into "die": for a few frames there she stands upright with her arms down, so the cloak
 * hangs folded (the setup pose is the combat stance, which spreads it like wings), both daggers still show
 * (relaxed_loop, the other upright pose, hides them) and every slot wears its base region. The pose throws
 * her head back, which the head's own frame undoes, and narrows her eye to a line, which stays.
 * In this skeleton "top" and the "l" bones name the near side (her right), "back"/"bottom" and "r" the far side.
 */
import type { CharacterDef } from "../character-kit";

const QUARTER = Math.PI / 2;

const silent: CharacterDef = {
  scale: 0.29,
  view: "front",
  pose: ["die", 0.3],
  // Everything else that shows at that frame is in a part below; the kit warns about any slot left over.
  skip: ["shadow"],
  parts: {
    // The root is the flap of tunic at her hip, drawn about its own bone so it sits between the thighs: a lump
    // the apron and the legs hide, there for the legs and the chest to hang on.
    hips: { bone: "hip_cover", up: 90, slots: ["left cape"], cell: 24, rings: 3 },
    // Tunic, sash and cowl. The pose leans her back: `up` stands the trunk straight.
    chest: { bone: "body_1", parent: "hips", up: 100, slots: ["torso copy", "neck top", "badge"], cell: 80, rings: 8 },
    // The hood is a shell of its own. With its far rim every row reaches across the face, so the loft closes
    // around the sides and the back of the head; the rim's dark inside is what shows in the opening.
    head: { bone: "head", parent: "chest", slots: ["bottom hood", "hood top"], cell: 88, rings: 8 },
    // Skull, face and throat are a second loft in that opening. The head reads first from above: these two
    // cells are the sharpest on the sheet.
    skull: { bone: "head", parent: "head", slots: ["neck bottom", "head", "skull", "eye"], cell: 96, rings: 7 },
    // The antlers are thin and forked: cutouts. Drawn along the head's bone, they keep the angle the head gives them.
    hornR: { bone: "head", joint: "head_twist", parent: "head", slots: ["top horn"], cell: 56, card: true },
    hornL: { bone: "head", joint: "antler_b", parent: "head", slots: ["bottom horn"], cell: 48, card: true },
    // The pose swings the braid out behind her: `up` is its chord, so it hangs.
    braid: { bone: "hair1", parent: "head", up: 63, slots: ["hair"], cell: 80, rings: 8 },
    // The cloak is one shell: both arm drapes, the sliver of lining behind the far arm and the tunic's long
    // skirt. `up` lays its rings along the line of the shoulders, which the pose slants: rings square to the
    // cloak's length would step from one shoulder to the other and fill the notch between its two tails. A turn
    // below stands it up again.
    cloak: { bone: "capeBase", parent: "chest", up: 76, slots: ["back arm cloak back", "back arm cloak", "right cape", "top arm cloak"], cell: 128, rings: 13 },
    // Its lining, which the sprite shows from the front between the drapes: a dark cutout inside the opening.
    lining: { bone: "capeBase", parent: "cloak", up: 76, slots: ["cloak back"], cell: 60, card: true },
    // The apron hangs from the waist in front of the legs; `up` is its length.
    apron: { bone: "crotch_cloth", parent: "hips", up: 102, slots: ["dress"], cell: 72, rings: 5 },
    // The near upper arm is under the cloak in every pose and has no slot. The far one is drawn twice, and the
    // near forearm hangs on the copy: both arms can then swing clear of a cloak that stays where it is.
    upperArmR: { bone: "arm_upper_r", parent: "chest", slots: ["back arm"], cell: 28, rings: 4 },
    forearmR: { bone: "arm_lower_l", parent: "upperArmR", slots: ["top arm", "hand_l"], cell: 44, rings: 5 },
    upperArmL: { bone: "arm_upper_r", parent: "chest", slots: ["back arm"], cell: 28, rings: 4 },
    forearmL: { bone: "arm_lower_r", parent: "upperArmL", slots: ["back arm 2", "back hand"], cell: 40, rings: 5 },
    // The near leg is one mesh without a knee: it swings from the hip as a whole.
    legR: { bone: "leg_upper_l", parent: "hips", slots: ["top leg"], cell: 88, rings: 7 },
    // `up` of a foot is its instep. The near foot is drawn pointing left, the far one right.
    footR: { bone: "foot_l", parent: "legR", up: 137, slots: ["top foot"], cell: 28, rings: 4 },
    thighL: { bone: "leg_upper_r", parent: "hips", slots: ["bottom leg top"], cell: 44, rings: 4 },
    shinL: { bone: "leg_lower_r", parent: "thighL", slots: ["bottom leg bottom"], cell: 48, rings: 5 },
    footL: { bone: "foot_r", parent: "shinL", up: 24, slots: ["bottom foot"], cell: 28, rings: 4 },
    // A cutout keeps the wavy blades. They ride the cloak, hilt up as their bones hang them.
    daggerR: { bone: "weapon_l", parent: "cloak", slots: ["top dagger"], cell: 56, card: true },
    daggerL: { bone: "weapon_r", parent: "cloak", slots: ["back dagger"], cell: 56, card: true },
  },
  drive: {
    // A step reaches a little further forward than back, and the far knee bends less than the table asks:
    // the cloak trails right behind the heels. The apron rides the leading thigh and the braid sways with the
    // step. The cloak's two shares have opposite signs, so it kicks back with a stride either way.
    legA: { legR: [0.85, 0.75], apron: [0.8, 0], cloak: [-0.12, 0.12], braid: 0.15 },
    legB: { thighL: [0.85, 0.75], shinL: [0, 0.3], apron: [0.8, 0] },
    armShovel: { upperArmR: 1, forearmR: [0.25, 0] },
    armFree: { upperArmL: 1, forearmL: [0.25, 0] },
    // The cloak hangs from shoulders the lean carries, and gives most of the lean back: its hem stays behind the legs.
    lean: { chest: 1, cloak: -0.6 },
  },
  // The near hand: weapon_l is where it holds its dagger, so that is the grip.
  shovel: { part: "forearmR", bone: "weapon_l" },
  // The lining is the cloak's whole back seen from inside, but it shows only through the opening: squeezed to
  // the width the drapes leave between them.
  custom: (rig) => {
    rig.parts.lining.scale.z = 0.55;
  },
  // Set by eye; the sprite shows none of this.
  handSet: {
    // Depth over width. Hood and skull are profiles turned front, so theirs is the width of the head. The cloak
    // is half as deep as it is wide, the apron a sheet, and the hip flap is fattened to reach the apron.
    thick: { hips: 1.3, chest: 0.65, head: 0.75, skull: 0.75, cloak: 0.5, apron: 0.15, footR: 0.6, footL: 0.6 },
    // Places are [depth (front is negative), up, across (her left is positive)] in the parent's frame.
    place: {
      chest: { at: [0, -2, 0] },
      // The quarter turns face the profile parts front: the head with all it carries, and each foot.
      head: { at: [-15, 210, 0], turn: [0, -QUARTER, 0] },
      // The mask sits a little forward of where the profile has it, clear of the hood's sides.
      skull: { at: [0, 0, 20] },
      // One antler to either side of the head, splayed so they show from the front and the back too.
      hornR: { depth: -25, turn: [0, 0.45, 0] },
      hornL: { depth: 25, turn: [0, -0.45, 0] },
      // The braid leaves the hood at the nape and lies back along the cloak.
      braid: { at: [0, 10, -78], turn: [0.36, 0, 0] },
      // The cloak hangs from above the shoulders, so its hem clears the ground a stride lowers her to, and
      // slants back to trail behind the heels. Its first turn undoes the tilt of its rings.
      // A `depth` whose amount is taken back out of `at` moves a part in the reference pose only: there the
      // cloak stands behind the body and the apron and the near dagger in front, the way the sprite layers them.
      cloak: { at: [30 - 250, 175, 0], depth: 250, turn: [0.367, 0, 0.245] },
      // Just in front of the cloak's face, and a little steeper, since the cloak deepens toward the hem.
      lining: { depth: -57, turn: [0, 0, -0.05] },
      apron: { at: [-40 + 60, 10, 0], depth: -60 },
      upperArmR: { at: [-12, 125, -92] },
      upperArmL: { at: [-12, 125, 92] },
      // The copy's elbow: the length of the upper arm below its shoulder.
      forearmR: { at: [0, -157, 0] },
      legR: { at: [0, -8, -40] },
      thighL: { at: [0, -8, 40] },
      footR: { turn: [0, QUARTER, 0] },
      footL: { turn: [0, -QUARTER, 0] },
      // The daggers leave her hands and cross on the back of the cloak, below the braid. Places and turns are
      // in the cloak's tilted frame.
      daggerR: { at: [76 + 500, -272, 45], depth: -500, turn: [-1.117, 0, 0] },
      daggerL: { at: [76, -232, 148], turn: [0.383, 0, 0] },
    },
  },
};

export default silent;
