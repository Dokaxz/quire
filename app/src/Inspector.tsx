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
import { type Key, t } from "./i18n";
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
  const label = (p: PresetInfo) => (p.id === "serif" && props.plain ? props.plain : t(p.key));
  const sample = (p: PresetInfo) =>
    p.id === "serif" ? (props.plain ? undefined : `"${SERIF_FONT}"`) : p.font && `"${p.font}"`;
  return (
    <>
      <Field label={t("inspector.font")}>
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
        <Field label={t("inspector.fontFamily")}>
          <Text
            value={presetOf(props.value) === "custom" ? props.value : ""}
            placeholder="Arial" // i18n-ignore
            onCommit={(v) => {
              if (!v) setCustomOpen(false);
              props.onChange(v);
            }}
          />
        </Field>
        <p class="insp-hint">{t("inspector.fontCustomHint")}</p>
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
      v?.header[c] ? `${c + 1} · ${v.header[c]}` : t("inspector.columnNumber", { n: c + 1 }),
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
      <Field label={t("inspector.name")}>
        <Text value={props.r.name as string | undefined} mono onCommit={(v) => updateRegion(id(), { name: v })} />
      </Field>
      <Field label={t("inspector.optionsFrom")}>
        <Select<"table" | "list">
          value={fromList() ? "list" : "table"}
          options={[
            ["table", t("inspector.optionsFromTable")],
            ["list", t("inspector.optionsFromList")],
          ]}
          onChange={setSource}
        />
      </Field>
      <Show
        when={fromList()}
        fallback={
          <>
            <div class="insp-row">
              <Field label={t("inspector.table")}>
                <Select<string>
                  value={String(props.r.source ?? "")}
                  options={[
                    ["", tables().length ? t("inspector.choose") : t("inspector.noNamedTables")],
                    ...tables().map((t): [string, string] => [t, t]),
                  ]}
                  onChange={(t) => updateRegion(id(), { source: t || undefined, value: undefined })}
                />
              </Field>
              <Field label={t("inspector.showsColumn")}>
                <Select<string>
                  value={String(props.r.column ?? 1)}
                  options={columns()}
                  onChange={(c) => updateRegion(id(), { column: c === "1" ? undefined : Number(c), value: undefined })}
                />
              </Field>
            </div>
            <div class="insp-hint choice-hint">
              {t("inspector.choiceTableHint", { name: String(props.r.name ?? "") || t("inspector.theVariable") })}
            </div>
          </>
        }
      >
        <Field label={t("inspector.options")}>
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
        <div class="insp-hint choice-hint">{t("inspector.choiceListHint")}</div>
      </Show>
      <Field label={t("inspector.optionNumberAs")}>
        <Text
          value={props.r.index as string | undefined}
          mono
          placeholder={t("inspector.none")}
          onCommit={(v) => updateRegion(id(), { index: v || undefined })}
        />
      </Field>
      <div class="insp-hint choice-hint">
        {fromList() ? t("inspector.optionNumberListHint") : t("inspector.optionNumberTableHint")}
      </div>
      <Field label={t("inspector.note")}>
        <Text value={props.r.note} name="note" onCommit={(v) => updateRegion(id(), { note: v || undefined })} />
      </Field>
      <Check
        checked={!!props.r.disabled}
        label={t("inspector.exclude")}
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
      <div class="insp-subtitle">{t("inspector.column", { name: colName(c()) })}</div>
      <div class="insp-row">
        <Field label={t("inspector.align")}>
          <Select<string>
            value={col().align ?? ""}
            options={[
              ["", t("inspector.automatic")],
              ["left", t("inspector.left")],
              ["center", t("inspector.centre")],
              ["right", t("inspector.right")],
            ]}
            onChange={(v) => set({ align: (v || undefined) as Column["align"] })}
          />
        </Field>
        <Field label={t("inspector.width")}>
          <Num value={col().width} placeholder={t("inspector.auto")} onCommit={(v) => set({ width: v })} />
        </Field>
      </div>
      <div class="insp-row">
        <Field label={t("inspector.unit")} hint={t("inspector.unitHint")}>
          <Text
            value={col().unit}
            mono
            placeholder={t("inspector.automaticLower")}
            onCommit={(v) => set({ unit: v.trim() || undefined })}
          />
        </Field>
        <Field label={t("inspector.decimals")}>
          <Num value={col().decimals} placeholder={t("inspector.tableLower")} onCommit={(v) => set({ decimals: v })} />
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
    <Section title={t("inspector.caption")}>
      <Check
        checked={!!props.r.caption}
        label={t("inspector.showCaption")}
        onChange={(on) =>
          updateRegion(props.r.id, { caption: on ? { text: "Caption", position: "below" } : undefined })
        }
      />
      <Show when={props.r.caption}>
        <Field label={t("inspector.text")}>
          <Text
            value={localized(props.r.caption!.text, lang())}
            onCommit={(v) =>
              updateRegion(props.r.id, {
                caption: { ...props.r.caption!, text: withLocalized(props.r.caption!.text, v, lang()) },
              })
            }
          />
        </Field>
        <Field label={t("inspector.position")}>
          <Select
            value={props.r.caption!.position ?? "below"}
            options={[
              ["above", t("inspector.above")],
              ["below", t("inspector.below")],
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
      <Field label={t("inspector.resultUnit")} hint={t("inspector.resultUnitHint")}>
        <Text
          value={props.r.display?.unit}
          mono
          placeholder={t("inspector.automaticLower")}
          onCommit={(v) =>
            updateRegion(props.r.id, (d) => {
              d.display = { ...d.display, unit: v || undefined };
              if (!d.display.unit) delete d.display.unit;
              if (!Object.keys(d.display).length) delete d.display;
            })
          }
        />
      </Field>
      <Field label={t("inspector.decimals")}>
        <Num
          value={props.r.display?.decimals}
          placeholder={t("inspector.documentLower")}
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

/** The options of a result display list: each with its example (resultDisplay.ts), in the interface's language. */
const displayOptions = (): [ResultDisplay, string][] =>
  RESULT_DISPLAYS.map((c) => [c.mode, `${c.label}: ${c.example}`]);

/** Region ▸ Display: the document's default, or one of the five for this formula (#188). */
function ResultDisplayField(props: { r: Region }) {
  const own = () => ownDisplay(props.r) ?? "document";
  return (
    <Field label={t("inspector.display")} hint={t("inspector.displayHint")}>
      <Select<ResultDisplay | "document">
        value={own()}
        options={[
          ["document", t("inspector.documentDefault", { display: displayLabel(documentDisplay(state.doc)) })],
          ...displayOptions(),
        ]}
        onChange={(v) => setResultDisplay([props.r.id], v === "document" ? undefined : v)}
      />
    </Field>
  );
}

/** The Region tab's heading for each kind of region. */
const KIND_TITLES: Record<string, Key> = {
  math: "inspector.kind.math",
  text: "inspector.kind.text",
  image: "inspector.kind.image",
  table: "inspector.kind.table",
  area: "inspector.kind.area",
  toc: "inspector.kind.toc",
  solve: "inspector.kind.solve",
  choice: "inspector.kind.choice",
  pagebreak: "inspector.kind.pagebreak",
  plot2d: "inspector.kind.plot2d",
  plot3d: "inspector.kind.plot3d",
};

function RegionTab() {
  const selected = () => (state.selection.length === 1 ? layout().byId.get(state.selection[0])?.region : undefined);
  return (
    <Show
      when={selected()}
      fallback={
        <p class="insp-empty">
          {state.selection.length > 1
            ? t("inspector.manySelected", { count: state.selection.length })
            : t("inspector.selectRegion")}
        </p>
      }
    >
      {(r) => (
        <>
          <Section title={KIND_TITLES[r().kind] ? t(KIND_TITLES[r().kind]) : r().kind}>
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
                <Field label={t("inspector.expression")}>
                  <Text value={r().expr} mono onCommit={(v) => updateRegion(r().id, { expr: v })} />
                </Field>
                <Check
                  checked={!!r().show}
                  label={t("inspector.showResult")}
                  onChange={(on) => updateRegion(r().id, { show: on ? "value" : undefined })}
                />
                <Show when={r().show}>
                  <ResultDisplayField r={r()} />
                </Show>
                <DisplayFields r={r()} />
                <Field label={t("inspector.note")} hint={t("inspector.noteHint")}>
                  <Text value={r().note} name="note" onCommit={(v) => updateRegion(r().id, { note: v || undefined })} />
                </Field>
                <Show when={r().note}>
                  <Field label={t("inspector.notePosition")} hint={t("inspector.notePositionHint")}>
                    <Select<NoteSide>
                      value={noteSide(r().notePosition)}
                      options={NOTE_SIDES}
                      onChange={(side) => setNotePosition(r().id, side)}
                    />
                  </Field>
                </Show>
                <Check
                  checked={!!r().disabled}
                  label={t("inspector.exclude")}
                  onChange={(on) => updateRegion(r().id, { disabled: on || undefined })}
                />
              </Match>
              <Match when={r().kind === "choice"}>
                <ChoiceFields r={r()} />
              </Match>
              <Match when={r().kind === "solve"}>
                <Check
                  checked={r().show === "value"}
                  label={t("inspector.showResult")}
                  onChange={(on) => updateRegion(r().id, { show: on ? "value" : undefined })}
                />
                <DisplayFields r={r()} />
                <Check
                  checked={!!r().disabled}
                  label={t("inspector.exclude")}
                  onChange={(on) => updateRegion(r().id, { disabled: on || undefined })}
                />
              </Match>
              <Match when={r().kind === "text"}>
                <Field label={t("inspector.width")} hint={t("inspector.widthTextHint")}>
                  <Num
                    value={r().width}
                    placeholder={t("inspector.auto")}
                    onCommit={(v) => updateRegion(r().id, { width: v })}
                  />
                </Field>
                <Field label={t("inspector.fontSizePt")}>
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
                  <Field label={t("inspector.width")}>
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
                  <Field label={t("inspector.height")}>
                    <Num
                      value={r().size?.[1]}
                      onCommit={(v) => v && updateRegion(r().id, { size: [r().size?.[0] ?? v, v] })}
                    />
                  </Field>
                </div>
              </Match>
              <Match when={isSheet(r())}>
                <Field label={t("inspector.name")} hint={t("inspector.tableNameHint")}>
                  <Text
                    value={r().name as string | undefined}
                    mono
                    placeholder={t("inspector.none")}
                    onCommit={(v) => updateRegion(r().id, { name: v.trim() || undefined })}
                  />
                </Field>
                <Check
                  checked={!!r().header?.row}
                  label={t("inspector.headerRow")}
                  onChange={(on) => updateRegion(r().id, { header: { ...r().header, row: on } })}
                />
                <Check
                  checked={!!r().header?.column}
                  label={t("inspector.headerColumn")}
                  onChange={(on) => updateRegion(r().id, { header: { ...r().header, column: on } })}
                />
                <div class="insp-row">
                  <Field label={t("inspector.decimals")} hint={t("inspector.decimalsTableHint")}>
                    <Num
                      value={r().display?.decimals}
                      placeholder={t("inspector.documentLower")}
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
                <Field label={t("inspector.matrixShown")} hint={t("inspector.matrixShownHint")}>
                  <Text value={r().source ?? ""} mono onCommit={(v) => updateRegion(r().id, { source: v })} />
                </Field>
                <Check
                  checked={!!r().header?.row}
                  label={t("inspector.headerRow")}
                  onChange={(on) => updateRegion(r().id, { header: { ...r().header, row: on } })}
                />
                <Check
                  checked={!!r().header?.column}
                  label={t("inspector.headerColumn")}
                  onChange={(on) => updateRegion(r().id, { header: { ...r().header, column: on } })}
                />
              </Match>
              <Match when={r().kind === "area"}>
                <Field label={t("inspector.title")}>
                  <Text
                    value={localized(r().title, lang())}
                    onCommit={(v) => updateRegion(r().id, { title: withLocalized(r().title, v, lang()) })}
                  />
                </Field>
                <Field label={t("inspector.height")}>
                  <Num value={r().height} onCommit={(v) => updateRegion(r().id, { height: v })} />
                </Field>
                <Check
                  checked={!!r().collapsed}
                  label={t("inspector.collapsed")}
                  onChange={(on) => updateRegion(r().id, { collapsed: on || undefined })}
                />
              </Match>
              <Match when={r().kind === "plot2d"}>
                <div class="insp-row">
                  <Field label={t("inspector.width")}>
                    <Num
                      value={(r().size ?? DEFAULT_SIZE)[0]}
                      onCommit={(v) => v && updateRegion(r().id, { size: [v, (r().size ?? DEFAULT_SIZE)[1]] })}
                    />
                  </Field>
                  <Field label={t("inspector.height")}>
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
                  <Field label={t("inspector.width")}>
                    <Num
                      value={(r().size ?? DEFAULT_SIZE_3D)[0]}
                      onCommit={(v) => v && updateRegion(r().id, { size: [v, (r().size ?? DEFAULT_SIZE_3D)[1]] })}
                    />
                  </Field>
                  <Field label={t("inspector.height")}>
                    <Num
                      value={(r().size ?? DEFAULT_SIZE_3D)[1]}
                      onCommit={(v) => v && updateRegion(r().id, { size: [(r().size ?? DEFAULT_SIZE_3D)[0], v] })}
                    />
                  </Field>
                </div>
                <Plot3DFields r={r()} />
              </Match>
              <Match when={r().kind === "toc"}>
                <Field label={t("inspector.lists")}>
                  <Select
                    value={(r().of as "headings" | "figures" | "tables" | "checks") ?? "headings"}
                    options={[
                      ["headings", t("inspector.listHeadings")],
                      ["figures", t("inspector.listFigures")],
                      ["tables", t("inspector.listTables")],
                      ["checks", t("inspector.listChecks")],
                    ]}
                    onChange={(v) => updateRegion(r().id, { of: v })}
                  />
                </Field>
                <Field label={t("inspector.title")}>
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

// languages by their own names, the same in every interface language
export const LANGS: [string, string][] = [
  ["en-US", "English (US)"], // i18n-ignore
  ["en-GB", "English (UK)"], // i18n-ignore
  ["pt-BR", "Português (Brasil)"], // i18n-ignore
  ["pt-PT", "Português (Portugal)"], // i18n-ignore
  ["es", "Español"], // i18n-ignore
  ["fr", "Français"], // i18n-ignore
  ["de", "Deutsch"], // i18n-ignore
  ["it", "Italiano"], // i18n-ignore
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
      <Section title={t("inspector.properties")}>
        <Field label={t("inspector.title")}>
          <Text value={localized(meta().title, lang())} onCommit={setDocTitle} />
        </Field>
        <Field label={t("inspector.authors")} hint={t("inspector.authorsHint")}>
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
        <Field label={t("inspector.company")}>
          <Text value={meta().company as string | undefined} onCommit={set(["meta", "company"])} />
        </Field>
        <Field label={t("inspector.language")} hint={t("inspector.languageHint")}>
          <Select value={(meta().lang as string) ?? "en-US"} options={LANGS} onChange={set(["meta", "lang"])} />
        </Field>
      </Section>
      <Section title={t("inspector.typography")}>
        <FontPicker
          value={state.doc.styles?.body?.font}
          plain={typeset(state.doc) ? undefined : t("inspector.defaultSans")}
          onChange={(font) => updateDoc((d) => setStyles(d, withTextStyle(d.styles, "body", "font", font)))}
        />
        <Field label={t("inspector.sizePt")}>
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
      <Section title={t("inspector.results")}>
        <Field label={t("inspector.display")} hint={t("inspector.documentDisplayHint")}>
          <Select<ResultDisplay>
            value={documentDisplay(state.doc)}
            options={displayOptions()}
            onChange={setDocumentDisplay}
          />
        </Field>
        <Field label={t("inspector.units")}>
          <Select
            value={display().resultUnits === "working" ? "working" : "si"}
            options={[
              ["working", t("inspector.unitsWorking")],
              ["si", t("inspector.unitsSI")],
            ]}
            onChange={(v) => set(["settings", "display", "resultUnits"])(v === "working" ? "working" : undefined)}
          />
        </Field>
        <div class="insp-row">
          <Field label={t("inspector.decimals")}>
            <Num
              value={display().decimals as number | undefined}
              placeholder="4"
              onCommit={set(["settings", "display", "decimals"])}
            />
          </Field>
          <Field label={t("inspector.scientificFrom")}>
            <Num
              value={display().exponentialThreshold as number | undefined}
              placeholder="5"
              onCommit={set(["settings", "display", "exponentialThreshold"])}
            />
          </Field>
        </div>
        <Field label={t("inspector.notation")}>
          <Select
            value={(display().notation as string | undefined) ?? "auto"}
            options={[
              ["auto", t("inspector.notationAuto")],
              ["engineering", t("inspector.notationEngineering")],
              ["prefix", t("inspector.notationPrefix")],
            ]}
            onChange={(v) => set(["settings", "display", "notation"])(v === "auto" ? undefined : v)}
          />
        </Field>
        <Field label={t("inspector.sigFigs")} hint={t("inspector.sigFigsHint")}>
          <Num
            value={display().sigFigs as number | undefined}
            placeholder={t("inspector.off")}
            onCommit={(v) => set(["settings", "display", "sigFigs"])(v && v > 0 ? v : undefined)}
          />
        </Field>
        <Check
          checked={!!display().trailingZeros}
          label={t("inspector.trailingZeros")}
          onChange={(on) => set(["settings", "display", "trailingZeros"])(on || undefined)}
        />
        <Check
          checked={!!display().groupDigits}
          label={t("inspector.groupDigits")}
          onChange={(on) => set(["settings", "display", "groupDigits"])(on || undefined)}
        />
        {/* documents imported from SMath write every unit quoted; a bare name is a variable */}
        <Show when={units().marked !== undefined}>
          <Check
            checked={units().marked === true}
            label={t("inspector.smathNames")}
            onChange={(on) => set(["settings", "units", "marked"])(on)}
          />
        </Show>
      </Section>
      <Section title={t("inspector.numbering")}>
        <Check
          checked={numbering().headings !== ""}
          label={t("inspector.numberHeadings")}
          onChange={(on) => set(["styles", "numbering", "headings"])(on ? "1.1" : "")}
        />
        <Field label={t("inspector.figureCaptions")} hint={t("inspector.figureCaptionsHint")}>
          <Text
            value={numbering().figures ?? undefined}
            placeholder={defaultLabel("figure")}
            onCommit={(v) => set(["styles", "numbering", "figures"])(v || undefined)}
          />
        </Field>
        <Field label={t("inspector.tableCaptions")}>
          <Text
            value={numbering().tables ?? undefined}
            placeholder={defaultLabel("table")}
            onCommit={(v) => set(["styles", "numbering", "tables"])(v || undefined)}
          />
        </Field>
        <Field label={t("inspector.headingRefs")} hint={t("inspector.headingRefsHint")}>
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

const SLOTS: [HfSlot, Key][] = [
  ["left", "inspector.left"],
  ["center", "inspector.centre"],
  ["right", "inspector.right"],
];
const slotOptions = (): [HfSlot, string][] => SLOTS.map(([slot, key]) => [slot, t(key)]);

/** Each slot's field, in a band and in its even pages' band. */
type Band = "header" | "footer" | "evenHeader" | "evenFooter";
const SLOT_FIELD: Record<Band, Record<HfSlot, Key>> = {
  header: {
    left: "inspector.slot.header.left",
    center: "inspector.slot.header.center",
    right: "inspector.slot.header.right",
  },
  footer: {
    left: "inspector.slot.footer.left",
    center: "inspector.slot.footer.center",
    right: "inspector.slot.footer.right",
  },
  evenHeader: {
    left: "inspector.slot.evenHeader.left",
    center: "inspector.slot.evenHeader.center",
    right: "inspector.slot.evenHeader.right",
  },
  evenFooter: {
    left: "inspector.slot.evenFooter.left",
    center: "inspector.slot.evenFooter.center",
    right: "inspector.slot.evenFooter.right",
  },
};

/** A band's image (the band's own, or its even pages'): where it sits and how high. */
function BandImageFields(props: { path: string[]; content: BandContent | undefined; even?: boolean }) {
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
          {t(props.even ? "inspector.addEvenImage" : "inspector.addImage")}
        </button>
      }
    >
      <div class="insp-bg">
        <Show when={state.assets[img()!.src]}>
          <img class="insp-hf-image" src={state.assets[img()!.src]} alt="" />
        </Show>
        <div class="insp-bg-fields">
          <div class="insp-row">
            <Field label={t("inspector.position")}>
              <Select
                value={img()!.slot ?? "left"}
                options={slotOptions()}
                onChange={(v) => set([...props.path, "image", "slot"])(v === "left" ? undefined : v)}
              />
            </Field>
            <Field label={t("inspector.heightMm")}>
              <Num
                value={img()!.height === undefined ? undefined : mm(img()!.height, 0)}
                placeholder={t("inspector.fit")}
                step={0.5}
                onCommit={(v) => set([...props.path, "image", "height"])(v === undefined ? undefined : `${v}mm`)}
              />
            </Field>
          </div>
          <button class="insp-link" onClick={() => set([...props.path, "image"])(undefined)}>
            {t(props.even ? "inspector.removeEvenImage" : "inspector.removeImage")}
          </button>
        </div>
      </div>
    </Show>
  );
}

/** Everything about a header or a footer: slots, even pages, type, line, distance, image. */
function HeaderFooterFields(props: { which: "header" | "footer" }) {
  const hf = () => (state.doc.page?.[props.which] as HeaderFooterModel | undefined) ?? {};
  const path = ["page", props.which];
  const first = () => (state.doc.page?.firstPage as { header?: boolean; footer?: boolean } | undefined) ?? {};
  const slots = (band: Band, at: string[], c: () => BandContent | undefined) => (
    <For each={SLOTS}>
      {([slot]) => (
        <Field label={t(SLOT_FIELD[band][slot])}>
          <Text value={c()?.[slot]} placeholder={FIELDS} onCommit={set([...at, slot])} />
        </Field>
      )}
    </For>
  );
  return (
    <>
      {slots(props.which, path, hf)}
      <Check
        checked={first()[props.which] === false}
        label={t(props.which === "header" ? "inspector.noHeaderFirst" : "inspector.noFooterFirst")}
        onChange={(on) => set(["page", "firstPage", props.which])(on ? false : undefined)}
      />
      <Check
        checked={!!hf().even}
        label={t("inspector.oddEven")}
        onChange={(on) => updateDoc((d) => setPath(d, [...path, "even"], on ? mirrored(hf()) : undefined))}
      />
      <Show when={hf().even}>
        {slots(props.which === "header" ? "evenHeader" : "evenFooter", [...path, "even"], () => hf().even)}
      </Show>
      <div class="insp-row">
        <Field label={t("inspector.sizePtShort")}>
          <Num
            value={hf().size}
            placeholder={String(HF_DEFAULT_SIZE)}
            step={0.5}
            onCommit={(v) => set([...path, "size"])(v && v > 0 ? v : undefined)}
          />
        </Field>
        <Field label={t(props.which === "header" ? "inspector.fromTop" : "inspector.fromBottom")}>
          <Num
            value={hf().distance === undefined ? undefined : mm(hf().distance, 0)}
            placeholder={t("inspector.centred")}
            step={0.5}
            onCommit={(v) => set([...path, "distance"])(v === undefined ? undefined : `${v}mm`)}
          />
        </Field>
      </div>
      <Check
        checked={!!hf().bold}
        label={t("inspector.bold")}
        onChange={(on) => set([...path, "bold"])(on || undefined)}
      />
      <Check
        checked={!!hf().rule}
        label={t(props.which === "header" ? "inspector.ruleUnder" : "inspector.ruleOver")}
        onChange={(on) => set([...path, "rule"])(on ? {} : undefined)}
      />
      <Show when={hf().rule}>
        <div class="insp-row">
          <Field label={t("inspector.linePt")}>
            <Num
              value={hf().rule?.width === undefined ? undefined : Math.round(toPx(hf().rule!.width, 0) * 75) / 100}
              placeholder="0.5"
              step={0.25}
              onCommit={(v) => set([...path, "rule", "width"])(v && v > 0 ? `${v}pt` : undefined)}
            />
          </Field>
          <Field label={t("inspector.lineColour")}>
            <Text
              value={hf().rule?.color}
              placeholder={t("inspector.asText")}
              mono
              onCommit={(v) => set([...path, "rule", "color"])(/^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : undefined)}
            />
          </Field>
        </div>
      </Show>
      <BandImageFields path={path} content={hf()} />
      <Show when={hf().even}>
        <BandImageFields path={[...path, "even"]} content={hf().even} even />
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
      <Section title={t("inspector.paper")}>
        <div class="insp-row">
          <Field label={t("inspector.size")}>
            <Select
              value={typeof page().paper === "string" ? (page().paper as string) : "A4"}
              options={["A4", "A3", "A5", "Letter", "Legal"].map((p) => [p, p] as [string, string])}
              onChange={set(["page", "paper"])}
            />
          </Field>
          <Field label={t("inspector.orientation")}>
            <Select
              value={(page().orientation as string) ?? "portrait"}
              options={[
                ["portrait", t("inspector.portrait")],
                ["landscape", t("inspector.landscape")],
              ]}
              onChange={(v) => set(["page", "orientation"])(v === "portrait" ? undefined : v)}
            />
          </Field>
        </div>
        <div class="insp-row four">
          <For each={["top", "bottom", "left", "right"] as const}>
            {(side) => (
              <Field label={t(`inspector.margin.${side}`)}>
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
      <Section title={t("inspector.header")}>
        <HeaderFooterFields which="header" />
      </Section>
      <Section title={t("inspector.footer")}>
        <HeaderFooterFields which="footer" />
      </Section>
      <Section title={t("inspector.pageNumbers")}>
        <Field label={t("inspector.firstPageNumber")}>
          <Num
            value={(page().pageNumber as { start?: number } | undefined)?.start}
            placeholder="1"
            onCommit={set(["page", "pageNumber", "start"])}
          />
        </Field>
      </Section>
      <Section title={t("inspector.backgrounds")}>
        <For each={backgrounds()}>
          {(b, i) => (
            <div class="insp-bg">
              <Show when={state.assets[b.src]}>
                <img src={state.assets[b.src]} alt="" />
              </Show>
              <div class="insp-bg-fields">
                <Field label={t("inspector.pages")} hint={t("inspector.pagesHint")}>
                  <Text
                    value={b.pages ?? "all"}
                    onCommit={(v) => updateDoc((d) => ((d.page!.backgrounds as Background[])[i()].pages = v || "all"))}
                  />
                </Field>
                <Select
                  value={b.fit ?? "margins"}
                  options={[
                    ["margins", t("inspector.fitMargins")],
                    ["page", t("inspector.fillPage")],
                  ]}
                  onChange={(v) => updateDoc((d) => ((d.page!.backgrounds as Background[])[i()].fit = v))}
                />
                <button
                  class="insp-link"
                  onClick={() => updateDoc((d) => (d.page!.backgrounds as Background[]).splice(i(), 1))}
                >
                  {t("inspector.remove")}
                </button>
              </div>
            </div>
          )}
        </For>
        <button class="insp-button" onClick={props.onAddBackground}>
          {t("inspector.addBackground")}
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
      aria-label={t("inspector.label")}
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
          aria-label={t("inspector.tabs")}
          onKeyDown={(e) => {
            // arrows move between the tabs and open the one they land on
            const tabs = [...e.currentTarget.querySelectorAll<HTMLElement>("[role=tab]")];
            if (arrowFocus(e, tabs, "horizontal")) (document.activeElement as HTMLElement).click();
          }}
        >
          <For
            each={
              [
                ["region", "inspector.tab.region"],
                ["document", "inspector.tab.document"],
                ["page", "inspector.tab.page"],
              ] as [Tab, Key][]
            }
          >
            {([id, label]) => (
              <button
                classList={{ on: tab() === id }}
                role="tab"
                id={`insp-tab-${id}`}
                aria-selected={tab() === id}
                aria-controls="insp-panel"
                tabIndex={tab() === id ? 0 : -1}
                onClick={() => setTab(id)}
              >
                {t(label)}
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
