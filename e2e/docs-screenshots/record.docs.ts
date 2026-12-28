// Records the docs videos: one per docs page, plus short clips for sections
// where watching it happen explains more than a picture. Uses the same example
// data as the screenshots (seed.ts), then writes one MP4 per video and a
// manifest.json to DOCS_VIDEOS_OUT. Needs ffmpeg.
//
// Pictures a video takes on its way (the Quickstart's) go to
// DOCS_VIDEO_SHOTS_OUT, docs-quickstart-shots by default.
//
// Run with npm run docs:videos. DOCS_VIDEOS_ONLY=<file>,<file> records only
// those videos; DOCS_VIDEOS_SEEDED=<file.json> keeps the example data's ids in
// that file so a second run against the same backend skips seeding.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import { test } from "../fixtures";
import { CANONICAL_HOST } from "../../src/lib/site";
import { STORAGE_STATE } from "../storage-state";
import { api, loadDemo, seed, type Seeded } from "./seed";
import { videos, type Recorder } from "./videos";

const OUT = process.env.DOCS_VIDEOS_OUT;
/** Where the pictures a video takes on its way go. */
const SHOTS_OUT = path.resolve(process.env.DOCS_VIDEO_SHOTS_OUT ?? "docs-quickstart-shots");
const ONLY = process.env.DOCS_VIDEOS_ONLY?.split(",").filter(Boolean);
const SEEDED = process.env.DOCS_VIDEOS_SEEDED;
/** Pages that are not inside a workspace. */
const PUBLIC = /^\/(public|annotate-job|invite|login|signup|forgot-password|reset-password|learn)\b/;
const LAPTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

/**
 * Runs in every recorded page: hides the dev server's badge, draws a pointer
 * (videos show none), and shows the app's public addresses in place of this
 * machine's, so no local address appears on screen.
 */
function pageSetup([appOrigin, apiOrigin, publicHost]: string[]) {
  const swap = (s: string) =>
    s
      .split(appOrigin)
      .join(`https://${publicHost}`)
      .split(apiOrigin)
      .join(`https://api.${publicHost}`);
  const scrub = () => {
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (n.nodeValue?.includes("localhost")) n.nodeValue = swap(n.nodeValue);
    }
    document
      .querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")
      .forEach((el) => {
        if (el.value.includes("localhost")) el.value = swap(el.value);
      });
  };
  document.addEventListener("DOMContentLoaded", () => {
    const style = document.createElement("style");
    style.textContent = `nextjs-portal{display:none!important}
#rec-pointer{position:fixed;z-index:2147483647;width:22px;height:22px;margin:-3px 0 0 -4px;pointer-events:none;transition:transform .12s}
#rec-pointer.down{transform:scale(.8)}
.rec-ring{position:fixed;z-index:2147483646;width:36px;height:36px;margin:-18px 0 0 -18px;border-radius:50%;border:3px solid #ec4899;pointer-events:none;animation:rec-ring .5s ease-out forwards}
@keyframes rec-ring{from{opacity:1;transform:scale(.4)}to{opacity:0;transform:scale(1.4)}}`;
    document.head.appendChild(style);
    const pointer = document.createElement("div");
    pointer.id = "rec-pointer";
    pointer.innerHTML =
      '<svg width="22" height="22" viewBox="0 0 22 22"><path d="M3 2l15 9-6.5 1.5L8 19z" fill="#111827" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>';
    pointer.style.left = "-40px";
    document.body.appendChild(pointer);
    const at = (e: MouseEvent | TouchEvent) =>
      "touches" in e ? e.touches[0] ?? e.changedTouches[0] : e;
    const move = (e: MouseEvent | TouchEvent) => {
      const p = at(e);
      pointer.style.left = `${p.clientX}px`;
      pointer.style.top = `${p.clientY}px`;
    };
    const down = (e: MouseEvent | TouchEvent) => {
      move(e);
      const p = at(e);
      pointer.classList.add("down");
      const ring = document.createElement("div");
      ring.className = "rec-ring";
      ring.style.left = `${p.clientX}px`;
      ring.style.top = `${p.clientY}px`;
      document.body.appendChild(ring);
      setTimeout(() => ring.remove(), 600);
    };
    document.addEventListener("mousemove", move, true);
    document.addEventListener("mousedown", down, true);
    document.addEventListener("touchstart", down, true);
    document.addEventListener("mouseup", () => pointer.classList.remove("down"), true);
    document.addEventListener("touchend", () => pointer.classList.remove("down"), true);
    scrub();
    setInterval(scrub, 150);
  });
}

