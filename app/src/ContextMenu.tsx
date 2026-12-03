import { createEffect, createSignal, For, on, onCleanup, onMount, Show } from "solid-js";
import { arrowFocus, fromKeyboard } from "./a11y";
import { closeMenu, type MenuItem, type MenuItems, menu } from "./menu";

/** One row of a menu: its check or verdict, label and shortcut, or ▸ for a submenu. */
function Row(props: { item: MenuItem; open?: boolean; onClick: () => void; onEnter?: () => void }) {
  const item = () => props.item;
  return (
    <button
      class="cm-item"
      classList={{ open: !!props.open }}
      role={item().checked === undefined ? "menuitem" : "menuitemcheckbox"}
      aria-checked={item().checked === undefined ? undefined : item().checked}
      aria-haspopup={item().submenu ? "menu" : undefined}
      aria-expanded={item().submenu ? !!props.open : undefined}
      tabIndex={-1}
      disabled={item().disabled}
      onClick={() => props.onClick()}
      onPointerEnter={() => props.onEnter?.()}
    >
      <span
        class="cm-check"
        classList={{ pass: item().status === true, fail: item().status === false }}
        aria-hidden="true"
      >
        {item().status !== undefined ? (item().status ? "✓" : "✗") : item().checked ? "✓" : ""}
      </span>
      <span class="cm-label">
        <Show when={item().status !== undefined}>
          <span class="sr-only">{item().status ? "Passes: " : "Fails: "}</span>
        </Show>
        <Show when={item().swatch}>
          <span class="cm-swatch" style={{ background: item().swatch }} aria-hidden="true" />
        </Show>
        {item().label}
      </span>
      <span class="cm-shortcut" aria-hidden={item().submenu ? "true" : undefined}>
        {item().submenu ? "▸" : (item().shortcut ?? "")}
      </span>
    </button>
  );
}

export function ContextMenu() {
  let el: HTMLDivElement | undefined;
  let subEl: HTMLDivElement | undefined;
  // focus returns where it was when the menu closes (the toolbar button that opened it, say)
  let previous: HTMLElement | null = null;
  /** The open submenu: the index of its item in the menu, and where it shows. */
  const [sub, setSub] = createSignal<{ at: number; items: MenuItems; x: number; y: number } | null>(null);
  const enabled = (root: HTMLElement | undefined) =>
    root ? [...root.querySelectorAll<HTMLElement>(":scope > .cm-item:not(:disabled)")] : [];
  const items = () => enabled(el);
  const subItems = () => enabled(subEl);
  createEffect(
    on(menu, (m, before) => {
      setSub(null);
      if (m && !before) {
        previous = document.activeElement as HTMLElement | null;
        // opened from the keyboard: the first item takes focus; with the mouse, focus stays put
        if (fromKeyboard()) queueMicrotask(() => items()[0]?.focus());
      } else if (!m && before) {
        const back = previous;
        previous = null;
        queueMicrotask(() => {
          const now = document.activeElement;
          if (back?.isConnected && (!now || now === document.body)) back.focus({ preventScroll: true });
        });
      }
    }),
  );
  /** Open item `at`'s submenu beside it; `focus`: its first item takes focus (from the keyboard). */
  const openSub = (at: number, focus: boolean) => {
    const item = menu()?.items[at];
    const row = el?.querySelectorAll<HTMLElement>(":scope > .cm-item, :scope > .cm-sep")[at];
    if (!item?.submenu || !row) return;
    const box = row.getBoundingClientRect();
    const width = 240;
    const right = box.right + width < window.innerWidth;
    setSub({
      at,
      items: item.submenu,
      x: right ? box.right - 2 : Math.max(0, box.left - width + 2),
      y: Math.min(box.top - 6, window.innerHeight - 24 * item.submenu.length - 16),
    });
    if (focus) queueMicrotask(() => subItems()[0]?.focus());
  };
  const closeSub = () => {
    const at = sub()?.at;
    setSub(null);
    if (at !== undefined) el?.querySelectorAll<HTMLElement>(":scope > .cm-item, :scope > .cm-sep")[at]?.focus();
  };
  const onKey = (e: KeyboardEvent) => {
    if (!menu()) return;
    const inSub = !!subEl && subEl.contains(document.activeElement);
    if (e.key === "Escape" || e.key === "Tab") {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape" && inSub) closeSub();
      else closeMenu();
      return;
    }
    if (inSub) {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        e.stopPropagation();
        closeSub();
        return;
      }
      arrowFocus(e, subItems(), "vertical");
      return;
    }
    const at = items().indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowRight" && at >= 0) {
      const all = [...(el?.querySelectorAll<HTMLElement>(":scope > .cm-item, :scope > .cm-sep") ?? [])];
      const index = all.indexOf(items()[at]);
      if (menu()?.items[index]?.submenu) {
        e.preventDefault();
        e.stopPropagation();
        openSub(index, true);
        return;
      }
    }
    if (arrowFocus(e, items(), "vertical")) setSub(null);
  };
  const onDown = (e: MouseEvent) => {
    if (!(e.target as HTMLElement).closest(".context-menu")) closeMenu();
  };
  onMount(() => {
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("blur", closeMenu);
  });
  onCleanup(() => {
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("mousedown", onDown, true);
    window.removeEventListener("blur", closeMenu);
  });
  return (
    <Show when={menu()}>
      {(m) => (
        <>
          <div
            ref={el}
            class="context-menu"
            role="menu"
            style={{
              left: `${Math.min(m().x, window.innerWidth - 240)}px`,
              top: `${Math.min(m().y, window.innerHeight - 24 * m().items.length - 16)}px`,
            }}
            onContextMenu={(e) => e.preventDefault()}
          >
            <For each={m().items}>
              {(item, i) =>
                item === null ? (
                  <div class="cm-sep" role="separator" />
                ) : (
                  <Row
                    item={item}
                    open={sub()?.at === i()}
                    onClick={() => (item.submenu ? openSub(i(), true) : item.run?.())}
                    onEnter={() => (item.submenu ? openSub(i(), false) : setSub(null))}
                  />
                )
              }
            </For>
          </div>
          <Show when={sub()}>
            {(s) => (
              <div
                ref={subEl}
                class="context-menu"
                role="menu"
                aria-label={m().items[s().at]?.label}
                style={{ left: `${s().x}px`, top: `${s().y}px` }}
                onContextMenu={(e) => e.preventDefault()}
              >
                <For each={s().items}>
                  {(item) =>
                    item === null ? (
                      <div class="cm-sep" role="separator" />
                    ) : (
                      <Row item={item} onClick={() => item.run?.()} />
                    )
                  }
                </For>
              </div>
            )}
          </Show>
        </>
      )}
    </Show>
  );
}
