import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

/* ── Resizable columns ────────────────────────────────────────────────
   Shared by the SRF List and the tables built to match it. Instead of
   threading a width prop through every hand-written <th>, the drag is
   delegated from the <thead>: a pointerdown within RESIZE_EDGE px of a
   header's right edge starts a resize, and the resulting width is written
   back onto that <th> as an inline style by the layout effect below.
   Columns are keyed by their header text (behind `keyPrefix`, which the SRF
   List uses for its view mode, whose headers are a different set) so a width
   survives hiding/showing other columns, a remount, and — via localStorage
   under `storageKey` — a reload. Widths only need to live on the <th>: the
   table is auto-layout, so the body cells follow.

   The table needs the `srf-resizable` class (index.css), which draws the
   grip this hook listens for. */
const RESIZE_EDGE = 5; // px — must match .srf-resizable th::after in index.css
const MIN_COL_WIDTH = 56;

function loadStoredWidths(storageKey: string): Record<string, number> {
  try {
    const raw = localStorage.getItem(storageKey);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function useColumnResize(
  storageKey: string,
  keyPrefix: string,
  deps: unknown[],
) {
  const theadRef = useRef<HTMLTableSectionElement>(null);
  const [widths, setWidths] = useState<Record<string, number>>(() =>
    loadStoredWidths(storageKey),
  );
  // Set while a drag is in progress, and left set until the click that
  // follows pointerup is swallowed — otherwise finishing a drag on a
  // sortable header would also fire its sort handler.
  const draggingRef = useRef(false);

  const keyOf = useCallback(
    (th: HTMLTableCellElement) =>
      `${keyPrefix}:${(th.textContent || "").replace(/\s+/g, " ").trim()}`,
    [keyPrefix],
  );

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(widths));
    } catch {
      /* private mode / quota — resizing still works for this session */
    }
  }, [storageKey, widths]);

  // Push the stored widths onto the live <th>s. Runs whenever the header
  // structure can have changed (the caller's deps: hidden columns, the
  // column set itself), not on every render — scrolling re-renders the table.
  useLayoutEffect(() => {
    const row = theadRef.current?.rows[0];
    if (!row) return;
    for (const th of Array.from(row.cells)) {
      const w = widths[keyOf(th)];
      // Inline styles beat the Tailwind min-w-[...] classes on the header,
      // so a column can be dragged narrower than its authored minimum too.
      th.style.width = w ? `${w}px` : "";
      th.style.minWidth = w ? `${w}px` : "";
      th.style.maxWidth = w ? `${w}px` : "";
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [widths, keyOf, ...deps]);

  const edgeTarget = (e: { target: EventTarget | null; clientX: number }) => {
    const th = (e.target as HTMLElement | null)?.closest?.("th") as
      | HTMLTableCellElement
      | null;
    if (!th) return null;
    return e.clientX >= th.getBoundingClientRect().right - RESIZE_EDGE
      ? th
      : null;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const th = edgeTarget(e);
    if (!th) return;
    e.preventDefault();
    const key = keyOf(th);
    const startX = e.clientX;
    const startWidth = th.getBoundingClientRect().width;
    draggingRef.current = false;
    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const move = (ev: PointerEvent) => {
      const delta = ev.clientX - startX;
      if (Math.abs(delta) > 2) draggingRef.current = true;
      const next = Math.max(MIN_COL_WIDTH, Math.round(startWidth + delta));
      setWidths((prev) => (prev[key] === next ? prev : { ...prev, [key]: next }));
    };
    const up = () => {
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  // Double-clicking a grip drops the manual width and lets the column go
  // back to sizing itself from its contents.
  const onDoubleClick = (e: React.MouseEvent) => {
    const th = edgeTarget(e);
    if (!th) return;
    e.preventDefault();
    e.stopPropagation();
    const key = keyOf(th);
    setWidths((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const onClickCapture = (e: React.MouseEvent) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    e.preventDefault();
    e.stopPropagation();
  };

  const resized = Object.keys(widths).length > 0;
  const resetWidths = useCallback(() => setWidths({}), []);

  return {
    theadRef,
    resized,
    resetWidths,
    headerProps: { onPointerDown, onDoubleClick, onClickCapture },
  };
}
