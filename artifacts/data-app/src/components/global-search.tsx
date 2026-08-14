import { useEffect, useState, useCallback, useRef } from "react";
import { useLocation } from "wouter";
import {
  Search,
  FileText,
  ClipboardList,
  Contact,
  Users,
  HardHat,
  ShieldAlert,
  AlertTriangle,
  UserCircle,
} from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  Command,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
} from "@/components/ui/command";
import { Badge } from "@/components/ui/badge";

/**
 * System-wide search.
 *
 * The server decides what this can find: `/api/search` only queries the
 * modules the signed-in user has access to, so there is no filtering to do
 * here and nothing to hide — whatever comes back is something they can open.
 * This component's job is to render the groups and route each kind to the
 * page that owns it.
 */

type Hit = {
  kind: string;
  id: number;
  label: string;
  description: string | null;
  badge: string | null;
};

type Group = { key: string; label: string; hits: Hit[] };

// Where each kind opens, and the icon that identifies it in the list. The
// server sends kinds, not URLs, so routing stays entirely on this side.
const KIND_META: Record<
  string,
  { icon: typeof FileText; color: string; href: (id: number) => string }
> = {
  contract: {
    icon: FileText,
    color: "text-primary",
    href: (id) => `/contracts/${id}`,
  },
  srf: {
    icon: ClipboardList,
    color: "text-amber-500",
    href: (id) => `/contracts/${id}/edit`,
  },
  // These pages are lists without per-record routes, so the search takes you
  // to the list and the record is found there.
  contact: { icon: Contact, color: "text-sky-500", href: () => `/contact-depository` },
  employee: { icon: Users, color: "text-violet-500", href: () => `/hrms/employees` },
  hse_manpower: { icon: HardHat, color: "text-orange-500", href: () => `/hse/manpower` },
  risk: { icon: ShieldAlert, color: "text-red-500", href: () => `/hse/risks` },
  incident: {
    icon: AlertTriangle,
    color: "text-red-500",
    href: () => `/hse/incidents`,
  },
  user: { icon: UserCircle, color: "text-emerald-500", href: () => `/admin/users` },
};

export function GlobalSearch() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [groups, setGroups] = useState<Group[]>([]);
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
    if (!q) {
      setGroups([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const myId = ++reqId.current;
    const controller = new AbortController();
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/search?q=${encodeURIComponent(q)}`, {
          signal: controller.signal,
        });
        const data = await r.json();
        // Only the newest request may write — a slow earlier response must
        // not overwrite results for what is now a different query.
        if (r.ok && myId === reqId.current) setGroups(data.groups ?? []);
      } catch {
        /* aborted or network error — ignore */
      } finally {
        if (myId === reqId.current) setLoading(false);
      }
    }, 200);
    return () => {
      clearTimeout(t);
      controller.abort();
    };
  }, [query, open]);

  const handleOpenChange = useCallback((next: boolean) => {
    setOpen(next);
    if (!next) {
      setQuery("");
      setGroups([]);
    }
  }, []);

  const go = useCallback(
    (hit: Hit) => {
      const meta = KIND_META[hit.kind];
      if (!meta) return;
      setOpen(false);
      setQuery("");
      setLocation(meta.href(hit.id));
    },
    [setLocation],
  );

  const total = groups.reduce((n, g) => n + g.hits.length, 0);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex items-center gap-2.5 w-full rounded-lg bg-muted/60 hover:bg-muted transition-colors text-muted-foreground hover:text-foreground px-4 h-9 text-sm border border-border"
      >
        <Search className="w-4 h-4 shrink-0" />
        <span className="truncate">Search anything…</span>
        <kbd className="ml-auto shrink-0 text-[10px] font-mono bg-background rounded px-1.5 py-0.5 text-muted-foreground border border-border">
          ⌘K
        </kbd>
      </button>

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="overflow-hidden p-0 max-w-2xl">
          <DialogTitle className="sr-only">Search the system</DialogTitle>
          <Command
            shouldFilter={false}
            className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2 [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-widest [&_[cmdk-group-heading]]:font-semibold"
          >
            <CommandInput
              placeholder="Search contracts, SRFs, people, records…"
              value={query}
              onValueChange={setQuery}
            />
            <CommandList className="max-h-[420px]">
              {loading && (
                <div className="py-8 text-center text-xs text-muted-foreground">
                  Searching…
                </div>
              )}
              {!loading && query.trim() !== "" && total === 0 && (
                <CommandEmpty>No matching records found.</CommandEmpty>
              )}
              {!loading && query.trim() === "" && (
                <div className="py-8 px-6 text-center text-xs text-muted-foreground">
                  Search across every module you have access to — contracts,
                  SRFs, contacts, employees, HSE records and more.
                </div>
              )}
              {!loading &&
                groups.map((group) => (
                  <CommandGroup key={group.key} heading={group.label}>
                    {group.hits.map((hit) => {
                      const meta = KIND_META[hit.kind];
                      const Icon = meta?.icon ?? FileText;
                      return (
                        <CommandItem
                          key={`${hit.kind}-${hit.id}`}
                          value={`${hit.kind}-${hit.id}`}
                          onSelect={() => go(hit)}
                          className="gap-2.5 py-2.5"
                        >
                          <Icon
                            className={`w-4 h-4 shrink-0 ${meta?.color ?? "text-muted-foreground"}`}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="font-medium text-sm truncate">
                              {hit.label}
                            </div>
                            {hit.description && (
                              <div className="text-xs text-muted-foreground truncate">
                                {hit.description}
                              </div>
                            )}
                          </div>
                          {hit.badge && (
                            <Badge
                              variant="outline"
                              className="text-[10px] shrink-0 capitalize"
                            >
                              {hit.badge}
                            </Badge>
                          )}
                        </CommandItem>
                      );
                    })}
                  </CommandGroup>
                ))}
            </CommandList>
          </Command>
        </DialogContent>
      </Dialog>
    </>
  );
}
