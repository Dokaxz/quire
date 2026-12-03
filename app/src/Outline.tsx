// The left sidebar outside a notebook (#160): the open document's outline, in reading order.
// Headings (numbered as the document numbers them), captioned figures and tables, and checks;
// a click or Enter reveals and selects the region, and the entry for the part in view is marked.
import "./outline.css";
import { createMemo, createRoot, createSignal, For, Index, Show } from "solid-js";
import { checks, failing, regionOf, tableName } from "./checks";
import { mathml } from "./math";
import { spokenExpr } from "./speech";
import { captionPrefix, headingOf, textOf } from "./Region";
import { layout, revealRegion, state } from "./store";

type Tab = "headings" | "figures" | "checks";

interface Entry {
  id: string;
  /** What the row says. */
  label: string;
  /** Headings: how far it is indented (1 = top). */
  level: number;
  /** Headings: "1.2" when numbering is on. */
  number: string;
  /** Checks: the verdict, and the formula under a note. */
  pass?: boolean;
  /** Checks: the formula typeset (MathML), and in words for a screen reader. */
  math?: string;
  spoken?: string;
}

const sameEntries = (a: Entry[], b: Entry[]) =>
  a.length === b.length &&
  a.every(
    (e, i) =>
      e.id === b[i].id &&
      e.label === b[i].label &&
      e.level === b[i].level &&
      e.number === b[i].number &&
      e.pass === b[i].pass &&
      e.math === b[i].math &&
      e.spoken === b[i].spoken,
  );

// the layout changes with every height measured: parse a region's HTML only when it changes
const parsed = new Map<string, string>();
function words(key: string, html: string | undefined, read: (html: string | undefined) => string): string {
  const k = `${key}:${html ?? ""}`;
  let t = parsed.get(k);
  if (t === undefined) {
    if (parsed.size > 2000) parsed.clear();
    t = read(html);
    parsed.set(k, t);
  }
  return t;
}

const [tab, setTab] = createSignal<Tab>("headings");

const headings = createRoot(() =>
  createMemo(
    (): Entry[] => {
      const numbered = state.doc.styles?.numbering?.headings !== "";
      const out: Entry[] = [];
      for (const p of layout().list) {
        if (p.hidden || !p.number || p.region.kind !== "text") continue;
        const label = words("h", state.report?.html[p.region.id], headingOf);
        out.push({
          id: p.region.id,
          label: label || "Untitled heading",
          level: p.number.split(".").length,
          number: numbered ? p.number : "",
        });
      }
      return out;
    },
    [],
    { equals: sameEntries },
  ),
);

const figures = createRoot(() =>
  createMemo(
    (): Entry[] => {
      const out: Entry[] = [];
      for (const p of layout().list) {
        if (p.hidden || !p.number || p.region.kind === "text" || !p.region.caption) continue;
        const text = words("c", state.report?.html[`${p.region.id}:caption`], textOf);
        out.push({
          id: p.region.id,
          label: `${captionPrefix(p.region, p.number)}${text}`.trim(),
          level: 1,
          number: "",
        });
      }
      return out;
    },
    [],
    { equals: sameEntries },
  ),
);

const checkEntries = createRoot(() =>
  createMemo(
    (): Entry[] =>
      checks().map((c) => {
        const r = regionOf(c.id);
        const v = state.views[c.id];
        const note = !c.cell && r?.note ? String(r.note).trim() : "";
        if (c.cell && r) {
          return {
            id: c.id,
            label: `${tableName(r)} · ${c.row || `row ${c.cell[0] + 1}`}`,
            level: 1,
            number: "",
            pass: c.pass,
          };
        }
        // the comparison itself, typeset as the page's Summary of Checks does
        const input = v?.input?.t === "Define" ? v.input.c.rhs : v?.input;
        const math = input ? mathml(input, null, v!.units, v!.constants) : undefined;
        const spoken = input ? spokenExpr(input, v!.units, v!.constants) : undefined;
        const expr = String(r?.expr ?? "").trim();
        return {
          id: c.id,
          label: note || (math ? "" : expr || "Check"),
          level: 1,
          number: "",
          pass: c.pass,
          math,
          spoken,
        };
      }),
    [],
    { equals: sameEntries },
  ),
);

const entriesOf = (t: Tab) => (t === "headings" ? headings() : t === "figures" ? figures() : checkEntries());

/** The row for the part in view: the last one at or above where Go to puts a region (a third down). */
const current = createRoot(() =>
  createMemo<string | null>(() => {
    const l = layout();
    const z = state.view.zoom;
    const h = document.querySelector<HTMLElement>(".viewport")?.clientHeight ?? 600;
    let found: string | null = null;
    for (const e of entriesOf(tab())) {
      const p = l.byId.get(e.id);
      if (!p) continue;
      if (l.toScene(p.x, p.y)[1] * z + state.view.y > h / 3 + 4) break;
      found = e.id;
    }
    return found;
  }),
);

const TABS: [Tab, string][] = [
  ["headings", "Headings"],
  ["figures", "Figures"],
  ["checks", "Checks"],
];

const countOf = (t: Tab) => entriesOf(t).length;

