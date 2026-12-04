// How a math line that shows a result is drawn (#188, docs/02-file-format.md §4.2): its own
// `display.mode`, else `hideInput` (written by earlier imports), else the document's
// `settings.display.mode`, else formula and result. quire-service `result_display` reads it the
// same way for the substituted values and the Word export; math.ts `mathml` draws it.
import { t } from "./i18n";
import type { Doc, Region } from "./types";

export type ResultDisplay = "formula-result" | "formula" | "result" | "name-result" | "substituted";

export interface DisplayChoice {
  mode: ResultDisplay;
  /** In menus, in the interface's language (read when shown). */
  readonly label: string;
  /** In the Inspector's lists, after the label. */
  example: string;
  /** Its command id (App.tsx `runCommand`, the palette, the native menu). */
  command: string;
}

/** The five, in the order the menus list them. */
export const RESULT_DISPLAYS: DisplayChoice[] = [
  {
    mode: "formula-result",
    get label() {
      return t("display.formulaResult");
    },
    example: "C ≔ A·B = 400 mm²",
    command: "display_formula_result",
  },
  {
    mode: "formula",
    get label() {
      return t("display.formula");
    },
    example: "C ≔ A·B",
    command: "display_formula",
  },
  {
    mode: "result",
    get label() {
      return t("display.result");
    },
    example: "400 mm²",
    command: "display_result",
  },
  {
    mode: "name-result",
    get label() {
      return t("display.nameResult");
    },
    example: "C = 400 mm²",
    command: "display_name_result",
  },
  {
    mode: "substituted",
    get label() {
      return t("display.substituted");
    },
    example: "C ≔ A·B = (20 mm)·(20 mm) = 400 mm²",
    command: "display_substituted",
  },
];

/** The command that steps a line to the next display (⌥⌘R, Ctrl+Alt+R). */
export const NEXT_DISPLAY = "display_next";

const MODES = new Set<string>(RESULT_DISPLAYS.map((c) => c.mode));

/** A mode as written in the file; anything else reads as not set. */
export function parseDisplay(v: unknown): ResultDisplay | undefined {
  return typeof v === "string" && MODES.has(v) ? (v as ResultDisplay) : undefined;
}

/** The document's default: `settings.display.mode`, else formula and result. */
export function documentDisplay(doc: Doc): ResultDisplay {
  return parseDisplay(doc.settings?.display?.mode) ?? "formula-result";
}

/** The region's own choice, if it has one. */
export function ownDisplay(r: Region): ResultDisplay | undefined {
  return parseDisplay(r.display?.mode) ?? (r.hideInput === true ? "result" : undefined);
}

/** How the region is drawn. Only math regions take a display; others draw formula and result. */
export function regionDisplay(doc: Doc, r: Region): ResultDisplay {
  if (r.kind !== "math") return "formula-result";
  return ownDisplay(r) ?? documentDisplay(doc);
}

export function displayLabel(mode: ResultDisplay): string {
  return RESULT_DISPLAYS.find((c) => c.mode === mode)?.label ?? mode;
}

/** The display after `mode`, round the five. */
export function nextDisplay(mode: ResultDisplay): ResultDisplay {
  const i = RESULT_DISPLAYS.findIndex((c) => c.mode === mode);
  return RESULT_DISPLAYS[(i + 1) % RESULT_DISPLAYS.length].mode;
}

/**
 * Set a region's display, in place (a draft inside `mutate`). The document's default is written
 * as no mode, so changing the default later changes the region too; `undefined` follows the
 * document. `hideInput` gives way to the mode, and an emptied `display` goes. `mode` is written
 * last in `display`, as the canonical file has it.
 */
export function writeDisplay(doc: Doc, r: Region, mode: ResultDisplay | undefined) {
  delete r.hideInput;
  const { mode: _old, ...rest } = r.display ?? {};
  const own = mode === undefined || mode === documentDisplay(doc) ? undefined : mode;
  r.display = own ? { ...rest, mode: own } : rest;
  if (!Object.keys(r.display).length) delete r.display;
}

/** The document's default, in place; formula and result is written as no mode. */
export function writeDocumentDisplay(doc: Doc, mode: ResultDisplay) {
  const settings = (doc.settings ??= {});
  const { mode: _old, ...rest } = settings.display ?? {};
  settings.display = mode === "formula-result" ? rest : { ...rest, mode };
  if (!Object.keys(settings.display).length) delete settings.display;
}
