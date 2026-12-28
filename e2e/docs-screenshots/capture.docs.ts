// Builds the AI tutor example from the backend's demo_replies.json in the
// fresh workspace auth.setup.ts made, runs everything, then saves one PNG per
// docs picture listed in shots.ts.
//
// Run with DOCS_SCREENSHOTS_OUT=<folder> npm run docs:screenshots.
import fs from "node:fs";
import path from "node:path";
import { test, expect } from "../fixtures";
import { CANONICAL_HOST } from "../../src/lib/site";
import { api, loadDemo, seed } from "./seed";
import { shots } from "./shots";

const OUT = process.env.DOCS_SCREENSHOTS_OUT;

test("docs screenshots", async ({ page, browser, request, baseURL }) => {
  if (!OUT) throw new Error("Set DOCS_SCREENSHOTS_OUT to the folder the PNGs go in.");
  test.setTimeout(20 * 60_000);
  fs.mkdirSync(OUT, { recursive: true });

  const demo = loadDemo();
  const seeded = await seed(request, demo);

  // Pages open under the example's workspace by id: the account has a second
  // workspace, so letting the app pick one could land on the wrong one.
  const workspace = seeded.workspaceId;

  // New pages take the project's options, sign-in included, so clear it.
  const signedOut = await browser.newPage({ storageState: { cookies: [], origins: [] } });
  // The labeller's first-visit intro would otherwise cover every picture of the job.
  await signedOut.addInitScript(() => {
    // The flag is per job and the jobs are made during this run, so answer for all.
    const read = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      return key.startsWith("calibrate:onboarding:v1:labelling-job:")
        ? "skipped"
        : read.call(this, key);
    };
  });

  const apiOrigin = new URL(process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:8000").origin;
  // Every shot is tried, so one run names all the broken ones.
  const failed: string[] = [];
  const call = <T>(urlPath: string, body?: unknown, method?: string) =>
    api<T>(request, urlPath, body, method);
  // DOCS_SCREENSHOTS_ONLY=<file>,<file> takes only those shots.
  const only = process.env.DOCS_SCREENSHOTS_ONLY?.split(",").filter(Boolean);
  for (const shot of shots(demo, seeded, call).filter((s) => !only || only.includes(s.file))) {
    const p = shot.signedOut ? signedOut : page;
    try {
      await p.goto(shot.signedOut ? shot.path : `/${workspace}${shot.path}`);
      if (shot.action) await shot.action(p);
      await expect(shot.waitFor(p)).toBeVisible({ timeout: 30_000 });
      // Let fetched data and fonts settle after the awaited element appears.
      await p.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
      // Move the pointer off any button so no hover tooltip shows.
      if (!shot.keepPointer) await p.mouse.move(720, 899);
      // The dev server's own badge is not part of the app.
      await p.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
      // Show the app's public addresses in place of this machine's.
      await p.evaluate(swapLocalAddresses, [new URL(baseURL!).origin, apiOrigin, CANONICAL_HOST]);
      await p.screenshot({ path: path.join(OUT, `${shot.file}.png`), animations: "disabled", clip: shot.clip });
    } catch (err) {
      failed.push(`${shot.file}: ${String(err).split("\n")[0]}`);
      await p.screenshot({ path: test.info().outputPath(`${shot.file}.png`) }).catch(() => {});
    }
    // Close any dialog the shot opened so the next page opens cleanly.
    await p.keyboard.press("Escape");
    // Faked answers belong to the one shot that set them up.
    await p.unrouteAll({ behavior: "ignoreErrors" });
  }
  expect(failed, "these shots did not show what they wait for").toEqual([]);
});

/** Swaps this machine's addresses for the app's public ones in text and boxes. */
function swapLocalAddresses([appOrigin, apiOrigin, publicHost]: string[]) {
  const swap = (s: string) =>
    s.split(appOrigin).join(`https://${publicHost}`).split(apiOrigin).join(`https://api.${publicHost}`);
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (n.nodeValue?.includes("localhost")) n.nodeValue = swap(n.nodeValue);
  }
  document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea").forEach((el) => {
    if (el.value.includes("localhost")) el.value = swap(el.value);
  });
}
