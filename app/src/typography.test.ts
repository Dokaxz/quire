import { describe, expect, it } from "vitest";
import type { Doc } from "./types";
import {
  bodySize,
  docFontStack,
  mathFontStack,
  plotFontStack,
  PRESETS,
  presetOf,
  mathSize,
  typeset,
  withTextStyle,
} from "./typography";

const doc = (styles?: Doc["styles"]): Doc => ({ format: "quire/1", styles, regions: [] });

describe("typography", () => {
  it("leaves documents without a typography as they were: 10 pt text and math", () => {
    expect(typeset(doc())).toBe(false);
    expect(bodySize(doc())).toBe(10);
    expect(mathSize(doc({ body: { size: 12 } }))).toBe(10);
  });

  it("typesets text at 10.5 pt with math at the text's size", () => {
    const d = doc({ typography: 2 });
    expect(typeset(d)).toBe(true);
    expect(bodySize(d)).toBe(10.5);
    expect(mathSize(d)).toBe(10.5);
    expect(mathSize(doc({ typography: 2, body: { size: 12 } }))).toBe(12);
  });

  it("keeps sizes a document sets, in either typography", () => {
    expect(bodySize(doc({ typography: 2, body: { size: 9 } }))).toBe(9);
    expect(mathSize(doc({ typography: 2, math: { size: 11 } }))).toBe(11);
    expect(mathSize(doc({ math: { size: 8 } }))).toBe(8);
  });

  it("reads a later typography it doesn't know as its highest", () => {
    expect(typeset(doc({ typography: 3 }))).toBe(true);
  });
});

describe("document fonts", () => {
  it("names the presets by what the document stores", () => {
    expect(PRESETS.map((p) => p.id)).toEqual(["serif", "sans", "custom"]);
    expect(presetOf(undefined)).toBe("serif");
    expect(presetOf("")).toBe("serif");
    expect(presetOf(" Quire Text ")).toBe("serif");
    expect(presetOf("Quire Sans")).toBe("sans");
    expect(presetOf("Arial")).toBe("custom");
    expect(presetOf("quire sans")).toBe("custom");
  });

  it("leaves the stylesheet's stack for the default face", () => {
    expect(docFontStack(doc({ typography: 2 }))).toBeUndefined();
    expect(docFontStack(doc({ typography: 2, body: { font: "Quire Text", size: 11 } }))).toBeUndefined();
    expect(mathFontStack(doc({ typography: 2 }))).toBeUndefined();
    expect(plotFontStack(doc({ typography: 2 }))).toBe("-apple-system, system-ui, sans-serif");
  });

  it("sets the sans beside Quire Math, which draws the symbols it lacks", () => {
    const d = doc({ typography: 2, body: { font: "Quire Sans" } });
    expect(docFontStack(d)).toBe('"Quire Sans", "Quire Math", sans-serif');
    expect(plotFontStack(d)).toBe(docFontStack(d));
    // the math stays Quire Math: its x-height is within 3 % of the sans's
    expect(mathFontStack(d)).toBeUndefined();
  });

  it("falls back from a system font to the bundled faces, and keeps a family name inside its quotes", () => {
    expect(docFontStack(doc({ typography: 2, body: { font: "Arial" } }))).toBe(
      '"Arial", "Quire Text", "Quire Math", serif',
    );
    expect(docFontStack(doc({ typography: 2, body: { font: 'Evil"; color: red' } }))).toBe(
      '"Evil color: red", "Quire Text", "Quire Math", serif',
    );
  });

  it("draws math in a face a typeset document names, but Quire Math's own names stay the default", () => {
    expect(mathFontStack(doc({ typography: 2, math: { font: "Cambria Math" } }))).toBe(
      '"Cambria Math", "Quire Math", "STIX Two Math", serif',
    );
    expect(mathFontStack(doc({ typography: 2, math: { font: "STIX Two Math" } }))).toBeUndefined();
    expect(mathFontStack(doc({ typography: 2, math: { font: "Quire Math" } }))).toBeUndefined();
  });

  it("leaves documents of the first typography as they were, SMath imports with their fonts included", () => {
    const imported = doc({ body: { font: "Arial", size: 10 }, math: { font: "STIX Two Math", size: 10 } });
    expect(docFontStack(imported)).toBeUndefined();
    expect(mathFontStack(imported)).toBeUndefined();
    expect(plotFontStack(imported)).toBe("-apple-system, system-ui, sans-serif");
    expect(docFontStack(doc({ body: { font: "Quire Sans" } }))).toBeUndefined();
  });

  it("writes a font into the styles and prunes what is left empty on the way back", () => {
    const sans = withTextStyle({ typography: 2 }, "body", "font", "Quire Sans");
    expect(sans).toEqual({ typography: 2, body: { font: "Quire Sans" } });
    const sized = withTextStyle(sans, "body", "size", 11);
    expect(sized).toEqual({ typography: 2, body: { font: "Quire Sans", size: 11 } });
    // the default face is stored as nothing: canonical JSON as before
    expect(withTextStyle(sans, "body", "font", "Quire Text")).toEqual({ typography: 2 });
    expect(withTextStyle(sans, "body", "font", "")).toEqual({ typography: 2 });
    expect(withTextStyle(sized, "body", "font", undefined)).toEqual({ typography: 2, body: { size: 11 } });
    expect(withTextStyle({ body: { font: "Arial" } }, "body", "font", undefined)).toBeUndefined();
    expect(withTextStyle(undefined, "body", "font", "  Calibri ")).toEqual({ body: { font: "Calibri" } });
    expect(withTextStyle({ typography: 2 }, "math", "font", "Cambria Math")).toEqual({
      typography: 2,
      math: { font: "Cambria Math" },
    });
  });
});
