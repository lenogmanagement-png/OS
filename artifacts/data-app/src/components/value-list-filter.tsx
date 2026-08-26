import { useMemo, useState, useEffect } from "react";
import { ChevronDown, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";

/** Blanks are a selectable entry like any other value, carried as "". */
export const BLANK = "";
export const BLANK_LABEL = "(Blanks)";

type CheckState = "checked" | "unchecked" | "indeterminate";
function stateOf(all: string[], selected: Set<string>): CheckState {
  if (all.length === 0) return "unchecked";
  const n = all.filter((v) => selected.has(v)).length;
  if (n === 0) return "unchecked";
  if (n === all.length) return "checked";
  return "indeterminate";
}

/**
 * Excel-style checkbox filter for a text column: the distinct values
 * actually present in the data, each tickable, with "(Blanks)" for the
 * rows that have nothing in that column — which is the whole reason this
 * exists rather than a "contains" text box, since you can't type your way
 * to "show me the SRFs with no PO yet".
 *
 * `selected === null` means "no filter applied" (everything passes), the
 * same model DateTreeFilter uses. Once the user applies a subset it
 * materializes into an explicit Set of the values that should pass;
 * applying a set that covers everything collapses back to null.
 */
export function ValueListFilter({
  label,
  values,
  selected,
  onChange,
}: {
  label: string;
  /** The column's raw value for every row — duplicates and all. */
  values: (string | null | undefined)[];
  selected: Set<string> | null;
  onChange: (next: Set<string> | null) => void;
}) {
  // Distinct, trimmed, natural-sorted ("PO-2" before "PO-10"); blanks
  // collapse into the single BLANK entry and sort to the top.
  const allValues = useMemo(() => {
    const seen = new Set<string>();
    for (const raw of values) seen.add((raw ?? "").trim());
    const list = Array.from(seen).filter((v) => v !== BLANK);
    list.sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }),
    );
    return seen.has(BLANK) ? [BLANK, ...list] : list;
  }, [values]);

  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  // Local draft so ticking boxes doesn't refilter the table on every
  // click — only Apply commits it, same as Excel's OK button.
  const [draft, setDraft] = useState<Set<string>>(
    () => selected ?? new Set(allValues),
  );
  useEffect(() => {
    if (open) {
      setDraft(selected ?? new Set(allValues));
      setSearch("");
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = useMemo(() => {
    const q = search.toLowerCase().trim();
    if (!q) return allValues;
    return allValues.filter((v) =>
      (v === BLANK ? BLANK_LABEL : v).toLowerCase().includes(q),
    );
  }, [allValues, search]);

  const isFiltered = selected !== null;
  // "(Select All)" acts on what the search box is currently showing, so
  // searching then ticking it is the fast way to pick one group.
  const selectAllState = stateOf(shown, draft);

  function toggleValue(v: string) {
    setDraft((prev) => {
      const next = new Set(prev);
      if (next.has(v)) next.delete(v);
      else next.add(v);
      return next;
    });
  }
  function toggleAll() {
    setDraft((prev) => {
      const next = new Set(prev);
      if (stateOf(shown, prev) === "checked")
        shown.forEach((v) => next.delete(v));
      else shown.forEach((v) => next.add(v));
      return next;
    });
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={`shrink-0 p-0.5 rounded hover:bg-muted transition-colors ${isFiltered ? "text-primary" : "text-muted-foreground/60"}`}
          title={`Filter ${label}`}
        >
          <ChevronDown className="w-3 h-3" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-56 p-0" align="start">
        <div className="px-2 py-1.5 border-b border-border text-[11px] font-semibold text-muted-foreground">
          {label}
        </div>
        {allValues.length === 0 ? (
          <div className="px-2 py-4 text-[11px] text-center text-muted-foreground">
            Nothing to filter yet.
          </div>
        ) : (
          <>
            <div className="p-2 border-b border-border">
              <div className="relative">
                <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search…"
                  className="pl-6 h-7 text-xs"
                  autoFocus
                />
              </div>
            </div>
            <div className="px-2 py-1.5 border-b border-border">
              <label className="flex items-center gap-1.5 text-xs cursor-pointer">
                <Checkbox
                  checked={
                    selectAllState === "checked"
                      ? true
                      : selectAllState === "indeterminate"
                        ? "indeterminate"
                        : false
                  }
                  onCheckedChange={toggleAll}
                  className="h-3.5 w-3.5"
                />
                (Select All)
              </label>
            </div>
            <ScrollArea className="h-56">
              <div className="px-2 py-1">
                {shown.length === 0 ? (
                  <div className="py-4 text-[11px] text-center text-muted-foreground">
                    No matches.
                  </div>
                ) : (
                  shown.map((v) => (
                    <label
                      key={v || "__blank__"}
                      className="flex items-center gap-1.5 text-xs cursor-pointer py-0.5"
                      title={v || BLANK_LABEL}
                    >
                      <Checkbox
                        checked={draft.has(v)}
                        onCheckedChange={() => toggleValue(v)}
                        className="h-3.5 w-3.5 shrink-0"
                      />
                      <span
                        className={`truncate ${v === BLANK ? "italic text-muted-foreground" : ""}`}
                      >
                        {v === BLANK ? BLANK_LABEL : v}
                      </span>
                    </label>
                  ))
                )}
              </div>
            </ScrollArea>
          </>
        )}
        <div className="flex items-center justify-between gap-2 px-2 py-1.5 border-t border-border">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 text-[11px] px-2"
            onClick={() => {
              onChange(null);
              setOpen(false);
            }}
          >
            Clear
          </Button>
          <Button
            type="button"
            size="sm"
            className="h-6 text-[11px] px-3"
            onClick={() => {
              onChange(
                draft.size === allValues.length ? null : new Set(draft),
              );
              setOpen(false);
            }}
          >
            Apply
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
