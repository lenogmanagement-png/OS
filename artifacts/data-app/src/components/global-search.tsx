import { useEffect, useState, useCallback, useRef } from "react";
import { useLocation } from "wouter";
import { Search, FileText, ClipboardList } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  Command, CommandInput, CommandList, CommandEmpty, CommandGroup, CommandItem,
} from "@/components/ui/command";
import { Badge } from "@/components/ui/badge";

type SearchResult = {
  id: number;
  kind: "contract" | "srf";
  parentContractId: number | null;
  label: string;
  description: string | null;
  section: string | null;
  srfReference: string | null;
  paymentStatus: string | null;
};

export function GlobalSearch() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [, setLocation] = useLocation();
  const reqId = useRef(0);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }, []);

  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (!q) { setResults([]); setLoading(false); return; }
    setLoading(true);
    const myId = ++reqId.current;
    const controller = new AbortController();
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: controller.signal });
        const data = await r.json();
        if (r.ok && myId === reqId.current) setResults(data);
      } catch {
        /* aborted or network error — ignore */
      } finally {
        if (myId === reqId.current) setLoading(false);
      }
    }, 200);
    return () => { clearTimeout(t); controller.abort(); };
  }, [query, open]);

  const handleOpenChange = useCallback((next: boolean) => {
    setOpen(next);
    if (!next) { setQuery(""); setResults([]); }
  }, []);

  const go = useCallback((res: SearchResult) => {
    setOpen(false);
    setQuery("");
    if (res.kind === "srf") setLocation(`/contracts/${res.id}/edit`);
    else setLocation(`/contracts/${res.id}`);
  }, [setLocation]);

  const contracts = results.filter((r) => r.kind === "contract");
  const srfs = results.filter((r) => r.kind === "srf");

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex items-center gap-2 w-full rounded-lg bg-sidebar-foreground/10 hover:bg-sidebar-foreground/15 transition-colors text-sidebar-foreground/70 hover:text-sidebar-foreground px-3 py-2 text-xs"
      >
        <Search className="w-3.5 h-3.5" />
        <span>Search…</span>
        <kbd className="ml-auto text-[10px] font-mono bg-sidebar-foreground/10 rounded px-1.5 py-0.5 text-sidebar-foreground/60">⌘K</kbd>
      </button>

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="overflow-hidden p-0 max-w-xl">
          <DialogTitle className="sr-only">Search contracts and SRF records</DialogTitle>
          <Command shouldFilter={false} className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2 [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-widest [&_[cmdk-group-heading]]:font-semibold">
            <CommandInput
              placeholder="Search contracts, SRFs, sections, PO…"
              value={query}
              onValueChange={setQuery}
            />
            <CommandList className="max-h-[360px]">
              {loading && (
                <div className="py-8 text-center text-xs text-muted-foreground">Searching…</div>
              )}
              {!loading && query.trim() !== "" && results.length === 0 && (
                <CommandEmpty>No matching records found.</CommandEmpty>
              )}
              {!loading && query.trim() === "" && (
                <div className="py-8 text-center text-xs text-muted-foreground">
                  Type to search across all contracts and SRF records.
                </div>
              )}
              {contracts.length > 0 && (
                <CommandGroup heading="Contracts">
                  {contracts.map((r) => (
                    <CommandItem key={`c-${r.id}`} value={`c-${r.id}`} onSelect={() => go(r)} className="gap-2.5 py-2.5">
                      <FileText className="w-4 h-4 text-primary shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="font-medium text-sm truncate">{r.label}</div>
                        <div className="text-xs text-muted-foreground truncate">{r.description || "No description"}</div>
                      </div>
                      {r.section && <Badge variant="outline" className="text-[10px] shrink-0">{r.section}</Badge>}
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
              {srfs.length > 0 && (
                <CommandGroup heading="SRF Records">
                  {srfs.map((r) => (
                    <CommandItem key={`s-${r.id}`} value={`s-${r.id}`} onSelect={() => go(r)} className="gap-2.5 py-2.5">
                      <ClipboardList className="w-4 h-4 text-amber-500 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="font-medium text-sm truncate">{r.label}</div>
                        <div className="text-xs text-muted-foreground truncate">{r.description || "No description"}</div>
                      </div>
                      {r.paymentStatus && <Badge variant="outline" className="text-[10px] shrink-0">{r.paymentStatus}</Badge>}
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
            </CommandList>
          </Command>
        </DialogContent>
      </Dialog>
    </>
  );
}
