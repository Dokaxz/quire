// Notes beside stacked formulas line up in one column (#210): a run of math regions whose
// notes are on the right, at the same left edge, one under another with nothing between them,
// all get the width of the widest formula, so every note starts at the same x.
import { createMemo, createRoot } from "solid-js";
import { createStore } from "solid-js/store";
import { noteSide } from "./notePosition";
import { layout, state } from "./store";

export interface RunItem {
  id: string;
  page: number;
  left: number;
  top: number;
  /** Where it ends on the right, when known (a formula's measured width); unknown = it may reach any column. */
  right?: number;
  /** A math region with a note on its right (and not being edited). */
  member: boolean;
}

/** How far apart two left edges may be and still count as one column, in layout px. */
const SAME_X = 2;

/**
 * The runs of two or more members, each in top-to-bottom order. Each column (left edge) has its
 * own run; a region ends a column's run only when it crosses that column, so formulas in a second
 * column beside the first don't break it.
 */
export function noteRuns(items: RunItem[]): string[][] {
  const sorted = [...items].sort((a, b) => a.page - b.page || a.top - b.top || a.left - b.left);
  const runs: string[][] = [];
  let open: { left: number; ids: string[] }[] = [];
  let page: number | undefined;
  const close = (run: { ids: string[] }) => {
    if (run.ids.length > 1) runs.push(run.ids);
  };
  for (const it of sorted) {
    if (it.page !== page) {
      open.forEach(close);
      open = [];
      page = it.page;
    }
    const same = open.find((r) => Math.abs(r.left - it.left) <= SAME_X);
    if (it.member && same) {
      same.ids.push(it.id);
      continue;
    }
    // anything else that starts at or left of a column and reaches it ends that column's run
    open = open.filter((r) => {
      const crosses = it.left <= r.left + SAME_X && (it.right === undefined || it.right > r.left);
      if (crosses) close(r);
      return !crosses;
    });
    if (it.member) open.push({ left: it.left, ids: [it.id] });
  }
  open.forEach(close);
  return runs.sort((a, b) => sorted.findIndex((i) => i.id === a[0]) - sorted.findIndex((i) => i.id === b[0]));
}

/** Natural width of each formula, as rendered (reported by Region.tsx). */
const [widths, setWidths] = createStore<Record<string, number>>({});

export function reportFormulaWidth(id: string, w: number) {
  if (Math.abs((widths[id] ?? 0) - w) > 0.5) setWidths(id, w);
}

const alignedWidths = createRoot(() =>
  createMemo(() => {
    const out: Record<string, number> = {};
    const items: RunItem[] = layout().list.map((p) => ({
      id: p.region.id,
      page: p.page,
      left: p.left,
      top: p.top,
      right: p.region.kind === "math" && widths[p.region.id] !== undefined ? p.left + widths[p.region.id]! : undefined,
      member:
        !p.hidden &&
        p.region.kind === "math" &&
        !!p.region.note &&
        noteSide(p.region.notePosition) === "right" &&
        state.editing !== p.region.id &&
        widths[p.region.id] !== undefined,
    }));
    for (const run of noteRuns(items)) {
      const w = Math.max(...run.map((id) => widths[id]!));
      for (const id of run) out[id] = w;
    }
    return out;
  }),
);

/** The width each formula in a run is given, by region id. */
export const runWidth = (id: string): number | undefined => alignedWidths()[id];
