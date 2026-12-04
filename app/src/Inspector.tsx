// Inspector: properties of the selected region, the document and its pages.
import { NOTE_SIDES, type NoteSide, noteSide, setNotePosition } from "./notePosition";
import { activeCell, colName, type Column, columnsOf, isSheet } from "./TableEditor";
import { createComputed, createSignal, For, type JSX, Match, on, Show, Switch, onCleanup } from "solid-js";
import { arrowFocus } from "./a11y";
import { pickAsset, setDocumentDisplay, setResultDisplay } from "./actions";
import { displayLabel, documentDisplay, ownDisplay, RESULT_DISPLAYS, type ResultDisplay } from "./resultDisplay";
import {
  type Background,
  type BandContent,
  type HeaderFooter as HeaderFooterModel,
  type HfSlot,
  HF_DEFAULT_SIZE,
  mirrored,
  PX_PER_MM,
  toPx,
} from "./pages";
import {
  commitEditing,
  flash,
  layout,
  localized,
  setDocTitle,
  state,
  updateDoc,
  updateRegion,
  withLocalized,
} from "./store";
import { DEFAULT_SIZE, PlotFields } from "./Plot";
import { DEFAULT_SIZE_3D, Plot3DFields } from "./Plot3D";
import { defaultLabel } from "./labels";
import type { Doc, Region } from "./types";
import {
  bodySize,
  defaultBodySize,
  type FontPreset,
  PRESETS,
  type PresetInfo,
  presetOf,
  SERIF_FONT,
  typeset,
  withTextStyle,
} from "./typography";

type Tab = "region" | "document" | "page";
const [tab, setTab] = createSignal<Tab>("region");
const lang = () => state.doc.meta?.lang;
export { setTab as setInspectorTab };

export function Field(props: { label: string; hint?: string; children: JSX.Element }) {
  return (
    <label class="insp-field">
      <span class="insp-label">{props.label}</span>
      {props.children}
    </label>
  );
}

/** Text field that commits on Enter or when it loses focus. */
export function Text(props: {
  value: string | undefined;
  placeholder?: string;
  mono?: boolean;
  /** For code that focuses this field (Add Note…). */
  name?: string;
  onCommit: (v: string) => void;
}) {
  return (
    <input
      class="insp-input"
      data-field={props.name}
      classList={{ mono: !!props.mono }}
      value={props.value ?? ""}
      placeholder={props.placeholder}
      spellcheck={false}
      onFocus={() => commitEditing()}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur();
        e.stopPropagation();
      }}
      onChange={(e) => props.onCommit(e.currentTarget.value.trim())}
    />
  );
}

export function Num(props: {
  value: number | undefined;
  placeholder?: string;
  step?: number;
  onCommit: (v: number | undefined) => void;
}) {
  return (
    <input
      class="insp-input num"
      type="number"
      step={props.step ?? 1}
      value={props.value ?? ""}
      placeholder={props.placeholder}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur();
        e.stopPropagation();
      }}
      onChange={(e) => {
        const v = e.currentTarget.value.trim();
        props.onCommit(v === "" ? undefined : Number(v));
      }}
    />
  );
}

export function Check(props: { checked: boolean; label: string; onChange: (v: boolean) => void }) {
  return (
    <label class="insp-check">
      <input type="checkbox" checked={props.checked} onChange={(e) => props.onChange(e.currentTarget.checked)} />
      {props.label}
    </label>
  );
}

export function Select<T extends string>(props: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <select class="insp-input" value={props.value} onChange={(e) => props.onChange(e.currentTarget.value as T)}>
      <For each={props.options}>{([v, label]) => <option value={v}>{label}</option>}</For>
    </select>
  );
}

/**
 * The document's typeface (typography.ts `PRESETS`): the bundled pairings, each option drawn in
 * its own face, or Custom…, a family typed by name. `value` is what `styles.body.font` holds (or
 * the new-document preference): empty for the default face. `plain` names the default when it
 * isn't the serif (documents of the first typography use the system's sans-serif).
 */
export function FontPicker(props: { value: string | undefined; onChange: (font: string) => void; plain?: string }) {
  // Custom… shows the family field before anything is typed in it
  const [customOpen, setCustomOpen] = createSignal(presetOf(props.value) === "custom");
  createComputed(
    on(
      () => props.value,
      (v) => setCustomOpen(presetOf(v) === "custom"),
      { defer: true },
    ),
  );
  const preset = (): FontPreset => (customOpen() ? "custom" : presetOf(props.value));
  const label = (p: PresetInfo) => (p.id === "serif" && props.plain ? props.plain : p.label);
  const sample = (p: PresetInfo) =>
    p.id === "serif" ? (props.plain ? undefined : `"${SERIF_FONT}"`) : p.font && `"${p.font}"`;
  return (
    <>
      <Field label="Font">
        <select
          class="insp-input"
          value={preset()}
          onChange={(e) => {
            const id = e.currentTarget.value as FontPreset;
            if (id === "custom") return setCustomOpen(true);
            setCustomOpen(false);
            props.onChange(PRESETS.find((p) => p.id === id)?.font ?? "");
          }}
        >
          <For each={PRESETS}>
            {(p) => (
              <option value={p.id} selected={p.id === preset()} style={{ "font-family": sample(p) }}>
                {label(p)}
              </option>
            )}
          </For>
        </select>
      </Field>
      <Show when={preset() === "custom"}>
        <Field label="Font family">
          <Text
            value={presetOf(props.value) === "custom" ? props.value : ""}
            placeholder="Arial"
            onCommit={(v) => {
              if (!v) setCustomOpen(false);
              props.onChange(v);
            }}
          />
        </Field>
        <p class="insp-hint">Uses the font installed on each reader's device; where it is missing, Quire Text.</p>
      </Show>
    </>
  );
}

