// The document's built-in typography: what text and math look like where its styles say nothing.
// See docs/02-file-format.md §3 (`styles.typography`).
import type { Key } from "./i18n/types";
import type { Doc } from "./types";

/**
 * Typeset documents (`styles.typography` 2, which new documents and the built-in templates get
 * from the engine, quire-service `TYPOGRAPHY`) set text in Quire Text at 10.5 pt and math at the
 * text's size, with a heading scale. Documents without it keep the look they were made with:
 * the system's sans-serif at 10 pt, math drawn at 1.2 times its size, headings at text size.
 */
export function typeset(doc: Doc): boolean {
  const t = doc.styles?.typography;
  return typeof t === "number" && t >= 2;
}

/** The body text's size in points when the document doesn't set one. */
export function defaultBodySize(doc: Doc): number {
  return typeset(doc) ? 10.5 : 10;
}

/** The body text's size in points. */
export function bodySize(doc: Doc): number {
  return doc.styles?.body?.size ?? defaultBodySize(doc);
}

/** Math's size in points: typeset, the text's size, so their x-heights match. */
export function mathSize(doc: Doc): number {
  return doc.styles?.math?.size ?? (typeset(doc) ? bodySize(doc) : 10);
}

// ---------------------------------------------------------------------------------------------
// The document's typeface: a curated pairing, bundled so a page lays out alike everywhere, or a
// font the reader's system has (docs/02-file-format.md §3, `styles.body.font`).
// ---------------------------------------------------------------------------------------------

/** A choice in the font pickers (Inspector ▸ Document, Settings ▸ New documents). */
export type FontPreset = "serif" | "sans" | "custom";

/** The default text face of typeset documents (STIX Two Text, bundled). */
export const SERIF_FONT = "Quire Text";
/** The bundled sans-serif (Source Sans 3, tools/build-text-font.py). */
export const SANS_FONT = "Quire Sans";

export interface PresetInfo {
  id: FontPreset;
  /** The name shown, in the interface's language: `t(key)`. */
  key: Key;
  /** The English name. */
  label: string;
  /** What `styles.body.font` stores: the default stores nothing, custom the family typed. */
  font?: string;
}

/**
 * The pairings, each beside Quire Math (STIX Two Math, x-height 473/1000): Quire Text shares its
 * x-height, Quire Sans (486/1000) is within 3 % of it, so math is set at the text's size and
 * inline math lines up with the prose in both.
 */
export const PRESETS: readonly PresetInfo[] = [
  // `key` is the name shown (t(key)); `label` the English one, for code that has no catalog at hand.
  // This module can't import the catalogs: settings.ts imports it, and the catalogs read the settings.
  { id: "serif", key: "typography.serif", label: "Serif (Quire Text)" }, // i18n-ignore
  { id: "sans", key: "typography.sans", label: "Sans (Quire Sans)", font: SANS_FONT }, // i18n-ignore
  { id: "custom", key: "typography.custom", label: "Custom…" }, // i18n-ignore
];

/** The preset a stored body font belongs to: none, or the default face's own name, is the serif. */
export function presetOf(font: string | undefined | null): FontPreset {
  const f = font?.trim();
  if (!f || f === SERIF_FONT) return "serif";
  if (f === SANS_FONT) return "sans";
  return "custom";
}

/** A family name as CSS reads it: quoted, without the characters that would end the string. */
function family(name: string): string {
  return `"${name.replace(/["\\;{}]/g, "").trim()}"`;
}

/**
 * The text's font stack for `--doc-font` on the scene when the document chooses its own face;
 * undefined keeps the stylesheet's (Quire Text). The symbols prose quotes (≤, ≈, →) that the face
 * lacks come from Quire Math, drawn like the formulas beside them. A system font the reader
 * doesn't have falls back to Quire Text, so the page still lays out in a bundled face.
 * Documents of the first typography keep setting only their text regions in their font
 * (`TextBody`), as they always have.
 */
export function docFontStack(doc: Doc): string | undefined {
  const font = doc.styles?.body?.font?.trim();
  if (!typeset(doc) || !font || presetOf(font) === "serif") return undefined;
  return fontStack(font);
}

/**
 * The CSS stack for a family named in the document (its body, a paragraph or a span): the
 * bundled faces with Quire Math for the symbols they lack, a system font with the bundled serif
 * where the reader doesn't have it.
 */
export function fontStack(name: string): string {
  const font = name.trim();
  if (font === SERIF_FONT) return `"${SERIF_FONT}", "Quire Math", serif`;
  if (font === SANS_FONT) return `"${SANS_FONT}", "Quire Math", sans-serif`;
  return `${family(font)}, "${SERIF_FONT}", "Quire Math", serif`;
}

/** Math faces that are Quire Math: a document naming one draws its math as the default does. */
const QUIRE_MATH = new Set(["Quire Math", "STIX Two Math"]); // i18n-ignore

/**
 * The math's font stack for `--math-font` on the scene when a typeset document names a math face
 * other than Quire Math; undefined keeps the stylesheet's. SMath imports name STIX Two Math, which
 * Quire Math is, and documents of the first typography draw their math as they always have.
 */
export function mathFontStack(doc: Doc): string | undefined {
  const font = doc.styles?.math?.font?.trim();
  if (!typeset(doc) || !font || QUIRE_MATH.has(font)) return undefined;
  return `${family(font)}, "Quire Math", "STIX Two Math", serif`;
}

/**
 * The family plot labels are drawn in: the document's face when it chooses one, else the
 * system's sans-serif that plots have always used.
 */
export function plotFontStack(doc: Doc): string {
  return docFontStack(doc) ?? "-apple-system, system-ui, sans-serif";
}

type Styles = NonNullable<Doc["styles"]>;

/**
 * `styles` with `body` or `math`'s `font` or `size` set, or removed when `value` is empty, pruning
 * the objects left empty: a document back on the defaults writes what it wrote before.
 */
export function withTextStyle(
  styles: Doc["styles"],
  part: "body" | "math",
  key: "font" | "size",
  value: string | number | undefined,
): Doc["styles"] {
  const empty =
    value === undefined ||
    (typeof value === "string" && !value.trim()) ||
    (part === "body" && key === "font" && presetOf(String(value)) === "serif");
  const { [key]: _old, ...rest } = (styles?.[part] ?? {}) as Record<string, unknown>;
  const inner = empty ? rest : { ...rest, [key]: typeof value === "string" ? value.trim() : value };
  const { [part]: _part, ...others } = (styles ?? {}) as Styles;
  const next = (Object.keys(inner).length ? { ...others, [part]: inner } : others) as Styles;
  return Object.keys(next).length ? next : undefined;
}
