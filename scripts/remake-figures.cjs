// Remakes Leena's six exercise figures in the move lab, through its page, as a person would (docs/LEENA_SKELETON.md,
// PR B: "the real test: remake today's six figures in it"). Each move is saved from the lab's own Save and written to
// lib/pose/library/<name>.json. Run against a dev server:
//   npx next dev -p 3123   then   node scripts/remake-figures.cjs [http://localhost:3123] [out dir]
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const base = process.argv[2] || "http://localhost:3123";
const outDir = process.argv[3] || path.join(__dirname, "..", "lib", "pose", "library");

// Each move: its file, name, posture, planted feet, and key poses as [time s, { "Group: Label": value }, reset?].
// A key starts as a copy of the key before it; `reset` starts it from the posture's rest instead.
const L = {
  rFlex: "Right arm: Shoulder forward (−back)", rAbd: "Right arm: Shoulder out (−across)", rElbow: "Right arm: Elbow bend",
  lFlex: "Left arm: Shoulder forward (−back)", lAbd: "Left arm: Shoulder out (−across)", lElbow: "Left arm: Elbow bend",
  rKnee: "Right leg: Knee bend", rHip: "Right leg: Hip forward (−back)", lean: "Trunk and head: Trunk lean forward", side: "Trunk and head: Side bend (right +)",
  rER: "Right arm: Rotation out (−in)", lER: "Left arm: Rotation out (−in)",
  rLegOut: "Right leg: Hip out (−across)", lLegOut: "Left leg: Hip out (−across)",
  rHipER: "Right leg: Hip rotation out (−in)", turn: "Trunk and head: Trunk turn (right +)", curl: "Trunk and head: Spine curl forward (−arch back)", lFlex2: "Left arm: Shoulder forward (−back)",
  hipsY: "Hips (whole body): Hips up (−) / down (+)", hipsZ: "Hips (whole body): Hips forward (+) / back (−)", hipsX: "Hips (whole body): Hips to the right (+)",
};
const MOVES = [
  { file: "arm-raise-forward", name: "Arm raise forward", posture: "standing", keys: [
    [1.5, { [L.rFlex]: 150 }], [3.5, {}], [5.0, {}, true]] },
  { file: "arm-out-to-side", name: "Arm out to the side", posture: "standing", keys: [
    [1.5, { [L.rAbd]: 150 }], [3.5, {}], [5.0, {}, true]] },
  { file: "seated-knee-extension", name: "Seated knee extension", posture: "seated", keys: [
    [1.5, { [L.rKnee]: 0 }], [3.5, {}], [5.0, {}, true]] },
  { file: "sit-to-stand", name: "Sit to stand", posture: "seated", plant: true, keys: [
    [1.0, { [L.hipsY]: -0.38, [L.hipsZ]: 0.38, [L.lean]: 35, [L.rFlex]: 20, [L.rElbow]: 20, [L.lFlex]: 20, [L.lElbow]: 20 }],
    [2.0, { [L.hipsY]: -0.75, [L.hipsZ]: 0.75, [L.lean]: 0, [L.rFlex]: 12, [L.rElbow]: 0, [L.lFlex]: 12, [L.lElbow]: 0 }],
    [3.5, {}],
    [4.5, { [L.hipsY]: -0.38, [L.hipsZ]: 0.38, [L.lean]: 35, [L.rFlex]: 20, [L.rElbow]: 20, [L.lFlex]: 20, [L.lElbow]: 20 }],
    [5.5, {}, true]] },
  { file: "side-bend-right", name: "Side bend to the right", posture: "standing", keys: [
    // v0.163.0: a deeper lean, the hips shifting out the other way (the legs angled so the feet stay put), the reaching
    // arm arcing over the head, the other hand sliding down the leg.
    [2.0, { [L.side]: 28, [L.lAbd]: 175, [L.lElbow]: 50, [L.rAbd]: 48, [L.hipsX]: -0.1, [L.rLegOut]: 4, [L.lLegOut]: -4 }], [4.0, {}], [6.0, {}, true]] },
  { file: "bicep-curl", name: "Bicep curl", posture: "standing", keys: [
    [1.5, { [L.rElbow]: 130 }], [3.5, {}], [5.0, {}, true]] },
  // E: the standing knee raise (v0.162.0): the thigh up to level, the knee bent under it, the arms by the sides.
  { file: "knee-raise", name: "Knee raise", posture: "standing", keys: [
    [1.5, { [L.rHip]: 90, [L.rKnee]: 90, [L.rAbd]: 12, [L.lAbd]: 12 }], [3.5, {}], [5.0, {}, true]] },
  // v0.165.0 (the owner's picture): the standing cross-body knee raise, hands behind the head: the hands up first, then
  // the right knee up and across (the hip turned out a little so the foot hangs by the other knee), the trunk turning and
  // crunching toward it; the knee down, then the arms.
  { file: "cross-knee-raise", name: "Cross-body knee raise, hands behind the head", posture: "standing", keys: [
    [1.0, { [L.rAbd]: 125, [L.rER]: 90, [L.rElbow]: 140, [L.rFlex]: 10, [L.lAbd]: 125, [L.lER]: 90, [L.lElbow]: 140, [L.lFlex]: 10 }],
    [2.2, { [L.rHip]: 100, [L.rKnee]: 110, [L.rLegOut]: -20, [L.rHipER]: 10, [L.turn]: 15, [L.side]: 8, [L.lean]: 8 }],
    [3.7, {}],
    [4.7, { [L.rHip]: 0, [L.rKnee]: 0, [L.rLegOut]: 0, [L.rHipER]: 0, [L.turn]: 0, [L.side]: 0, [L.lean]: 0 }],
    [5.7, {}, true]] },
  // v0.165.0 (the owner: "is Leena able to move [the elbow] towards the [knee] as it is lifted up?"): the standing
  // elbow-to-knee crunch: hands behind the head, then the right knee up as the spine curls, turns and bends to bring the
  // left elbow (brought forward) down onto it; found by searching her limits for the closest touch with only a
  // little side bend (9 cm apart at the joints, the drawn elbow and knee all but meeting; more side bend reached 7.6 cm
  // but, facing the camera, she folded over sideways).
  { file: "elbow-to-knee", name: "Standing elbow to knee", posture: "standing", keys: [
    [1.0, { [L.rAbd]: 125, [L.rER]: 90, [L.rElbow]: 140, [L.rFlex]: 10, [L.lAbd]: 125, [L.lER]: 90, [L.lElbow]: 140, [L.lFlex]: 10 }],
    [2.2, { [L.rHip]: 110, [L.rKnee]: 110, [L.rLegOut]: -5, [L.rHipER]: 10, [L.curl]: 50, [L.turn]: 40, [L.side]: 10, [L.lean]: 10,
      [L.lFlex]: 90, [L.lAbd]: 0, [L.lER]: 0, [L.lElbow]: 145 }],
    [3.5, {}],
    [4.5, { [L.rHip]: 0, [L.rKnee]: 0, [L.rLegOut]: 0, [L.rHipER]: 0, [L.curl]: 0, [L.turn]: 0, [L.side]: 0, [L.lean]: 0,
      [L.lFlex]: 10, [L.lAbd]: 125, [L.lER]: 90, [L.lElbow]: 140 }],
    [5.5, {}, true]] },
  // Leena's own gestures (PR D). lib/pose/gesturePose.ts says which keys each gesture's timing blends between.
  { file: "gesture-wave", name: "Wave", posture: "standing", keys: [
    [0.5, { [L.rAbd]: 105, [L.rFlex]: 10, [L.rER]: 90, [L.rElbow]: 43 }], [1.0, { [L.rElbow]: 87 }], [1.5, { [L.rElbow]: 43 }], [2.2, {}, true]] },
  { file: "gesture-point", name: "Point at the picture", posture: "standing", keys: [
    [0.4, { [L.rAbd]: 88, [L.rFlex]: 10, [L.rER]: 90, [L.rElbow]: 10 }], [2.2, {}], [2.6, {}, true]] },
  { file: "gesture-cheer", name: "Cheer: clap, then arms up", posture: "standing", keys: [
    [0.4, { [L.rFlex]: 37, [L.rAbd]: 12, [L.rElbow]: 100, [L.rER]: -15, [L.lFlex]: 37, [L.lAbd]: 12, [L.lElbow]: 100, [L.lER]: -15 }],
    [0.8, { [L.rER]: -50, [L.lER]: -50 }],
    [1.6, { [L.rFlex]: 0, [L.rAbd]: 150, [L.rElbow]: 0, [L.rER]: 0, [L.lFlex]: 0, [L.lAbd]: 150, [L.lElbow]: 0, [L.lER]: 0 }],
    [2.6, {}, true]] },
  { file: "gesture-talk", name: "Talking hands", posture: "standing", keys: [
    [1.0, { [L.rFlex]: 15, [L.rAbd]: 9, [L.rElbow]: 90, [L.rER]: 13, [L.lFlex]: 15, [L.lAbd]: 9, [L.lElbow]: 90, [L.lER]: 13 }],
    [2.0, { [L.rFlex]: 29, [L.rElbow]: 126, [L.rER]: 37, [L.lFlex]: 29, [L.lElbow]: 126, [L.lER]: 37 }],
    [3.0, {}, true]] },
];

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 1400 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`${base}/dev/move-lab`);
  await page.waitForSelector("[data-testid=move-lab]");
  const setRange = (label, v) => page.getByLabel(label, { exact: true }).evaluate((el, val) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, String(val));
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, v);
  const openGroup = async (g) => {
    const b = page.getByRole("button", { name: new RegExp(`^[▸▾] ${g.replace(/[()]/g, "\\$&")}$`) });
    if ((await b.getAttribute("aria-expanded")) !== "true") await b.click();
  };
  fs.mkdirSync(outDir, { recursive: true });
  for (const m of MOVES) {
    await page.getByRole("button", { name: m.posture === "seated" ? "New seated" : "New standing" }).click();
    await page.getByLabel("Move name").fill(m.name);
    const plant = page.getByLabel(/Feet stay planted/);
    if ((await plant.isChecked()) !== !!m.plant) await plant.click();
    for (const [at, set, reset] of m.keys) {
      await page.getByRole("button", { name: "+ Add key after" }).click();
      if (reset) await page.getByRole("button", { name: "Reset pose" }).click();
      await page.getByLabel("Key time (seconds)").fill(String(at));
      for (const [label, v] of Object.entries(set)) { await openGroup(label.split(":")[0]); await setRange(label, v); }
    }
    await page.getByRole("button", { name: "Save (JSON)" }).click();
    const json = await page.getByLabel("Move JSON").inputValue();
    const keys = JSON.parse(json).keys.length;
    if (keys !== m.keys.length + 1) { console.error(`FAIL: ${m.name} has ${keys} keys`); process.exit(1); }
    fs.writeFileSync(path.join(outDir, `${m.file}.json`), json + "\n");
    console.log(`made: ${m.name} (${keys} keys) -> ${m.file}.json`);
  }
  if (errors.length) { console.error("page errors:", errors); process.exit(1); }
  await browser.close();
})();
