import { describe, expect, it } from "vitest";
import { parsePrefs } from "./settings";

describe("math editor preference", () => {
  it("is in place for a fresh install", () => {
    expect(parsePrefs(null).mathEditor).toBe("inPlace");
    expect(parsePrefs("{}").mathEditor).toBe("inPlace");
  });

  it("moves existing installs to in place, whatever the 0.7 preview setting was", () => {
    for (const mathInPlace of [false, true]) {
      const p = parsePrefs(JSON.stringify({ theme: "dark", mathInPlace }));
      expect(p.mathEditor).toBe("inPlace");
      expect(p.theme).toBe("dark");
      // and the old key is not carried forward when the preferences are saved back
      expect("mathInPlace" in p).toBe(false);
    }
  });

  it("keeps the classic editor once it is chosen, saved back with the rest", () => {
    const migrated = parsePrefs(JSON.stringify({ mathInPlace: false }));
    const chosen = { ...migrated, mathEditor: "linear" };
    expect(parsePrefs(JSON.stringify(chosen)).mathEditor).toBe("linear");
  });

  it("ignores a value it doesn't know and unreadable storage", () => {
    expect(parsePrefs(JSON.stringify({ mathEditor: "other" })).mathEditor).toBe("inPlace");
    expect(parsePrefs("{not json").mathEditor).toBe("inPlace");
  });
});
