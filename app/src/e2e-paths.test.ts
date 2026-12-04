// The end-to-end specs run on CI machines too: a screenshot or file written to a folder that
// only exists on one computer fails there (and puts a private path in the repository).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const dir = join(__dirname, "..", "e2e");

describe("e2e specs", () => {
  it("write nothing to a computer's own folders", () => {
    const local = /\/private\/tmp\/|\/Users\/[^"'`]*\/|scratchpad/;
    const offenders = readdirSync(dir)
      .filter((f) => f.endsWith(".ts"))
      .filter((f) => local.test(readFileSync(join(dir, f), "utf8")));
    expect(offenders).toEqual([]);
  });
});