/** The named tables of the document, for a choice's source. */
const namedTables = () =>
  layout()
    .list.filter((p) => isSheet(p.region) && String(p.region.name ?? "").trim())
    .map((p) => String(p.region.name).trim());

/**
 * A choice (Choice.tsx): its variable, where its options come from (a table, or a list written
 * here, one per line) and, if wanted, a second variable for the number of the option picked.
 */
function ChoiceFields(props: { r: Region }) {
  const id = () => props.r.id;
  const fromList = () => Array.isArray(props.r.options);
  const view = () => state.views[id()]?.choice;
  const tables = () => {
    const names = namedTables();
    const source = String(props.r.source ?? "").trim();
    return source && !names.includes(source) ? [...names, source] : names;
  };
  const columns = (): [string, string][] => {
    const v = view();
    const n = Math.max(v?.header.length ?? 0, ...(v?.options.map((o) => o.cells.length) ?? []), 1);
    return [...Array(n).keys()].map((c) => [
      String(c + 1),
      v?.header[c] ? `${c + 1} · ${v.header[c]}` : `Column ${c + 1}`,
    ]);
  };
  const setSource = (kind: "table" | "list") =>
    updateRegion(id(), (d) => {
      if (kind === "list") {
        const keys = view()?.options.map((o) => (o.label?.t === "Str" ? JSON.stringify(o.key) : o.key)) ?? [];
        d.options = keys.length ? keys : ["1", "2", "3"];
        delete d.source;
        delete d.column;
      } else {
        delete d.options;
        const first = namedTables()[0];
        if (first) d.source = first;
        else delete d.source;
      }
      delete d.value;
    });
  return (
    <>
      <Field label="Name">
        <Text value={props.r.name as string | undefined} mono onCommit={(v) => updateRegion(id(), { name: v })} />
      </Field>
      <Field label="Options from">
        <Select<"table" | "list">
          value={fromList() ? "list" : "table"}
          options={[
            ["table", "A table"],
            ["list", "A list written here"],
          ]}
          onChange={setSource}
        />
      </Field>
      <Show
        when={fromList()}
        fallback={
          <>
            <div class="insp-row">
              <Field label="Table">
                <Select<string>
                  value={String(props.r.source ?? "")}
                  options={[
                    ["", tables().length ? "Choose…" : "No named tables"],
                    ...tables().map((t): [string, string] => [t, t]),
                  ]}
                  onChange={(t) => updateRegion(id(), { source: t || undefined, value: undefined })}
                />
              </Field>
              <Field label="Shows column">
                <Select<string>
                  value={String(props.r.column ?? 1)}
                  options={columns()}
                  onChange={(c) => updateRegion(id(), { column: c === "1" ? undefined : Number(c), value: undefined })}
                />
              </Field>
            </div>
            <div class="insp-hint choice-hint">
              {`${String(props.r.name ?? "") || "The variable"} holds the row picked: [1] is its first column, [2] the next. Name a table in its Inspector to list it here.`}
            </div>
          </>
        }
      >
        <Field label="Options">
          <textarea
            class="insp-input mono choice-options-field"
            rows={Math.min(8, Math.max(3, (props.r.options as string[]).length + 1))}
            spellcheck={false}
            value={(props.r.options as string[]).join("\n")}
            onFocus={() => commitEditing()}
            onKeyDown={(e) => e.stopPropagation()}
            onChange={(e) => {
              const lines = e.currentTarget.value
                .split("\n")
                .map((l) => l.trim())
                .filter(Boolean);
              updateRegion(id(), (d) => {
                d.options = lines;
              });
            }}
          />
        </Field>
        <div class="insp-hint choice-hint">
          One per line, with units if they have them (12 mm). Words in quotes: "S355".
        </div>
      </Show>
      <Field label="Number of the option as">
        <Text
          value={props.r.index as string | undefined}
          mono
          placeholder="none"
          onCommit={(v) => updateRegion(id(), { index: v || undefined })}
        />
      </Field>
      <div class="insp-hint choice-hint">
        {fromList()
          ? "Its place in the list, from 1."
          : "Its row in the table, header included, so table[i, 3] reads that row."}
      </div>
      <Field label="Note">
        <Text value={props.r.note} name="note" onCommit={(v) => updateRegion(id(), { note: v || undefined })} />
      </Field>
      <Check
        checked={!!props.r.disabled}
        label="Exclude from calculation"
        onChange={(on) => updateRegion(id(), { disabled: on || undefined })}
      />
    </>
  );
}

