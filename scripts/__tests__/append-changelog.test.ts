import { execFileSync } from "child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

const SCRIPT = join(__dirname, "../../.github/scripts/append-changelog.sh");
const MONTH = new Date().toLocaleString("en-US", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

function append(before: string | null, entry: string): string {
  const file = join(mkdtempSync(join(tmpdir(), "changelog-")), "CHANGELOG.MD");
  if (before !== null) writeFileSync(file, before);
  execFileSync("bash", [SCRIPT, entry], {
    env: { ...process.env, CHANGELOG_FILE: file },
  });
  return readFileSync(file, "utf8");
}

describe("append-changelog.sh", () => {
  it("starts a month heading in an empty file", () => {
    expect(append(null, "- one")).toBe(`## ${MONTH}\n\n- one\n\n`);
  });

  it("puts the line first under this month's heading", () => {
    expect(append(`## ${MONTH}\n\n- old\n`, "- new")).toBe(
      `## ${MONTH}\n\n- new\n- old\n`,
    );
  });

  it("adds a new month heading above an older month", () => {
    expect(append("## January 2001\n\n- old\n", "- new")).toBe(
      `## ${MONTH}\n\n- new\n\n## January 2001\n\n- old\n`,
    );
  });
});
