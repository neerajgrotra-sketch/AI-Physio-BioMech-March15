// The move lab in a real browser (docs/LEENA_SKELETON.md, PR B): make a move, play it, save it, reload the page
// (the draft is kept), load it back. Run against a dev server:
//   npx next dev -p 3123   then   node scripts/move-lab-check.cjs [http://localhost:3123] [screenshot.png]
// Uses the pre-installed Playwright. Exits 1 on the first failed check.
const { chromium } = require("playwright");

const base = process.argv[2] || "http://localhost:3123";
const shot = process.argv[3];

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 1100 }, acceptDownloads: true });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  const fail = async (m) => { console.error("FAIL:", m); await browser.close(); process.exit(1); };
  const ok = (m) => console.log("ok:", m);
  // What the canvas shows, as a fingerprint, to see the figure change.
  // A slider set as a person dragging it would (the browser keeps it inside min..max).
  const setRange = (loc, v) => loc.evaluate((el, val) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, String(val));
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, v);
  const pixels = () => page.$eval("[data-testid=move-lab-canvas]", (c) => c.toDataURL());

  await page.goto(`${base}/dev/move-lab`);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector("[data-testid=move-lab]");
  ok("the lab opens");

  await page.getByRole("button", { name: "New standing" }).click();
  await page.getByLabel("Move name").fill("Test curl");
  const rest = await pixels();

  // Key 2: the right elbow bent.
  await page.getByRole("button", { name: "+ Add key after" }).click();
  const keys = page.locator("[data-testid=move-lab-keys] button");
  if ((await keys.count()) !== 2) await fail("adding a key should give two keys");
  const elbow = page.getByLabel("Right arm: Elbow bend");
  await setRange(elbow, 120);
  if ((await pixels()) === rest) await fail("moving the elbow slider should change the figure");
  ok("a slider moves the figure");

  // The slider can't go past normal range.
  await setRange(elbow, 400);
  const shown = await page.locator("label", { hasText: "Elbow bend" }).locator("b").innerText();
  if (shown !== "145°") await fail(`the elbow should stop at 145°, shows ${shown}`);
  ok("normal range holds");
  await setRange(elbow, 120);

  // Key 3: back to straight.
  await page.getByRole("button", { name: "+ Add key after" }).click();
  await setRange(page.getByLabel("Right arm: Elbow bend"), 0);
  if ((await keys.count()) !== 3) await fail("three keys expected");
  if (!(await page.getByText("Key poses · 2.0 s").isVisible())) await fail("the move should be 2.0 s long");
  ok("three key poses, 2.0 s");

  // Turning changes the view.
  const before = await pixels();
  await page.getByRole("button", { name: "Side on" }).click();
  if ((await pixels()) === before) await fail("turning should change the view");
  ok("the turn works");

  // Play: the figure moves on its own.
  await page.getByRole("button", { name: "▶ Play" }).click();
  await page.waitForTimeout(300);
  const a = await pixels();
  await page.waitForTimeout(500);
  const b = await pixels();
  if (a === b) await fail("playing should animate the figure");
  if (shot) await page.screenshot({ path: shot, fullPage: true });
  await page.getByRole("button", { name: "■ Stop" }).click();
  ok("Play animates");

  // Save: a download, and the JSON in the box.
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save (JSON)" }).click()]);
  if (dl.suggestedFilename() !== "test-curl.json") await fail(`download name ${dl.suggestedFilename()}`);
  const saved = await page.getByLabel("Move JSON").inputValue();
  const j = JSON.parse(saved);
  if (j.keys.length !== 3 || j.keys[1].pose.r.elbowFlex !== 120) await fail("the saved move should hold the three keys");
  ok("Save downloads the move");

  // The draft survives a reload.
  await page.reload();
  await page.waitForSelector("[data-testid=move-lab]");
  if ((await page.getByLabel("Move name").inputValue()) !== "Test curl") await fail("the draft should be kept after a reload");
  if ((await keys.count()) !== 3) await fail("the draft's keys should be kept");
  ok("the draft is kept");

  // Load: a new move, then the saved one pasted back.
  await page.getByRole("button", { name: "New seated" }).click();
  if ((await keys.count()) !== 1) await fail("a new move has one key");
  await page.getByLabel("Move JSON").fill(saved);
  await page.getByRole("button", { name: "Load from the box" }).click();
  if ((await keys.count()) !== 3) await fail("loading should bring back three keys");
  await page.getByLabel("Move JSON").fill("{ not json");
  await page.getByRole("button", { name: "Load from the box" }).click();
  if (!(await page.getByRole("status").innerText()).includes("valid JSON")) await fail("a bad paste should say why");
  ok("Load works, and a bad paste says why");

  if (errors.length) await fail(`page errors: ${errors.join("; ")}`);
  console.log("All move lab checks passed.");
  await browser.close();
})();