function EmptyHint(props: { tab: Tab }) {
  return (
    <p class="ol-hint">
      {props.tab === "headings"
        ? "No headings yet. Start a line of text with # to make one."
        : props.tab === "figures"
          ? "No figures or tables with a caption yet."
          : "No checks yet. Write a comparison, like σ ≤ f.y."}
    </p>
  );
}

function Tree(props: { tab: Tab }) {
  let root: HTMLUListElement | undefined;
  const [focused, setFocused] = createSignal<string | null>(null);
  // one stop in the tab order: the row last used, else the one in view, else the first
  const stop = () => {
    const ids = entriesOf(props.tab).map((e) => e.id);
    const f = focused();
    const c = current();
    return f && ids.includes(f) ? f : c && ids.includes(c) ? c : ids[0];
  };
  const rows = () => [...(root?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [])];
  const onKeys = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const all = rows();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const go = (to: number) => {
      e.preventDefault();
      all[Math.max(0, Math.min(all.length - 1, to))]?.focus();
    };
    if (e.key === "ArrowDown") go(at + 1);
    else if (e.key === "ArrowUp") go(at - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(all.length - 1);
    else if ((e.key === "Enter" || e.key === " ") && at >= 0) {
      e.preventDefault();
      revealRegion(all[at].dataset.id!);
    }
  };
  return (
    <ul ref={root} class="ol-tree" role="tree" aria-label={TABS.find(([t]) => t === props.tab)![1]} onKeyDown={onKeys}>
      <Index each={entriesOf(props.tab)}>
        {(e) => (
          <li
            class="ol-row"
            classList={{ current: current() === e().id }}
            role="treeitem"
            aria-level={e().level}
            aria-current={current() === e().id ? "location" : undefined}
            data-id={e().id}
            style={{ "--lvl": e().level - 1 }}
            tabindex={stop() === e().id ? 0 : -1}
            onFocus={() => setFocused(e().id)}
            onClick={() => revealRegion(e().id)}
          >
            <Show when={e().pass !== undefined}>
              <span class="ol-verdict" classList={{ pass: e().pass, fail: !e().pass }}>
                <span aria-hidden="true">{e().pass ? "✓" : "✗"}</span>
                <span class="sr-only">{e().pass ? "Passes: " : "Fails: "}</span>
              </span>
            </Show>
            <Show when={e().number}>
              <span class="ol-num">{`${e().number} `}</span>
            </Show>
            <span class="ol-text">
              <Show when={e().label}>
                <span class="ol-label">{`${e().label} `}</span>
              </Show>
              <Show when={e().math}>
                <span class="ol-math" aria-hidden="true" innerHTML={e().math} />
                <span class="sr-only">{e().spoken}</span>
              </Show>
            </span>
          </li>
        )}
      </Index>
    </ul>
  );
}

/** What the sidebar shows when no notebook is open, with the notebook actions as its footer. */
export function DocumentOutline(props: {
  onNew: () => void;
  onOpen: () => void;
  recent: { path: string; name: string }[];
  onRecent: (path: string) => void;
}) {
  const empty = () => !countOf("headings") && !countOf("figures") && !countOf("checks");
  const onTabKeys = (e: KeyboardEvent) => {
    const to = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!to) return;
    e.preventDefault();
    const at = TABS.findIndex(([t]) => t === tab());
    const next = TABS[(at + to + TABS.length) % TABS.length][0];
    setTab(next);
    queueMicrotask(() => document.getElementById(`ol-tab-${next}`)?.focus());
  };
  return (
    <>
      <div class="ol">
        <Show
          when={!empty()}
          fallback={
            <p class="ol-hint">
              Nothing to outline yet. Headings, captioned figures and tables, and checks appear here as you write.
            </p>
          }
        >
          <div class="ol-tabs" role="tablist" aria-label="Outline" onKeyDown={onTabKeys}>
            {TABS.map(([t, name]) => (
              <button
                id={`ol-tab-${t}`}
                class="ol-tab"
                role="tab"
                aria-selected={tab() === t}
                aria-controls="ol-panel"
                tabindex={tab() === t ? 0 : -1}
                onClick={() => setTab(t)}
              >
                {name}
                <span class="ol-count" classList={{ fail: t === "checks" && failing().length > 0 }}>
                  {t === "checks" && failing().length ? `✗ ${failing().length}` : countOf(t)}
                </span>
              </button>
            ))}
          </div>
          <div id="ol-panel" class="ol-panel" role="tabpanel" aria-labelledby={`ol-tab-${tab()}`}>
            <Show when={countOf(tab())} fallback={<EmptyHint tab={tab()} />}>
              <Tree tab={tab()} />
            </Show>
          </div>
        </Show>
      </div>
      <div class="sidebar-foot ol-foot">
        <button class="nb-new" onClick={props.onNew}>
          New Notebook…
        </button>
        <button class="nb-new" onClick={props.onOpen}>
          Open Notebook…
        </button>
        <Show when={props.recent.length}>
          <p class="ol-recent-head">Recent</p>
          <For each={props.recent}>
            {(r) => (
              <button class="nb-new" title={r.path} onClick={() => props.onRecent(r.path)}>
                {r.name}
              </button>
            )}
          </For>
        </Show>
      </div>
    </>
  );
}