/**
 * Writes the caption bar near the top of the page; an empty text hides it.
 * On a phone it sits below the app's own top bar, which the videos explain.
 */
function showCaption([text, top]: [string, number]) {
  let bar = document.getElementById("rec-caption");
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "rec-caption";
    bar.style.cssText =
      `position:fixed;left:50%;top:${top}px;transform:translateX(-50%);z-index:2147483647;background:#111827;color:#fff;font:600 17px/1.35 system-ui,sans-serif;padding:10px 18px;border-radius:10px;width:max-content;max-width:min(860px,94vw);text-align:center;pointer-events:none;box-shadow:0 6px 20px rgba(0,0,0,.35)`;
    document.body.appendChild(bar);
  }
  bar.textContent = text;
  bar.style.display = text ? "block" : "none";
}

function seconds(file: string): number {
  const out = execFileSync("ffprobe", [
    "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file,
  ]);
  return Math.round(Number(out.toString().trim()) * 10) / 10;
}

test("docs videos", async ({ page, browser, request, baseURL }) => {
  test.skip(!OUT, "Set DOCS_VIDEOS_OUT to the folder the videos go in.");
  test.setTimeout(150 * 60_000);
  const out = path.resolve(OUT!);
  const raw = path.join(out, "raw");
  fs.mkdirSync(raw, { recursive: true });

  const demo = loadDemo();
  let seeded: Seeded;
  if (SEEDED && fs.existsSync(SEEDED)) {
    seeded = JSON.parse(fs.readFileSync(SEEDED, "utf8"));
  } else {
    seeded = await seed(request, demo);
    if (SEEDED) fs.writeFileSync(SEEDED, JSON.stringify(seeded));
  }
  const call = <T>(urlPath: string, body?: unknown, method?: string) =>
    api<T>(request, urlPath, body, method);
  const list = videos(demo, seeded, call).filter(
    (v, _, all) =>
      !ONLY ||
      ONLY.includes(v.file) ||
      all.some((w) => w.needs === v.file && ONLY.includes(w.file)),
  );
  const ws = (urlPath: string) => `/${seeded.workspaceId}${urlPath}`;

  // The dev server builds each page the first time it is opened; open every
  // page once first so no video shows a page building for seconds.
  for (const urlPath of new Set(list.flatMap((v) => v.warm ?? []))) {
    await page.goto(PUBLIC.test(urlPath) ? urlPath : ws(urlPath)).catch(() => {});
    await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
  }

  const apiOrigin = new URL(
    process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:8000",
  ).origin;
  const manifestPath = path.join(out, "manifest.json");
  const manifest: Record<string, unknown>[] = fs.existsSync(manifestPath)
    ? JSON.parse(fs.readFileSync(manifestPath, "utf8"))
    : [];
  const failed: string[] = [];

  for (const v of list) {
    const size = v.phone ? PHONE : LAPTOP;
    const context = await browser.newContext({
      viewport: size,
      ...(v.phone ? { isMobile: true, hasTouch: true } : {}),
      storageState: v.signedOut ? { cookies: [], origins: [] } : STORAGE_STATE,
      recordVideo: { dir: raw, size },
      colorScheme: "light",
    });
    context.setDefaultTimeout(15_000);
    await context.addInitScript(pageSetup, [new URL(baseURL!).origin, apiOrigin, CANONICAL_HOST]);
    // A labeller's first visit opens on an intro; only the videos about it show it.
    if (!v.showIntro) {
      await context.addInitScript(() => {
        const read = Storage.prototype.getItem;
        Storage.prototype.getItem = function (key: string) {
          return key.startsWith("calibrate:onboarding:v1:labelling-job:")
            ? "skipped"
            : read.call(this, key);
        };
      });
    }
    const started = Date.now();
    let firstCaption = 0;
    let caption = "";
    const captionTop = v.phone ? 64 : 10;
    const p: Page = await context.newPage();
    const rec: Recorder = {
      page: p,
      ws,
      async go(urlPath) {
        const inWorkspace = urlPath.startsWith("/") && !v.signedOut && !PUBLIC.test(urlPath);
        await p.goto(inWorkspace ? ws(urlPath) : urlPath, { waitUntil: "domcontentloaded" });
        await p.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
        if (caption) await p.evaluate(showCaption, [caption, captionTop] as [string, number]);
      },
      async say(text, ms = 2600) {
        caption = text;
        await p.evaluate(showCaption, [text, captionTop] as [string, number]);
        if (!firstCaption) firstCaption = Date.now();
        await p.waitForTimeout(ms);
      },
      async point(target) {
        await target.scrollIntoViewIfNeeded();
        const box = await target.boundingBox();
        if (!box) throw new Error("nothing to point at");
        await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 18 });
        await p.waitForTimeout(450);
      },
      async click(target, ms = 1000) {
        await rec.point(target);
        if (v.phone) await target.tap();
        else await target.click();
        await p.waitForTimeout(ms);
      },
      async type(target, text, ms = 700) {
        await rec.click(target, 200);
        await target.fill("");
        await target.pressSequentially(text, { delay: 30 });
        await p.waitForTimeout(ms);
      },
      wait: (ms) => p.waitForTimeout(ms),
      async shot(file) {
        const hide = (v: string) =>
          p.evaluate((v) => {
            for (const id of ["rec-caption", "rec-pointer"]) {
              const el = document.getElementById(id);
              if (el) el.style.visibility = v;
            }
          }, v);
        await hide("hidden");
        fs.mkdirSync(SHOTS_OUT, { recursive: true });
        await p.screenshot({ path: path.join(SHOTS_OUT, `${file}.png`), animations: "disabled" });
        await hide("visible");
      },
    };
    try {
      await v.run(rec);
      await p.waitForTimeout(1000);
    } catch (err) {
      const where = String((err as Error).stack).match(/videos\.ts:\d+/)?.[0];
      failed.push(`${v.file} (${where}): ${String(err).split("\n")[0]}`);
      await p.screenshot({ path: test.info().outputPath(`${v.file}.png`) }).catch(() => {});
    }
    const video = p.video()!;
    await context.close();
    const webm = await video.path();
    const mp4 = path.join(out, `${v.file}.mp4`);
    // Start at the first caption, so the video does not open on a blank page.
    const skip = firstCaption ? Math.max(0, (firstCaption - started) / 1000 - 0.2) : 0;
    execFileSync("ffmpeg", [
      "-v", "error", "-y", "-ss", skip.toFixed(2), "-i", webm,
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "26",
      "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an", mp4,
    ]);
    fs.rmSync(webm);
    const entry = {
      file: `${v.file}.mp4`,
      page: v.page,
      section: v.section,
      title: v.title,
      seconds: seconds(mp4),
    };
    const at = manifest.findIndex((m) => m.file === entry.file);
    if (at >= 0) manifest[at] = entry;
    else manifest.push(entry);
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  }
  fs.rmSync(raw, { recursive: true, force: true });
  if (failed.length) throw new Error(`these videos stopped early:\n${failed.join("\n")}`);
});
