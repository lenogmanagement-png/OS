import { ReactNode, useMemo } from "react";
import { Link, useLocation } from "wouter";
import {
  LayoutDashboard, FileText, Clock, LayoutGrid, Workflow, History, Gauge,
  Moon, Sun, ChevronRight, Hash, ArrowLeft, ShieldCheck, LogOut, ShieldAlert,
} from "lucide-react";
import { useAuth } from "@/components/auth-provider";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  SidebarMenuSub,
  SidebarMenuSubItem,
  SidebarMenuSubButton,
} from "@/components/ui/sidebar";
import { GlobalSearch } from "@/components/global-search";
import { useTheme } from "@/components/theme-provider";
import logoUrl from "@assets/logo_lenog_1783142058982.jpeg";
import { useQuery } from "@tanstack/react-query";
import { getContract, getContractChildren } from "@workspace/api-client-react";
import type { Contract } from "@workspace/api-client-react";

type NavItem = { href: string; label: string; icon: typeof LayoutDashboard };

const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: "Operations",
    items: [
      { href: "/", label: "Dashboard", icon: LayoutDashboard },
      { href: "/contracts", label: "Contract Record", icon: FileText },
      { href: "/board", label: "Workflow Board", icon: LayoutGrid },
      { href: "/timesheet-mcs", label: "Timesheet & Manpower Control Sheet", icon: Clock },
      { href: "/performance", label: "Performance", icon: Gauge },
    ],
  },
  {
    label: "System",
    items: [
      { href: "/workflow", label: "Digital Workflow", icon: Workflow },
      { href: "/activity", label: "Activity Log", icon: History },
    ],
  },
];

/* ─── Context-aware sidebar tree ───────────────────────────────────────────── */

type Crumb = { label: string; href: string; indent: number; isActive: boolean; type: "top" | "contract" | "tab" | "srf" };

function useContextCrumbs(location: string): Crumb[] {
  // Match routes that need contextual tree:
  // /contracts/:id        -> parent contract workspace
  // /contracts/:id/edit   -> edit parent contract
  // /contracts/:id?#tab   -> workspace with tab
  // /contracts/new?parentId=X -> new SRF under parent
  const m = location.match(/^\/contracts(?:\/)?(.+)$/);
  if (!m) return [];
  const rest = m[1];

  // /contracts (list page) — no contextual tree needed
  if (!rest) return [];

  // /contracts/new
  if (rest === "new") return [];

  // Parse contract workspace or form paths
  const parts = rest.split("/");
  if (parts.length >= 1) {
    const maybeId = parts[0];
    const id = parseInt(maybeId, 10);
    if (!isNaN(id)) {
      // We are inside a contract/SRF context.
      // Return a placeholder; actual labels fetched via query below.
      return [{ label: "", href: `/contracts/${id}`, indent: 0, isActive: false, type: "contract" }];
    }
  }
  return [];
}

