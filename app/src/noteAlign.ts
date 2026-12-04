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
  /** A math region with a note on its right (and not being edited). */
  member: boolean;
}

/** How far apart two left edges may be and still count as one column, in layout px. */
const SAME_X = 2;

/** The runs of two or more members, each in top-to-bottom order. */
export function noteRuns(items: RunItem[]): string[][] {
  const sorted = [...items].sort((a, b) => a.page - b.page || a.top - b.top || a.left - b.left);
  const runs: string[][] = [];
  let run: RunItem[] = [];
  const flush = () => {
    if (run.length > 1) runs.push(run.map((i) => i.id));
    run = [];
  };
  for (const it of sorted) {
    const last = run[run.length - 1];
    if (!it.member || (last && (last.page !== it.page || Math.abs(last.left - it.left) > SAME_X))) flush();
    if (it.member) run.push(it);
  }
  flush();
  return runs;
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