/** The selected column of a table being edited (or the first one). */
function ColumnFields(props: { r: Region }) {
  const c = () => (state.editing === props.r.id ? activeCell().c : 0);
  const col = (): Column => columnsOf(props.r)[c()] ?? {};
  const set = (patch: Partial<Column>) =>
    updateRegion(props.r.id, (d) => {
      const list = [...((d.columns as Column[] | undefined) ?? [])];
      while (list.length <= c()) list.push({});
      const next: Column = { ...list[c()], ...patch };
      for (const k of Object.keys(next) as (keyof Column)[])
        if (next[k] === undefined || next[k] === "") delete next[k];
      list[c()] = next;
      d.columns = list;
    });
  return (
    <div class="insp-sub">
      <div class="insp-subtitle">Column {colName(c())}</div>
      <div class="insp-row">
        <Field label="Align">
          <Select<string>
            value={col().align ?? ""}
            options={[
              ["", "Automatic"],
              ["left", "Left"],
              ["center", "Centre"],
              ["right", "Right"],
            ]}
            onChange={(v) => set({ align: (v || undefined) as Column["align"] })}
          />
        </Field>
        <Field label="Width">
          <Num value={col().width} placeholder="auto" onCommit={(v) => set({ width: v })} />
        </Field>
      </div>
      <div class="insp-row">
        <Field label="Unit" hint="e.g. kN, MPa">
          <Text
            value={col().unit}
            mono
            placeholder="automatic"
            onCommit={(v) => set({ unit: v.trim() || undefined })}
          />
        </Field>
        <Field label="Decimals">
          <Num value={col().decimals} placeholder="table" onCommit={(v) => set({ decimals: v })} />
        </Field>
      </div>
    </div>
  );
}

