// Which plot has its popover open (PlotPopover.tsx). Kept apart so Plot.tsx and Plot3D.tsx
// can open it without importing the panel, which imports them.
import { createSignal } from "solid-js";

const [plotPopover, setPlotPopover] = createSignal<string | null>(null);

export { plotPopover };

/** Open the series and domain of a plot, next to it on the page. */
export const openPlotPopover = (id: string) => setPlotPopover(id);
export const closePlotPopover = () => setPlotPopover(null);
