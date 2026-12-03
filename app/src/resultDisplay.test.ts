// Result display (#188): which one a line has, how each is drawn and read aloud, and what is
// written to the file when one is chosen.
import { describe, expect, it } from "vitest";
import { mathml } from "./math";
import {
  documentDisplay,
  nextDisplay,
  regionDisplay,
  RESULT_DISPLAYS,
  writeDisplay,
  writeDocumentDisplay,
} from "./resultDisplay";
import { spokenLine } from "./speech";
import type { Doc, Expr, Region } from "./types";

const num = (c: string): Expr => ({ t: "Num", c });
const id = (c: string): Expr => ({ t: "Ident", c });
const unit = (c: string): Expr => ({ t: "Unit", c });
const qty = (n: string, u: string): Expr => ({ t: "Binary", c: ["Juxt", num(n), unit(u)] });
const mul = (a: Expr, b: Expr): Expr => ({ t: "Binary", c: ["Mul", a, b] });
const paren = (e: Expr): Expr => ({ t: "Paren", c: e });
const pow = (a: Expr, b: Expr): Expr => ({ t: "Binary", c: ["Pow", a, b] });

// C := A*B with A = B = 20 mm: 400 mm², and (20 mm)·(20 mm) substituted
const input: Expr = { t: "Define", c: { lhs: id("C"), rhs: mul(id("A"), id("B")), global: false } };
const result: Expr = qty("400", "mm") as Expr;
const area: Expr = { t: "Binary", c: ["Juxt", num("400"), pow(unit("mm"), num("2"))] };
const substituted = mul(paren(qty("20", "mm")), paren(qty("20", "mm")));

/** The MathML as text, the way a reader sees it: ≔ = · ( ) and the leaves in order. */
function seen(html: string): string {
  const el = document.createElement("div");
  el.innerHTML = html;
  return (el.textContent ?? "").replace(/\s+/g, "");
}

const draw = (mode: string, res: Expr | null = area, sub: Expr | null = substituted, pending = false) =>
  seen(
    mathml(input, res, [], [], false, {}, undefined, pending ? { unit: null } : undefined, {
      mode: mode as never,
      substituted: sub,
    }),
  );

describe("drawing each result display", () => {
  it("draws the five as the menus name them", () => {
    expect(draw("formula-result")).toBe("C≔A·B=400mm2");
    expect(draw("formula")).toBe("C≔A·B");
    expect(draw("result")).toBe("400mm2");
    expect(draw("name-result")).toBe("C=400mm2");
    expect(draw("substituted")).toBe("C≔A·B=(20mm)·(20mm)=400mm2");
  });

  it("marks the result and the substituted step for styling", () => {
    const html = mathml(input, area, [], [], false, {}, undefined, undefined, { mode: "substituted", substituted });
    expect(html).toContain('<mrow class="subst">');
    expect(html.match(/class="res"/g)).toHaveLength(1);
  });

  it("draws a line with no result as typed, whatever its display", () => {
    for (const mode of ["result", "name-result", "substituted", "formula-result"])
      expect(draw(mode, null, null, true)).toBe("C≔A·B=□");
    // hiding the result hides its □ too
    expect(draw("formula", null, null, true)).toBe("C≔A·B");
  });

  it("falls back to formula and result while the substituted step isn't in", () => {
    expect(draw("substituted", area, null)).toBe("C≔A·B=400mm2");
  });

  it("omits the formula of a line that defines nothing to the result alone", () => {
    const html = mathml(mul(id("A"), id("B")), area, [], [], false, {}, undefined, undefined, { mode: "name-result" });
    expect(seen(html)).toBe("400mm2");
  });

  it("keeps → for a symbolic line, and never substitutes it", () => {
    const html = (mode: string) =>
      seen(mathml(input, id("x"), [], [], true, {}, undefined, undefined, { mode: mode as never, substituted }));
    expect(html("name-result")).toBe("C→x");
    expect(html("substituted")).toBe("C≔A·B→x");
  });

  it("reads each aloud as it is drawn", () => {
    const say = (mode: string) => spokenLine(input, result, [], [], false, mode, substituted);
    expect(say("formula")).toBe("C is defined as A times B");
    expect(say("result")).toBe("400 millimetres");
    expect(say("name-result")).toBe("C equals 400 millimetres");
    expect(say("substituted")).toBe(
      "C is defined as A times B, equals (20 millimetres) times (20 millimetres), equals 400 millimetres",
    );
  });
});

describe("which display a line has", () => {
  const doc = (mode?: string): Doc => ({ format: "quire/1", settings: { display: { mode } }, regions: [] }) as Doc;
  const math = (extra: Partial<Region> = {}): Region => ({
    id: "c",
    kind: "math",
    at: [0, 0],
    show: "value",
    ...extra,
  });

  it("takes the region's own, then hideInput, then the document's", () => {
    expect(regionDisplay(doc(), math())).toBe("formula-result");
    expect(regionDisplay(doc("substituted"), math())).toBe("substituted");
    expect(regionDisplay(doc("substituted"), math({ display: { mode: "formula" } }))).toBe("formula");
    expect(regionDisplay(doc("substituted"), math({ hideInput: true }))).toBe("result");
    expect(regionDisplay(doc(), math({ display: { mode: "sideways" } }))).toBe("formula-result");
    expect(regionDisplay(doc("substituted"), { ...math(), kind: "solve" })).toBe("formula-result");
    expect(documentDisplay(doc("nonsense"))).toBe("formula-result");
  });

  it("steps round the five", () => {
    const order = RESULT_DISPLAYS.map((c) => c.mode);
    expect(order).toEqual(["formula-result", "formula", "result", "name-result", "substituted"]);
    expect(order.map(nextDisplay)).toEqual([...order.slice(1), order[0]]);
  });

  it("writes the document's default as no mode, last in display, and drops hideInput", () => {
    const d = doc("substituted");
    const r = math({ hideInput: true, display: { decimals: 2 } });
    writeDisplay(d, r, "formula");
    expect(r).toEqual({ ...math(), display: { decimals: 2, mode: "formula" } });
    expect(Object.keys(r.display!)).toEqual(["decimals", "mode"]);
    writeDisplay(d, r, "substituted");
    expect(r.display).toEqual({ decimals: 2 });
    writeDisplay(d, r, undefined);
    expect(r.display).toEqual({ decimals: 2 });
    const bare = math({ display: { mode: "result" } });
    writeDisplay(d, bare, undefined);
    expect(bare.display).toBeUndefined();
  });

  it("writes formula and result as the document's default as no mode", () => {
    const d = doc("result");
    writeDocumentDisplay(d, "formula-result");
    expect(d.settings?.display).toBeUndefined();
    writeDocumentDisplay(d, "substituted");
    expect(d.settings?.display).toEqual({ mode: "substituted" });
  });
});