export function Section(props: { title: string; children: JSX.Element }) {
  return (
    <section class="insp-section">
      <h3>{props.title}</h3>
      {props.children}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Region
// ---------------------------------------------------------------------------

function CaptionFields(props: { r: Region }) {
  return (
    <Section title="Caption">
      <Check
        checked={!!props.r.caption}
        label="Show a numbered caption"
        onChange={(on) =>
          updateRegion(props.r.id, { caption: on ? { text: "Caption", position: "below" } : undefined })
        }
      />
      <Show when={props.r.caption}>
        <Field label="Text">
          <Text
            value={localized(props.r.caption!.text, lang())}
            onCommit={(v) =>
              updateRegion(props.r.id, {
                caption: { ...props.r.caption!, text: withLocalized(props.r.caption!.text, v, lang()) },
              })
            }
          />
        </Field>
        <Field label="Position">
          <Select
            value={props.r.caption!.position ?? "below"}
            options={[
              ["above", "Above"],
              ["below", "Below"],
            ]}
            onChange={(v) => updateRegion(props.r.id, { caption: { ...props.r.caption!, position: v } })}
          />
        </Field>
      </Show>
    </Section>
  );
}

function DisplayFields(props: { r: Region }) {
  return (
    <div class="insp-row">
      <Field label="Result unit" hint="e.g. kN, kgf/m^2, mm">
        <Text
          value={props.r.display?.unit}
          mono
          placeholder="automatic"
          onCommit={(v) =>
            updateRegion(props.r.id, (d) => {
              d.display = { ...d.display, unit: v || undefined };
              if (!d.display.unit) delete d.display.unit;
              if (!Object.keys(d.display).length) delete d.display;
            })
          }
        />
      </Field>
      <Field label="Decimals">
        <Num
          value={props.r.display?.decimals}
          placeholder="document"
          onCommit={(v) =>
            updateRegion(props.r.id, (d) => {
              d.display = { ...d.display, decimals: v };
              if (d.display.decimals === undefined) delete d.display.decimals;
              if (!Object.keys(d.display).length) delete d.display;
            })
          }
        />
      </Field>
    </div>
  );
}

/** The options of a result display list: each with its example (resultDisplay.ts). */
const DISPLAY_OPTIONS: [ResultDisplay, string][] = RESULT_DISPLAYS.map((c) => [c.mode, `${c.label}: ${c.example}`]);

/** Region ▸ Display: the document's default, or one of the five for this formula (#188). */
function ResultDisplayField(props: { r: Region }) {
  const own = () => ownDisplay(props.r) ?? "document";
  return (
    <Field label="Display" hint="How the result shows when the formula isn't being edited">
      <Select<ResultDisplay | "document">
        value={own()}
        options={[["document", `Document default (${displayLabel(documentDisplay(state.doc))})`], ...DISPLAY_OPTIONS]}
        onChange={(v) => setResultDisplay([props.r.id], v === "document" ? undefined : v)}
      />
    </Field>
  );
}

function RegionTab() {
  const selected = () => (state.selection.length === 1 ? layout().byId.get(state.selection[0])?.region : undefined);
  return (
    <Show
      when={selected()}
      fallback={
        <p class="insp-empty">
          {state.selection.length > 1
            ? `${state.selection.length} regions selected. Use the format bar to align or distribute them.`
            : "Select a region to see its properties."}
        </p>
      }
    >
      {(r) => (
        <>
          <Section
            title={
              {
                math: "Math",
                text: "Text",
                image: "Image",
                table: "Table",
                area: "Area",
                toc: "Contents",
                solve: "Solve Block",
                choice: "Choice",
                pagebreak: "Page Break",
                plot2d: "Plot",
                plot3d: "3D Plot",
              }[r().kind] ?? r().kind
            }
          >
            <div class="insp-row">
              <Field label="X">
                <Num value={r().at[0]} onCommit={(v) => updateRegion(r().id, { at: [v ?? 0, r().at[1]] })} />
              </Field>
              <Field label="Y">
                <Num value={r().at[1]} onCommit={(v) => updateRegion(r().id, { at: [r().at[0], v ?? 0] })} />
              </Field>
            </div>
            <Switch>
              <Match when={r().kind === "math"}>
                <Field label="Expression">
                  <Text value={r().expr} mono onCommit={(v) => updateRegion(r().id, { expr: v })} />
                </Field>
                <Check
                  checked={!!r().show}
                  label="Show the result"
                  onChange={(on) => updateRegion(r().id, { show: on ? "value" : undefined })}
                />
                <Show when={r().show}>
                  <ResultDisplayField r={r()} />
                </Show>
                <DisplayFields r={r()} />
                <Field label="Note" hint="Shown beside the result">
                  <Text value={r().note} name="note" onCommit={(v) => updateRegion(r().id, { note: v || undefined })} />
                </Field>
                <Show when={r().note}>
                  <Field label="Note position" hint="Or drag the note to another side">
                    <Select<NoteSide>
                      value={noteSide(r().notePosition)}
                      options={NOTE_SIDES}
                      onChange={(side) => setNotePosition(r().id, side)}
                    />
                  </Field>
                </Show>
                <Check
                  checked={!!r().disabled}
                  label="Exclude from calculation"
                  onChange={(on) => updateRegion(r().id, { disabled: on || undefined })}
                />
              </Match>
              <Match when={r().kind === "choice"}>
                <ChoiceFields r={r()} />
              </Match>
              <Match when={r().kind === "solve"}>
                <Check
                  checked={r().show === "value"}
                  label="Show the result"
                  onChange={(on) => updateRegion(r().id, { show: on ? "value" : undefined })}
                />
                <DisplayFields r={r()} />
                <Check
                  checked={!!r().disabled}
                  label="Exclude from calculation"
                  onChange={(on) => updateRegion(r().id, { disabled: on || undefined })}
                />
              </Match>
              <Match when={r().kind === "text"}>
                <Field label="Width" hint="Empty = grow to the page edge">
                  <Num value={r().width} placeholder="auto" onCommit={(v) => updateRegion(r().id, { width: v })} />
                </Field>
                <Field label="Font size (pt)">
                  <Num
                    value={r().style?.size}
                    placeholder={String(bodySize(state.doc))}
                    step={0.5}
                    onCommit={(v) =>
                      updateRegion(r().id, (d) => {
                        d.style = { ...d.style, size: v };
                        if (d.style.size === undefined) delete d.style.size;
                        if (!Object.keys(d.style).length) delete d.style;
                      })
                    }
                  />
                </Field>
              </Match>
              <Match when={r().kind === "image"}>
                <div class="insp-row">
                  <Field label="Width">
                    <Num
                      value={r().size?.[0]}
                      onCommit={(v) =>
                        v &&
                        updateRegion(r().id, {
                          size: [v, Math.round((v * (r().size?.[1] ?? 1)) / (r().size?.[0] ?? 1))],
                        })
                      }
                    />
                  </Field>
                  <Field label="Height">
                    <Num
                      value={r().size?.[1]}
                      onCommit={(v) => v && updateRegion(r().id, { size: [r().size?.[0] ?? v, v] })}
                    />
                  </Field>
                </div>
              </Match>
              <Match when={isSheet(r())}>
                <Field label="Name" hint="Math below can use it: name[row, column]; other tables: name!B2">
                  <Text
                    value={r().name as string | undefined}
                    mono
                    placeholder="none"
                    onCommit={(v) => updateRegion(r().id, { name: v.trim() || undefined })}
                  />
                </Field>
                <Check
                  checked={!!r().header?.row}
                  label="First row is a header"
                  onChange={(on) => updateRegion(r().id, { header: { ...r().header, row: on } })}
                />
                <Check
                  checked={!!r().header?.column}
                  label="First column is a header"
                  onChange={(on) => updateRegion(r().id, { header: { ...r().header, column: on } })}
                />
                <div class="insp-row">
                  <Field label="Decimals" hint="For the whole table">
                    <Num
                      value={r().display?.decimals}
                      placeholder="document"
                      onCommit={(v) =>
                        updateRegion(r().id, (d) => {
                          d.display = { ...d.display, decimals: v };
                          if (d.display.decimals === undefined) delete d.display.decimals;
                          if (!Object.keys(d.display).length) delete d.display;
                        })
                      }
                    />
                  </Field>
                </div>
                <ColumnFields r={r()} />
              </Match>
              <Match when={r().kind === "table"}>
                <Field label="Matrix shown" hint="Any expression giving a matrix">
                  <Text value={r().source ?? ""} mono onCommit={(v) => updateRegion(r().id, { source: v })} />
                </Field>
                <Check
                  checked={!!r().header?.row}
                  label="First row is a header"
                  onChange={(on) => updateRegion(r().id, { header: { ...r().header, row: on } })}
                />
                <Check
                  checked={!!r().header?.column}
                  label="First column is a header"
                  onChange={(on) => updateRegion(r().id, { header: { ...r().header, column: on } })}
                />
              </Match>
              <Match when={r().kind === "area"}>
                <Field label="Title">
                  <Text
                    value={localized(r().title, lang())}
                    onCommit={(v) => updateRegion(r().id, { title: withLocalized(r().title, v, lang()) })}
                  />
                </Field>
                <Field label="Height">
                  <Num value={r().height} onCommit={(v) => updateRegion(r().id, { height: v })} />
                </Field>
                <Check
                  checked={!!r().collapsed}
                  label="Collapsed"
                  onChange={(on) => updateRegion(r().id, { collapsed: on || undefined })}
                />
              </Match>
              <Match when={r().kind === "plot2d"}>
                <div class="insp-row">
                  <Field label="Width">
                    <Num
                      value={(r().size ?? DEFAULT_SIZE)[0]}
                      onCommit={(v) => v && updateRegion(r().id, { size: [v, (r().size ?? DEFAULT_SIZE)[1]] })}
                    />
                  </Field>
                  <Field label="Height">
                    <Num
                      value={(r().size ?? DEFAULT_SIZE)[1]}
                      onCommit={(v) => v && updateRegion(r().id, { size: [(r().size ?? DEFAULT_SIZE)[0], v] })}
                    />
                  </Field>
                </div>
                <PlotFields r={r()} />
              </Match>
              <Match when={r().kind === "plot3d"}>
                <div class="insp-row">
                  <Field label="Width">
                    <Num
                      value={(r().size ?? DEFAULT_SIZE_3D)[0]}
                      onCommit={(v) => v && updateRegion(r().id, { size: [v, (r().size ?? DEFAULT_SIZE_3D)[1]] })}
                    />
                  </Field>
                  <Field label="Height">
                    <Num
                      value={(r().size ?? DEFAULT_SIZE_3D)[1]}
                      onCommit={(v) => v && updateRegion(r().id, { size: [(r().size ?? DEFAULT_SIZE_3D)[0], v] })}
                    />
                  </Field>
                </div>
                <Plot3DFields r={r()} />
              </Match>
              <Match when={r().kind === "toc"}>
                <Field label="Lists">
                  <Select
                    value={(r().of as "headings" | "figures" | "tables" | "checks") ?? "headings"}
                    options={[
                      ["headings", "Headings (table of contents)"],
                      ["figures", "Figures"],
                      ["tables", "Tables"],
                      ["checks", "Checks (pass / fail)"],
                    ]}
                    onChange={(v) => updateRegion(r().id, { of: v })}
                  />
                </Field>
                <Field label="Title">
                  <Text value={String(r().title ?? "")} onCommit={(v) => updateRegion(r().id, { title: v })} />
                </Field>
              </Match>
            </Switch>
          </Section>
          <Show when={["image", "table", "plot2d", "plot3d"].includes(r().kind)}>
            <CaptionFields r={r()} />
          </Show>
        </>
      )}
    </Show>
  );
}

// ---------------------------------------------------------------------------
// Document
// ---------------------------------------------------------------------------

export const LANGS: [string, string][] = [
  ["en-US", "English (US)"],
  ["en-GB", "English (UK)"],
  ["pt-BR", "Português (Brasil)"],
  ["pt-PT", "Português (Portugal)"],
  ["es", "Español"],
  ["fr", "Français"],
  ["de", "Deutsch"],
  ["it", "Italiano"],
];

function setPath(d: Doc, path: string[], value: unknown) {
  let obj = d as Record<string, unknown>;
  for (const k of path.slice(0, -1)) {
    if (typeof obj[k] !== "object" || obj[k] === null) obj[k] = {};
    obj = obj[k] as Record<string, unknown>;
  }
  const last = path[path.length - 1];
  if (value === undefined || value === "") delete obj[last];
  else obj[last] = value;
}

const set = (path: string[]) => (value: unknown) => updateDoc((d) => setPath(d, path, value));

/** The document's styles replaced, the key left out when nothing is left in them. */
function setStyles(d: Doc, styles: Doc["styles"]) {
  if (styles) d.styles = styles;
  else delete d.styles;
}

function DocumentTab() {
  const meta = () => state.doc.meta ?? {};
  const display = () => (state.doc.settings as { display?: Record<string, unknown> } | undefined)?.display ?? {};
  const units = () => (state.doc.settings as { units?: Record<string, unknown> } | undefined)?.units ?? {};
  const numbering = () => state.doc.styles?.numbering ?? {};
  return (
    <>
      <Section title="Properties">
        <Field label="Title">
          <Text value={localized(meta().title, lang())} onCommit={setDocTitle} />
        </Field>
        <Field label="Authors" hint="Comma-separated">
          <Text
            value={((meta().authors as string[] | undefined) ?? []).join(", ")}
            onCommit={(v) =>
              set(["meta", "authors"])(
                v
                  ? v
                      .split(",")
                      .map((a) => a.trim())
                      .filter(Boolean)
                  : undefined,
              )
            }
          />
        </Field>
        <Field label="Company">
          <Text value={meta().company as string | undefined} onCommit={set(["meta", "company"])} />
        </Field>
        <Field label="Language" hint="Dates, decimal separators, numbering words">
          <Select value={(meta().lang as string) ?? "en-US"} options={LANGS} onChange={set(["meta", "lang"])} />
        </Field>
      </Section>
      <Section title="Typography">
        <FontPicker
          value={state.doc.styles?.body?.font}
          plain={typeset(state.doc) ? undefined : "Default (system sans-serif)"}
          onChange={(font) => updateDoc((d) => setStyles(d, withTextStyle(d.styles, "body", "font", font)))}
        />
        <Field label="Size (pt)">
          <Num
            value={state.doc.styles?.body?.size}
            placeholder={String(defaultBodySize(state.doc))}
            step={0.5}
            onCommit={(v) =>
              updateDoc((d) => setStyles(d, withTextStyle(d.styles, "body", "size", v && v > 0 ? v : undefined)))
            }
          />
        </Field>
      </Section>
      <Section title="Results">
        <Field label="Display" hint="For every formula that shows a result and has no display of its own">
          <Select<ResultDisplay>
            value={documentDisplay(state.doc)}
            options={DISPLAY_OPTIONS}
            onChange={setDocumentDisplay}
          />
        </Field>
        <Field label="Units">
          <Select
            value={display().resultUnits === "working" ? "working" : "si"}
            options={[
              ["working", "As written (54 kN·m)"],
              ["si", "SI (54000 J)"],
            ]}
            onChange={(v) => set(["settings", "display", "resultUnits"])(v === "working" ? "working" : undefined)}
          />
        </Field>
        <div class="insp-row">
          <Field label="Decimals">
            <Num
              value={display().decimals as number | undefined}
              placeholder="4"
              onCommit={set(["settings", "display", "decimals"])}
            />
          </Field>
          <Field label="Scientific from 10^">
            <Num
              value={display().exponentialThreshold as number | undefined}
              placeholder="5"
              onCommit={set(["settings", "display", "exponentialThreshold"])}
            />
          </Field>
        </div>
        <Field label="Notation">
          <Select
            value={(display().notation as string | undefined) ?? "auto"}
            options={[
              ["auto", "Automatic (12500, 1.25×10⁷)"],
              ["engineering", "Engineering (12.5×10³)"],
              ["prefix", "SI prefixes (12.5 kN, 4 mm)"],
            ]}
            onChange={(v) => set(["settings", "display", "notation"])(v === "auto" ? undefined : v)}
          />
        </Field>
        <Field label="Significant figures" hint="Instead of a number of decimals">
          <Num
            value={display().sigFigs as number | undefined}
            placeholder="off"
            onCommit={(v) => set(["settings", "display", "sigFigs"])(v && v > 0 ? v : undefined)}
          />
        </Field>
        <Check
          checked={!!display().trailingZeros}
          label="Keep trailing zeros (2.50)"
          onChange={(on) => set(["settings", "display", "trailingZeros"])(on || undefined)}
        />
        <Check
          checked={!!display().groupDigits}
          label="Group digits (12 500)"
          onChange={(on) => set(["settings", "display", "groupDigits"])(on || undefined)}
        />
        {/* documents imported from SMath write every unit quoted; a bare name is a variable */}
        <Show when={units().marked !== undefined}>
          <Check
            checked={units().marked === true}
            label="SMath names ('m is a unit, m a variable)"
            onChange={(on) => set(["settings", "units", "marked"])(on)}
          />
        </Show>
      </Section>
      <Section title="Numbering">
        <Check
          checked={numbering().headings !== ""}
          label="Number headings (1, 1.1, 1.1.1)"
          onChange={(on) => set(["styles", "numbering", "headings"])(on ? "1.1" : "")}
        />
        <Field label="Figure captions" hint="{n} is the number; empty follows the language">
          <Text
            value={numbering().figures ?? undefined}
            placeholder={defaultLabel("figure")}
            onCommit={(v) => set(["styles", "numbering", "figures"])(v || undefined)}
          />
        </Field>
        <Field label="Table captions">
          <Text
            value={numbering().tables ?? undefined}
            placeholder={defaultLabel("table")}
            onCommit={(v) => set(["styles", "numbering", "tables"])(v || undefined)}
          />
        </Field>
        <Field label="References to headings" hint="How a cross-reference to a heading reads">
          <Text
            value={numbering().sections ?? undefined}
            placeholder={defaultLabel("section")}
            onCommit={(v) => set(["styles", "numbering", "sections"])(v || undefined)}
          />
        </Field>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

const FIELDS = "{page}, {pages}, {date}, {title}…";

function mm(v: string | number | undefined, fallback: number): number {
  return Math.round((toPx(v, fallback * PX_PER_MM) / PX_PER_MM) * 10) / 10;
}

const SLOT_LABEL: [HfSlot, string][] = [
  ["left", "Left"],
  ["center", "Centre"],
  ["right", "Right"],
];

/** A band's image (the band's own, or its even pages'): where it sits and how high. */
function BandImageFields(props: { path: string[]; content: BandContent | undefined; label: string }) {
  const img = () => props.content?.image;
  const add = async () => {
    try {
      const src = await pickAsset();
      if (src) set([...props.path, "image"])({ src, slot: "left" });
    } catch (e) {
      flash(String(e instanceof Error ? e.message : e));
    }
  };
  return (
    <Show
      when={img()}
      fallback={
        <button class="insp-button insp-hf-add" onClick={() => void add()}>
          Add {props.label.toLowerCase()}…
        </button>
      }
    >
      <div class="insp-bg">
        <Show when={state.assets[img()!.src]}>
          <img class="insp-hf-image" src={state.assets[img()!.src]} alt="" />
        </Show>
        <div class="insp-bg-fields">
          <div class="insp-row">
            <Field label="Position">
              <Select
                value={img()!.slot ?? "left"}
                options={SLOT_LABEL}
                onChange={(v) => set([...props.path, "image", "slot"])(v === "left" ? undefined : v)}
              />
            </Field>
            <Field label="Height mm">
              <Num
                value={img()!.height === undefined ? undefined : mm(img()!.height, 0)}
                placeholder="Fit"
                step={0.5}
                onCommit={(v) => set([...props.path, "image", "height"])(v === undefined ? undefined : `${v}mm`)}
              />
            </Field>
          </div>
          <button class="insp-link" onClick={() => set([...props.path, "image"])(undefined)}>
            Remove {props.label.toLowerCase()}
          </button>
        </div>
      </div>
    </Show>
  );
}

/** Everything about a header or a footer: slots, even pages, type, line, distance, image. */
function HeaderFooterFields(props: { which: "header" | "footer" }) {
  const name = props.which === "header" ? "Header" : "Footer";
  const hf = () => (state.doc.page?.[props.which] as HeaderFooterModel | undefined) ?? {};
  const path = ["page", props.which];
  const first = () => (state.doc.page?.firstPage as { header?: boolean; footer?: boolean } | undefined) ?? {};
  const slots = (prefix: string, at: string[], c: () => BandContent | undefined) => (
    <For each={SLOT_LABEL}>
      {([slot]) => (
        <Field label={`${prefix} ${slot === "center" ? "center" : slot}`}>
          <Text value={c()?.[slot]} placeholder={FIELDS} onCommit={set([...at, slot])} />
        </Field>
      )}
    </For>
  );
  return (
    <>
      {slots(name, path, hf)}
      <Check
        checked={first()[props.which] === false}
        label={`No ${props.which} on the first page`}
        onChange={(on) => set(["page", "firstPage", props.which])(on ? false : undefined)}
      />
      <Check
        checked={!!hf().even}
        label="Different odd and even pages"
        onChange={(on) => updateDoc((d) => setPath(d, [...path, "even"], on ? mirrored(hf()) : undefined))}
      />
      <Show when={hf().even}>{slots(`Even ${props.which}`, [...path, "even"], () => hf().even)}</Show>
      <div class="insp-row">
        <Field label="Size pt">
          <Num
            value={hf().size}
            placeholder={String(HF_DEFAULT_SIZE)}
            step={0.5}
            onCommit={(v) => set([...path, "size"])(v && v > 0 ? v : undefined)}
          />
        </Field>
        <Field label={props.which === "header" ? "From top mm" : "From bottom mm"}>
          <Num
            value={hf().distance === undefined ? undefined : mm(hf().distance, 0)}
            placeholder="Centred"
            step={0.5}
            onCommit={(v) => set([...path, "distance"])(v === undefined ? undefined : `${v}mm`)}
          />
        </Field>
      </div>
      <Check checked={!!hf().bold} label="Bold" onChange={(on) => set([...path, "bold"])(on || undefined)} />
      <Check
        checked={!!hf().rule}
        label={props.which === "header" ? "Line under the header" : "Line over the footer"}
        onChange={(on) => set([...path, "rule"])(on ? {} : undefined)}
      />
      <Show when={hf().rule}>
        <div class="insp-row">
          <Field label="Line pt">
            <Num
              value={hf().rule?.width === undefined ? undefined : Math.round(toPx(hf().rule!.width, 0) * 75) / 100}
              placeholder="0.5"
              step={0.25}
              onCommit={(v) => set([...path, "rule", "width"])(v && v > 0 ? `${v}pt` : undefined)}
            />
          </Field>
          <Field label="Line colour">
            <Text
              value={hf().rule?.color}
              placeholder="As the text"
              mono
              onCommit={(v) => set([...path, "rule", "color"])(/^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : undefined)}
            />
          </Field>
        </div>
      </Show>
      <BandImageFields path={path} content={hf()} label="Image" />
      <Show when={hf().even}>
        <BandImageFields path={[...path, "even"]} content={hf().even} label="Even page image" />
      </Show>
    </>
  );
}

function PageTab(props: { onAddBackground: () => void }) {
  const page = () => state.doc.page ?? {};
  const margins = () => (page().margins ?? {}) as Record<string, string | number>;
  const backgrounds = () => (page().backgrounds as Background[] | undefined) ?? [];
  return (
    <>
      <Section title="Paper">
        <div class="insp-row">
          <Field label="Size">
            <Select
              value={typeof page().paper === "string" ? (page().paper as string) : "A4"}
              options={["A4", "A3", "A5", "Letter", "Legal"].map((p) => [p, p] as [string, string])}
              onChange={set(["page", "paper"])}
            />
          </Field>
          <Field label="Orientation">
            <Select
              value={(page().orientation as string) ?? "portrait"}
              options={[
                ["portrait", "Portrait"],
                ["landscape", "Landscape"],
              ]}
              onChange={(v) => set(["page", "orientation"])(v === "portrait" ? undefined : v)}
            />
          </Field>
        </div>
        <div class="insp-row four">
          <For each={["top", "bottom", "left", "right"]}>
            {(side) => (
              <Field label={`${side[0].toUpperCase()}${side.slice(1)} mm`}>
                <Num
                  value={mm(margins()[side], 20)}
                  step={0.5}
                  onCommit={(v) => set(["page", "margins", side])(v === undefined ? undefined : `${v}mm`)}
                />
              </Field>
            )}
          </For>
        </div>
      </Section>
      <Section title="Header">
        <HeaderFooterFields which="header" />
      </Section>
      <Section title="Footer">
        <HeaderFooterFields which="footer" />
      </Section>
      <Section title="Page numbers">
        <Field label="First page number">
          <Num
            value={(page().pageNumber as { start?: number } | undefined)?.start}
            placeholder="1"
            onCommit={set(["page", "pageNumber", "start"])}
          />
        </Field>
      </Section>
      <Section title="Backgrounds">
        <For each={backgrounds()}>
          {(b, i) => (
            <div class="insp-bg">
              <Show when={state.assets[b.src]}>
                <img src={state.assets[b.src]} alt="" />
              </Show>
              <div class="insp-bg-fields">
                <Field label="Pages" hint="all, 1, 2-4, odd, even">
                  <Text
                    value={b.pages ?? "all"}
                    onCommit={(v) => updateDoc((d) => ((d.page!.backgrounds as Background[])[i()].pages = v || "all"))}
                  />
                </Field>
                <Select
                  value={b.fit ?? "margins"}
                  options={[
                    ["margins", "Fit inside margins"],
                    ["page", "Fill the page"],
                  ]}
                  onChange={(v) => updateDoc((d) => ((d.page!.backgrounds as Background[])[i()].fit = v))}
                />
                <button
                  class="insp-link"
                  onClick={() => updateDoc((d) => (d.page!.backgrounds as Background[]).splice(i(), 1))}
                >
                  Remove
                </button>
              </div>
            </div>
          )}
        </For>
        <button class="insp-button" onClick={props.onAddBackground}>
          Add background image…
        </button>
      </Section>
    </>
  );
}

export function Inspector(props: { collapsed?: boolean; onAddBackground: () => void }) {
  // the shell stays for the slide; what is inside is built only while open or sliding shut,
  // so a closed inspector doesn't follow every keystroke and selection
  const [rendered, setRendered] = createSignal(!props.collapsed);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const settle = () => {
    clearTimeout(timer);
    if (props.collapsed) setRendered(false);
  };
  createComputed(() => {
    clearTimeout(timer);
    if (!props.collapsed) setRendered(true);
    else if (matchMedia("(prefers-reduced-motion: reduce)").matches) setRendered(false);
    else timer = setTimeout(settle, 300);
  });
  onCleanup(() => clearTimeout(timer));
  return (
    <aside
      class="inspector"
      classList={{ collapsed: !!props.collapsed }}
      aria-label="Inspector"
      aria-hidden={props.collapsed || undefined}
      inert={props.collapsed || undefined}
      onPointerDown={(e) => e.stopPropagation()}
      onTransitionEnd={(e) => {
        if (e.target === e.currentTarget && e.propertyName === "margin-right") settle();
      }}
    >
      <Show when={rendered()}>
        <div
          class="insp-tabs"
          role="tablist"
          aria-label="Properties of"
          onKeyDown={(e) => {
            // arrows move between the tabs and open the one they land on
            const tabs = [...e.currentTarget.querySelectorAll<HTMLElement>("[role=tab]")];
            if (arrowFocus(e, tabs, "horizontal")) (document.activeElement as HTMLElement).click();
          }}
        >
          <For
            each={
              [
                ["region", "Region"],
                ["document", "Document"],
                ["page", "Page"],
              ] as [Tab, string][]
            }
          >
            {([t, label]) => (
              <button
                classList={{ on: tab() === t }}
                role="tab"
                id={`insp-tab-${t}`}
                aria-selected={tab() === t}
                aria-controls="insp-panel"
                tabIndex={tab() === t ? 0 : -1}
                onClick={() => setTab(t)}
              >
                {label}
              </button>
            )}
          </For>
        </div>
        <div class="insp-body" id="insp-panel" role="tabpanel" aria-labelledby={`insp-tab-${tab()}`}>
          <Switch>
            <Match when={tab() === "region"}>
              <RegionTab />
            </Match>
            <Match when={tab() === "document"}>
              <DocumentTab />
            </Match>
            <Match when={tab() === "page"}>
              <PageTab onAddBackground={props.onAddBackground} />
            </Match>
          </Switch>
        </div>
      </Show>
    </aside>
  );
}
