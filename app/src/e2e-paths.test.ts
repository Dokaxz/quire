// The end-to-end specs run on CI machines too: a screenshot or file written to a folder that
// only exists on one computer fails there (and puts a private path in the repository).
import { describe, expect, it } from "vitest";

const specs = import.meta.glob<string>("../e2e/*.ts", { query: "?raw", import: "default", eager: true });

describe("e2e specs", () => {
  it("are found", () => {
    expect(Object.keys(specs).length).toBeGreaterThan(10);
  });
  it("write nothing to a computer's own folders", () => {
    const local = /\/private\/tmp\/|\/Users\/[^"'`]*\/|scratchpad/;
    const offenders = Object.entries(specs)
      .filter(([, text]) => local.test(text))
      .map(([file]) => file);
    expect(offenders).toEqual([]);
  });
});