function ContextTree({ location }: { location: string }) {
  const baseCrumbs = useContextCrumbs(location);
  const contractId = baseCrumbs[0]?.type === "contract" ? parseInt(baseCrumbs[0].href.replace("/contracts/", ""), 10) : null;

  // Fetch the contract at this URL (could be parent or child SRF)
  const contractQuery = useQuery<Contract>({
    queryKey: ["sidebar-context", "contract", contractId],
    queryFn: () => getContract(contractId as number),
    enabled: !!contractId,
    staleTime: 5 * 60 * 1000,
  });

  // When viewing a child SRF, also fetch its parent for the tree label
  const parentId = contractQuery.data?.parentContractId ?? null;
  const parentQuery = useQuery<Contract>({
    queryKey: ["sidebar-context", "parent", parentId],
    queryFn: () => getContract(parentId as number),
    enabled: !!parentId,
    staleTime: 5 * 60 * 1000,
  });

  // Fetch children for SRF list (only when on a parent contract page)
  const childrenQuery = useQuery<Contract[]>({
    queryKey: ["sidebar-context", "children", contractId],
    queryFn: () => getContractChildren(contractId as number),
    enabled: !!contractId && !contractQuery.data?.parentContractId,
    staleTime: 5 * 60 * 1000,
  });

  const crumbs = useMemo((): Crumb[] => {
    const result: Crumb[] = [];

    // Parse the URL parts
    const m = location.match(/^\/contracts(?:\/)?(.+)$/);
    if (!m) return result;
    const rest = m[1];
    if (!rest || rest === "new") return result;

    const parts = rest.split("/");
    const rawId = parts[0];
    const id = parseInt(rawId, 10);
    if (isNaN(id)) return result;

    const contract = contractQuery.data;
    if (!contract) return result;

    const isChildSrf = !!contract.parentContractId;
    const parentId = isChildSrf ? contract.parentContractId : id;

    // ── Level 1: Top nav item ──
    result.push({
      label: "Contract Record",
      href: "/contracts",
      indent: 0,
      isActive: false,
      type: "top",
    });

    // ── Level 2: Parent Contract ──
    const parentContract = isChildSrf ? parentQuery.data : contract;
    const parentLabel = parentContract
      ? (parentContract.ctrNumber || parentContract.srfReference || `#${parentContract.id}`)
      : (isChildSrf ? `#${parentId}` : (contract.ctrNumber || contract.srfReference || `#${id}`));

    const parentHref = `/contracts/${parentId}`;
    const onParent = location === parentHref || location.startsWith(`${parentHref}#`);

    result.push({
      label: parentLabel,
      href: parentHref,
      indent: 1,
      isActive: onParent && !isChildSrf,
      type: "contract",
    });

    // ── Level 3: Tab (only when on parent contract workspace, not edit/new) ──
    if (!isChildSrf && !location.includes("/edit")) {
      const hash = typeof window !== "undefined" ? window.location.hash.replace("#", "") : "";
      const tabId = hash || "overview";
      const tabNames: Record<string, string> = {
        overview: "Overview",
        analysis: "Analysis",
        "contract-records": "SRF List",
        "srf-board": "SRF Kanban",
        "manpower-planner": "Manpower Planner",
        manpower: "Active Manpower",
        sor: "Schedule of Rate",
      };
      result.push({
        label: tabNames[tabId] || tabId,
        href: `${parentHref}#${tabId}`,
        indent: 2,
        isActive: true,
        type: "tab",
      });

      // ── Level 4: SRF items (only when on SRF List tab) ──
      if (tabId === "contract-records") {
        const children = childrenQuery.data ?? [];
        children.slice(0, 8).forEach((child) => {
          const childHref = `/contracts/${child.id}`;
          const childLabel = child.srfReference || child.quotationNo || `#${child.id}`;
          result.push({
            label: childLabel,
            href: childHref,
            indent: 3,
            isActive: location === childHref,
            type: "srf",
          });
        });
        if (children.length > 8) {
          result.push({
            label: `+${children.length - 8} more…`,
            href: `${parentHref}#contract-records`,
            indent: 3,
            isActive: false,
            type: "srf",
          });
        }
      }
    }

    // ── Level 3: Current child SRF (when viewing a child SRF) ──
    if (isChildSrf) {
      const srfLabel = contract.srfReference || contract.quotationNo || `#${contract.id}`;
      result.push({
        label: srfLabel,
        href: `/contracts/${contract.id}`,
        indent: 2,
        isActive: true,
        type: "srf",
      });
    }

    return result;
  }, [location, contractQuery.data, parentQuery.data, childrenQuery.data]);

  if (crumbs.length === 0) return null;

  return (
    <SidebarGroup>
      <SidebarGroupLabel className="text-sidebar-foreground/40 text-[9px] uppercase tracking-widest px-3 pb-1">
        You are here
      </SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          {crumbs.map((crumb, i) => (
            <SidebarMenuItem key={`${crumb.href}-${i}`}>
              <SidebarMenuButton
                asChild
                isActive={crumb.isActive}
                className={`text-sidebar-foreground/80 hover:text-sidebar-foreground hover:bg-sidebar-foreground/10 data-[active=true]:bg-sidebar-foreground/15 data-[active=true]:text-sidebar-foreground data-[active=true]:font-semibold rounded-md mx-1 text-[11px] ${
                  crumb.indent === 0 ? "h-8 font-medium" : "h-6"
                }`}
                style={{ paddingLeft: `${8 + crumb.indent * 14}px` }}
              >
                <Link href={crumb.href}>
                  {crumb.indent === 0 ? (
                    <FileText className="w-3 h-3 shrink-0" />
                  ) : crumb.type === "contract" ? (
                    <Hash className="w-3 h-3 shrink-0 opacity-60" />
                  ) : crumb.type === "tab" ? (
                    <ChevronRight className="w-3 h-3 shrink-0 opacity-50" />
                  ) : (
                    <span className="w-3 h-3 shrink-0 inline-block" />
                  )}
                  <span className="truncate">{crumb.label}</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

/* ─── Layout ─────────────────────────────────────────────────────────────────── */

export function AppLayout({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const { theme, toggleTheme } = useTheme();
  const { user, logout } = useAuth();
  const isActive = (href: string) =>
    href === "/" ? location === "/" : location.startsWith(href);

  return (
    <SidebarProvider>
      <div className="flex min-h-screen w-full bg-background">
        {/* Slim Sidebar */}
        <Sidebar className="border-r border-sidebar-border w-[220px] shrink-0">
          <div className="px-3 py-3 border-b border-sidebar-border">
            <div className="flex items-center gap-2">
              <img src={logoUrl} alt="Lenog" className="h-7 object-contain rounded" />
              <div>
                <div className="font-bold text-[13px] text-sidebar-foreground leading-tight">LENOG Group</div>
                <div className="text-[10px] text-sidebar-foreground/60 leading-tight">Contract Management System</div>
              </div>
            </div>
          </div>

          <SidebarContent className="pt-2">
            {NAV_GROUPS.map((group) => (
              <SidebarGroup key={group.label}>
                <SidebarGroupLabel className="text-sidebar-foreground/40 text-[9px] uppercase tracking-widest px-3 pb-1">
                  {group.label}
                </SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const active = isActive(item.href);
                      return (
                        <SidebarMenuItem key={item.href}>
                          <SidebarMenuButton
                            asChild
                            isActive={active}
                            className="text-sidebar-foreground/80 hover:text-sidebar-foreground hover:bg-sidebar-foreground/10 data-[active=true]:bg-sidebar-foreground/15 data-[active=true]:text-sidebar-foreground data-[active=true]:font-semibold rounded-md mx-1 h-8 text-[12px]"
                          >
                            <Link href={item.href}>
                              <Icon className="w-3.5 h-3.5" />
                              <span>{item.label}</span>
                            </Link>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      );
                    })}
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            ))}

            {(user?.role === "super_admin" || (user?.companyType === "lenog" && user?.department === "Operation")) && (
              <SidebarGroup>
                <SidebarGroupLabel className="text-sidebar-foreground/40 text-[9px] uppercase tracking-widest px-3 pb-1">
                  HSE
                </SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        asChild
                        isActive={isActive("/hse/manpower")}
                        className="text-sidebar-foreground/80 hover:text-sidebar-foreground hover:bg-sidebar-foreground/10 data-[active=true]:bg-sidebar-foreground/15 data-[active=true]:text-sidebar-foreground data-[active=true]:font-semibold rounded-md mx-1 h-8 text-[12px]"
                      >
                        <Link href="/hse/manpower">
                          <ShieldAlert className="w-3.5 h-3.5" />
                          <span>Manpower Entry Monitoring</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        asChild
                        isActive={isActive("/hse/uauc")}
                        className="text-sidebar-foreground/80 hover:text-sidebar-foreground hover:bg-sidebar-foreground/10 data-[active=true]:bg-sidebar-foreground/15 data-[active=true]:text-sidebar-foreground data-[active=true]:font-semibold rounded-md mx-1 h-8 text-[12px]"
                      >
                        <Link href="/hse/uauc">
                          <ShieldAlert className="w-3.5 h-3.5" />
                          <span>UAUC Submission Record</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        asChild
                        isActive={isActive("/hse/safe-manhours")}
                        className="text-sidebar-foreground/80 hover:text-sidebar-foreground hover:bg-sidebar-foreground/10 data-[active=true]:bg-sidebar-foreground/15 data-[active=true]:text-sidebar-foreground data-[active=true]:font-semibold rounded-md mx-1 h-8 text-[12px]"
                      >
                        <Link href="/hse/safe-manhours">
                          <ShieldAlert className="w-3.5 h-3.5" />
                          <span>Safe Manhours</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        asChild
                        isActive={isActive("/hse/weekly-activity")}
                        className="text-sidebar-foreground/80 hover:text-sidebar-foreground hover:bg-sidebar-foreground/10 data-[active=true]:bg-sidebar-foreground/15 data-[active=true]:text-sidebar-foreground data-[active=true]:font-semibold rounded-md mx-1 h-8 text-[12px]"
                      >
                        <Link href="/hse/weekly-activity">
                          <ShieldAlert className="w-3.5 h-3.5" />
                          <span>Weekly Activity Schedule</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        asChild
                        isActive={isActive("/hse/inspections")}
                        className="text-sidebar-foreground/80 hover:text-sidebar-foreground hover:bg-sidebar-foreground/10 data-[active=true]:bg-sidebar-foreground/15 data-[active=true]:text-sidebar-foreground data-[active=true]:font-semibold rounded-md mx-1 h-8 text-[12px]"
                      >
                        <Link href="/hse/inspections">
                          <ShieldAlert className="w-3.5 h-3.5" />
                          <span>Inspection Schedule</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        asChild
                        isActive={isActive("/hse/boc")}
                        className="text-sidebar-foreground/80 hover:text-sidebar-foreground hover:bg-sidebar-foreground/10 data-[active=true]:bg-sidebar-foreground/15 data-[active=true]:text-sidebar-foreground data-[active=true]:font-semibold rounded-md mx-1 h-8 text-[12px]"
                      >
                        <Link href="/hse/boc">
                          <ShieldAlert className="w-3.5 h-3.5" />
                          <span>BOC Record</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        asChild
                        isActive={isActive("/hse/open-action-items")}
                        className="text-sidebar-foreground/80 hover:text-sidebar-foreground hover:bg-sidebar-foreground/10 data-[active=true]:bg-sidebar-foreground/15 data-[active=true]:text-sidebar-foreground data-[active=true]:font-semibold rounded-md mx-1 h-8 text-[12px]"
                      >
                        <Link href="/hse/open-action-items">
                          <ShieldAlert className="w-3.5 h-3.5" />
                          <span>Open Action Item</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            )}

            {user?.role === "super_admin" && (
              <SidebarGroup>
                <SidebarGroupLabel className="text-sidebar-foreground/40 text-[9px] uppercase tracking-widest px-3 pb-1">
                  Admin
                </SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        asChild
                        isActive={isActive("/admin/users")}
                        className="text-sidebar-foreground/80 hover:text-sidebar-foreground hover:bg-sidebar-foreground/10 data-[active=true]:bg-sidebar-foreground/15 data-[active=true]:text-sidebar-foreground data-[active=true]:font-semibold rounded-md mx-1 h-8 text-[12px]"
                      >
                        <Link href="/admin/users">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>Users</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            )}

            {/* Dynamic "You are here" tree */}
            <ContextTree location={location} />
          </SidebarContent>

          <div className="mt-auto px-3 py-3 border-t border-sidebar-border">
            <div className="flex items-center justify-between">
              <p className="text-[9px] text-sidebar-foreground/40">
                Operation Dept OS · Lenog
              </p>
              <button
                onClick={toggleTheme}
                className="p-1 rounded hover:bg-sidebar-foreground/10 text-sidebar-foreground/60 hover:text-sidebar-foreground transition-colors"
                title={`Switch to ${theme === "light" ? "dark" : "light"} mode`}
              >
                {theme === "light" ? <Moon className="h-3 w-3" /> : <Sun className="h-3 w-3" />}
              </button>
            </div>
          </div>
        </Sidebar>

        <div className="flex-1 flex flex-col min-h-screen overflow-hidden">
          {/* Top header bar */}
          <header className="h-12 border-b border-border bg-card flex items-center px-4 gap-3 shrink-0">
            <div className="lg:hidden">
              <SidebarTrigger />
            </div>
            <img src={logoUrl} alt="Lenog" className="h-5 object-contain rounded hidden lg:block" />
            <div className="h-4 w-px bg-border hidden lg:block" />
            <span className="text-xs font-semibold text-muted-foreground hidden lg:block">LENOG Group</span>
            <div className="flex-1" />
            <div className="w-48">
              <GlobalSearch />
            </div>
            <button
              onClick={toggleTheme}
              className="p-1.5 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
              title={`Switch to ${theme === "light" ? "dark" : "light"} mode`}
            >
              {theme === "light" ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
            </button>
            {user && (
              <div className="flex items-center gap-2 pl-2 ml-1 border-l border-border">
                <span className="text-xs text-muted-foreground hidden sm:block">
                  {user.firstName} {user.lastName}
                </span>
                <button
                  onClick={() => logout()}
                  className="p-1.5 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                  title="Sign out"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </header>

          <main className="flex-1 overflow-y-auto bg-background">
            {children}
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}
