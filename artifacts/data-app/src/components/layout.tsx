import { hasModuleAccess, hasAdminAccess } from "@workspace/db/permissions";
import { ReactNode, useState } from "react";
import { Link, useLocation } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  LayoutDashboard,
  FileText,
  LayoutGrid,
  History,
  Gauge,
  BarChart3,
  Moon,
  Sun,
  ChevronDown,
  ShieldCheck,
  HardHat,
  CalendarX,
  Clock,
  LogOut,
  ShieldAlert,
  ClipboardList,
  ClipboardCheck,
  TrendingUp,
  Briefcase,
  Settings,
  Contact,
  RefreshCw,
  Network,
  Hash,
  Sparkles,
  Users,
  GraduationCap,
  Star,
  Link2,
  UserCircle,
  IdCard,
  ChevronRight,
  MoreHorizontal,
  FileSignature,
  Wallet,
  MessageSquareQuote,
  Layers,
  FileStack,
  CalendarCheck,
  Building2,
  Settings2,
  UserMinus,
  CalendarX2,
  Recycle,
  FolderKanban,
  MapPin,
  CalendarRange,
  Home,
  Database,
  UserPlus,
} from "lucide-react";
import { useAuth } from "@/components/auth-provider";
import { fetchSsoConfig } from "@/lib/auth-api";
import { useToast } from "@/hooks/use-toast";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { TutorialButton } from "@/tutorial/tutorial-launcher";
import { NotificationBell } from "@/components/notification-bell";
import { PresentationModeToggle } from "@/components/presentation-mode";
import { GlobalSearch } from "@/components/global-search";
import { useTheme } from "@/components/theme-provider";
import logoMark from "@/assets/lenog-mark.png";

type NavItem = {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  badge?: number;
  // If present, this item renders as a nested sub-group (its own small
  // toggle) instead of a direct link — href is unused in that case, just
  // keep it as an empty string for the type.
  items?: NavItem[];
};

// True if this item or any item nested inside it points at the current
// page — used so a parent group auto-expands when you're already
// somewhere inside it, however deep.
function containsActive(
  item: NavItem,
  isActive: (href: string) => boolean,
): boolean {
  if (isActive(item.href)) return true;
  return item.items?.some((child) => containsActive(child, isActive)) ?? false;
}

// Height animation for the nav dropdowns. The collapsible-down/up keyframes
// come from tw-animate-css and interpolate to Radix's own measured content
// height, so nothing here has to know how tall a module's list is.
// `overflow-hidden` is what keeps the items clipped while that height is
// mid-flight; without it they spill past the closing panel.
const NAV_COLLAPSE_ANIM =
  "overflow-hidden motion-reduce:animate-none " +
  "data-[state=open]:animate-collapsible-down " +
  "data-[state=closed]:animate-collapsible-up";

// The top-level sidebar sections, in the exact order they should render.
// Each one is a dropdown: clicking the header expands/collapses its module list.
const CONTRACT_MANAGEMENT_ITEMS: NavItem[] = [
  { href: "/", label: "Personal Workspace", icon: LayoutDashboard },
  { href: "/dashboard", label: "Dashboard", icon: BarChart3 },
  { href: "/contracts", label: "Contract Record", icon: FileText },
  {
    href: "/weekly-progress",
    label: "Weekly Contract Progress Update",
    icon: CalendarRange,
  },
  {
    href: "/alignment-meeting-minute",
    label: "Alignment Meeting Minute",
    icon: ClipboardList,
  },
  { href: "/contact-depository", label: "Contact Depository", icon: Contact },
  {
    href: "",
    label: "Quotation",
    icon: FileText,
    items: [
      {
        href: "/quotation-running-numbers",
        label: "Quotation Running Number",
        icon: Hash,
      },
      {
        href: "/initial-quotation",
        label: "Initial Quotation",
        icon: FileText,
      },
    ],
  },
  {
    href: "",
    label: "Others",
    icon: MoreHorizontal,
    items: [
      { href: "/board", label: "Workflow Board", icon: LayoutGrid },
      { href: "/performance", label: "Performance", icon: Gauge },
    ],
  },
];

/**
 * HR Contract Administration — a module in its own right, at the same level
 * as Contract Management, gated on `hr_administration`.
 *
 * It spent 2026-08-17 to 2026-10-06 as a sub-group inside Contract Management
 * and came back out on request. Being its own section also means someone
 * granted this module without Contract Management now sees it in the nav;
 * while nested, it was hidden along with the module that held it, though the
 * pages were reachable by URL all along.
 */
const HR_CONTRACT_ADMINISTRATION_ITEMS: NavItem[] = [
  {
    href: "/admin/manpower-database",
    label: "Overall Manpower Database",
    icon: Database,
  },
  {
    href: "/admin/potential-manpower",
    label: "Potential Manpower",
    icon: UserPlus,
  },
  {
    href: "/admin/offer-letters",
    label: "Offer Letter Register",
    icon: FileSignature,
  },
  {
    href: "/admin/payroll-summary",
    label: "Payroll Summary",
    icon: Wallet,
  },
];

/**
 * OEBT — Operational Excellence & Business Transformation. A module in its
 * own right, at the same level as Contract Management rather than under it.
 */
const OEBT_ITEMS: NavItem[] = [
  {
    href: "/oebt/improvement-plans",
    label: "Process Improvement Action Plan",
    icon: TrendingUp,
  },
  { href: "/oebt/capa", label: "CAPA", icon: ClipboardCheck },
  {
    href: "",
    label: "Workload Tracker",
    icon: Gauge,
    items: [
      { href: "/oebt/workload/dashboard", label: "Workload Dashboard", icon: BarChart3 },
      { href: "/oebt/workload/update", label: "Update Workload", icon: ClipboardList },
      { href: "/oebt/workload/calendar", label: "Activity Calendar", icon: CalendarRange },
    ],
  },
  {
    // A nested sub-group: the tracker itself is not a page, the two service
    // lines under it are.
    href: "",
    label: "Client Feedback Action Tracker",
    icon: MessageSquareQuote,
    items: [
      {
        href: "/oebt/client-feedback/manpower-supply",
        label: "Manpower Supply Services",
        icon: Users,
      },
      {
        href: "/oebt/client-feedback/other-services",
        label: "Other Services",
        icon: Layers,
      },
    ],
  },
];

const OPERATION_REPORT_ITEMS: NavItem[] = [
  { href: "/operation-report", label: "Departmental Report", icon: FileText },
];

/**
 * Facility Management — the e-form tool and the booking system it feeds. A
 * module in its own right, at the same level as OEBT.
 */
const FACILITY_ITEMS: NavItem[] = [
  {
    href: "/facility/e-forms",
    label: "E-Form Templates",
    icon: FileStack,
  },
  {
    href: "/facility/bookings",
    label: "Booking System",
    icon: CalendarCheck,
  },
];

const SYSTEM_ITEMS: NavItem[] = [
  { href: "/activity", label: "Activity Log", icon: History },
  { href: "/system/companies", label: "Company Register", icon: Building2 },
];

const ADMIN_ITEMS: NavItem[] = [
  { href: "/admin/ai-assistant", label: "AI Assistant", icon: Sparkles },
  { href: "/admin/users", label: "Users", icon: ShieldCheck },
  { href: "/admin/account-profiles", label: "Account Profiles", icon: IdCard },
  { href: "/admin/process-ownership", label: "Process Ownership", icon: Network },
  { href: "/admin/login-monitoring", label: "Login Monitoring", icon: Clock },
];

/* ─── Collapsible nav group (dropdown) ─────────────────────────────────────── */

/**
 * A whole module reduced to its icon, for the shrunken sidebar.
 *
 * The items don't disappear — they move into a dropdown anchored to the
 * icon, so every page stays two clicks away at any width. Flattens one level
 * of nesting (sub-groups like "Contract Manpower Management" become a
 * labelled section) because a submenu inside a 3rem-wide rail is more
 * fiddly than it is useful.
 */
function CollapsedNavGroup({
  label,
  icon: HeaderIcon,
  items,
  isActive,
}: {
  label: string;
  icon: typeof LayoutDashboard;
  items: NavItem[];
  isActive: (href: string) => boolean;
}) {
  const active = items.some((item) => containsActive(item, isActive));

  return (
    <SidebarGroup className="py-0.5 px-1.5">
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={label}
                data-tour={`nav-group:${label}`}
                className={`w-full flex items-center justify-center h-9 rounded-lg transition-colors ${
                  active
                    ? "bg-sidebar-foreground/15 text-sidebar-foreground"
                    : "text-sidebar-foreground/70 hover:text-sidebar-foreground hover:bg-sidebar-foreground/10"
                }`}
              >
                <HeaderIcon className="w-4.5 h-4.5" />
              </button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="right">{label}</TooltipContent>
        </Tooltip>
        <DropdownMenuContent side="right" align="start" className="w-60">
          <DropdownMenuLabel className="text-[11px] uppercase tracking-widest text-muted-foreground">
            {label}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {items.map((item) =>
            item.items && item.items.length > 0 ? (
              <div key={item.label}>
                <DropdownMenuLabel className="text-[10px] font-normal text-muted-foreground pt-2">
                  {item.label}
                </DropdownMenuLabel>
                {item.items.map((child) => (
                  <DropdownMenuItem key={child.href} asChild>
                    <Link href={child.href} data-tour={`nav:${child.href}`} className="gap-2 cursor-pointer">
                      <child.icon className="w-3.5 h-3.5" />
                      <span className="flex-1 whitespace-normal break-words leading-tight">
                        {child.label}
                      </span>
                    </Link>
                  </DropdownMenuItem>
                ))}
              </div>
            ) : (
              <DropdownMenuItem key={item.href} asChild>
                <Link href={item.href} data-tour={`nav:${item.href}`} className="gap-2 cursor-pointer">
                  <item.icon className="w-3.5 h-3.5" />
                  <span className="flex-1 whitespace-normal break-words leading-tight">
                    {item.label}
                  </span>
                  {!!item.badge && (
                    <span className="shrink-0 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center">
                      {item.badge > 99 ? "99+" : item.badge}
                    </span>
                  )}
                </Link>
              </DropdownMenuItem>
            ),
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarGroup>
  );
}

function NavGroupSection({
  label,
  icon: HeaderIcon,
  items,
  isActive,
  variant = "plain",
  open,
  onOpenChange,
}: {
  label: string;
  icon: typeof LayoutDashboard;
  items: NavItem[];
  isActive: (href: string) => boolean;
  variant?: "card" | "plain";
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { state, isMobile } = useSidebar();
  // On mobile the sidebar opens as a full-width sheet, so it is never in the
  // icon rail state however `state` reads.
  if (state === "collapsed" && !isMobile) {
    return (
      <CollapsedNavGroup
        label={label}
        icon={HeaderIcon}
        items={items}
        isActive={isActive}
      />
    );
  }
  return (
    <ExpandedNavGroup
      label={label}
      icon={HeaderIcon}
      items={items}
      isActive={isActive}
      variant={variant}
      open={open}
      onOpenChange={onOpenChange}
    />
  );
}

function ExpandedNavGroup({
  label,
  icon: HeaderIcon,
  items,
  isActive,
  variant = "plain",
  open,
  onOpenChange,
}: {
  label: string;
  icon: typeof LayoutDashboard;
  items: NavItem[];
  isActive: (href: string) => boolean;
  variant?: "card" | "plain";
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  // Open/closed is owned by AppLayout so that opening one module can close
  // the others — see the accordion note there. Which module starts open is
  // decided there too, from the page being loaded.
  //
  // The same rule applies one level down, and this is the shared owner for
  // it: opening a sub-module closes its siblings within this module.
  //
  // Starts at `null` — every sub-module shut. It used to open whichever one
  // held the current page; the nav now always starts fully collapsed, so the
  // list reads as a short index rather than opening pre-expanded.
  const [openNested, setOpenNested] = useState<string | null>(null);
  const isCard = variant === "card";

  return (
    <SidebarGroup className={isCard ? "py-1 px-2" : "py-0.5"}>
      <Collapsible
        open={open}
        onOpenChange={onOpenChange}
        className={
          isCard
            ? "rounded-xl border border-white/[0.07] bg-white/[0.035] overflow-hidden shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] transition-colors hover:bg-white/[0.05]"
            : ""
        }
      >
        <CollapsibleTrigger asChild>
          <button
            type="button"
            data-tour={`nav-group:${label}`}
            className={`w-full flex items-center gap-2 text-left rounded-md transition-colors text-sidebar-foreground/80 hover:text-sidebar-foreground ${
              isCard
                ? "px-2.5 py-2 hover:bg-sidebar-foreground/5"
                : "px-3 py-1.5 text-[11px] font-semibold uppercase tracking-widest text-sidebar-foreground/70"
            }`}
          >
            <HeaderIcon
              className={
                isCard
                  ? "w-4 h-4 shrink-0 text-sidebar-foreground/60"
                  : "w-3 h-3 shrink-0"
              }
            />
            <span
              className={`flex-1 min-w-0 text-left whitespace-normal break-words leading-tight ${isCard ? "text-[12px] font-semibold" : ""}`}
            >
              {label}
            </span>
            <ChevronDown
              // Matches the panel's 200ms ease-out so the chevron and the
              // list it controls settle together.
              className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ease-out ${open ? "" : "-rotate-90"}`}
            />
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent className={NAV_COLLAPSE_ANIM}>
          <SidebarMenu className={isCard ? "px-1 pb-1.5" : ""}>
            {items.map((item) =>
              item.items && item.items.length > 0 ? (
                <NestedNavGroup
                  key={item.label}
                  item={item}
                  isActive={isActive}
                  open={openNested === item.label}
                  onOpenChange={(next) =>
                    setOpenNested(next ? item.label : null)
                  }
                />
              ) : (
                <NavLeafItem
                  key={item.href}
                  item={item}
                  isActive={isActive(item.href)}
                />
              ),
            )}
          </SidebarMenu>
        </CollapsibleContent>
      </Collapsible>
    </SidebarGroup>
  );
}

function NavLeafItem({ item, isActive }: { item: NavItem; isActive: boolean }) {
  const Icon = item.icon;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        asChild
        isActive={isActive}
        className="justify-start text-left text-sidebar-foreground/80 hover:text-sidebar-foreground hover:bg-sidebar-foreground/10 data-[active=true]:bg-white/[0.12] data-[active=true]:text-sidebar-foreground data-[active=true]:font-semibold data-[active=true]:shadow-[inset_2px_0_0_hsl(var(--sidebar-ring))] rounded-lg mx-1 h-8 text-[12px]"
      >
        <Link href={item.href} data-tour={`nav:${item.href}`}>
          <Icon className="w-3.5 h-3.5 shrink-0" />
          <span className="text-left flex-1 whitespace-normal break-words leading-tight">
            {item.label}
          </span>
          {!!item.badge && (
            <span className="ml-auto shrink-0 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center">
              {item.badge > 99 ? "99+" : item.badge}
            </span>
          )}
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

// A second-level toggle nested inside a top-level nav group — same idea
// as NavGroupSection but visually smaller/indented, since it's one level
// deeper. Used for sub-modules like "Contract Manpower Management" that
// bundle several pages under one collapsible label.
function NestedNavGroup({
  item,
  isActive,
  open,
  onOpenChange,
}: {
  item: NavItem;
  isActive: (href: string) => boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  // Owned by the enclosing ExpandedNavGroup so opening this one can close
  // its siblings — same reason the module level is owned by AppLayout.
  const Icon = item.icon;

  return (
    <Collapsible open={open} onOpenChange={onOpenChange}>
      <CollapsibleTrigger asChild>
        <button
          type="button"
          data-tour={`nav-group:${item.label}`}
          className="w-full flex items-center gap-2 text-left rounded-md mx-1 min-h-8 py-1.5 px-2 text-[12px] text-sidebar-foreground/70 hover:text-sidebar-foreground hover:bg-sidebar-foreground/10 transition-colors"
        >
          <Icon className="w-3.5 h-3.5 shrink-0" />
          <span className="flex-1 min-w-0 text-left whitespace-normal break-words leading-tight">
            {item.label}
          </span>
          <ChevronDown
            className={`w-3 h-3 shrink-0 transition-transform duration-200 ease-out ${open ? "" : "-rotate-90"}`}
          />
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent className={NAV_COLLAPSE_ANIM}>
        <SidebarMenu className="pl-3">
          {item.items!.map((child) => (
            <NavLeafItem
              key={child.href}
              item={child}
              isActive={isActive(child.href)}
            />
          ))}
        </SidebarMenu>
      </CollapsibleContent>
    </Collapsible>
  );
}

/* ─── Layout ─────────────────────────────────────────────────────────────────── */

/**
 * Whether the sidebar should start expanded.
 *
 * SidebarProvider writes `sidebar_state` on every toggle but only reads it
 * server-side in the framework it ships for; this app is a plain SPA, so
 * without this the sidebar would silently spring back open on every reload
 * and the shrunken state would never survive a page load.
 */
function readSidebarPreference(): boolean {
  if (typeof document === "undefined") return true;
  const match = document.cookie.match(/(?:^|;\s*)sidebar_state=(true|false)/);
  return match ? match[1] === "true" : true;
}

export function AppLayout({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const { theme, toggleTheme } = useTheme();
  const { user, logout, refresh: refreshPermissions } = useAuth();
  // Where the Home button goes: the company portal's system selection.
  // Absent until SSO_PORTAL_URL is set, and then the button isn't drawn.
  const { data: ssoConfig } = useQuery({
    queryKey: ["sso-config"],
    queryFn: fetchSsoConfig,
    staleTime: Infinity,
  });
  const isActive = (href: string) =>
    href === "/" ? location === "/" : location.startsWith(href);

  const hasModule = (key: Parameters<typeof hasModuleAccess>[1]) => hasModuleAccess(user, key);
  const canSeeContractManagement = hasModule("contract_management");
  const canSeeSystem = hasModule("system");
  const canSeeHrAdministration = hasModule("hr_administration");
  const canSeeOebt = hasModule("oebt");
  const canSeeOperationReport = hasModule("operation_report");
  const canSeeFacility = hasModule("facility_management");
  // "Admin" (Users) is intentionally never grantable — stays super-admin-only.
  const canSeeAdmin = hasAdminAccess(user);

  const [refreshing, setRefreshing] = useState(false);
  const qc = useQueryClient();
  const { toast } = useToast();

  async function handleRefreshAll() {
    setRefreshing(true);
    try {
      // Refetches every currently-active query on screen — covers whichever
      // page the person is on without needing a refresh button wired into
      // every individual page.
      await refreshPermissions();
      await qc.invalidateQueries();
      toast({ title: "Refreshed" });
    } catch {
      toast({
        title: "Refresh failed",
        description: "Some data may not have updated.",
        variant: "destructive",
      });
    } finally {
      setRefreshing(false);
    }
  }

  // Due-task count for the Personal Workspace badge — refreshed periodically
  // so it stays roughly current without the user needing to visit the page.
  const { data: taskData } = useQuery<{ categories: { count: number }[] }>({
    queryKey: ["workspace-tasks-badge"],
    queryFn: async () => {
      const r = await fetch("/api/workspace/tasks");
      if (!r.ok) throw new Error("Failed to load tasks");
      return r.json();
    },
    enabled: !!user && canSeeContractManagement,
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
  const dueTaskCount =
    taskData?.categories?.reduce((s, c) => s + c.count, 0) ?? 0;
  const contractManagementItems = CONTRACT_MANAGEMENT_ITEMS.map((item) =>
    item.href === "/" ? { ...item, badge: dueTaskCount } : item,
  );

  // Declared as data rather than inline JSX so the accordion below can find
  // which module holds the current page without duplicating the list.
  const navGroups: {
    label: string;
    icon: typeof LayoutDashboard;
    items: NavItem[];
    variant?: "card" | "plain";
    visible: boolean;
  }[] = [
    {
      label: "Contract Management",
      icon: Briefcase,
      items: contractManagementItems,
      variant: "card",
      visible: canSeeContractManagement,
    },
    {
      label: "HR Contract Administration",
      icon: HardHat,
      items: HR_CONTRACT_ADMINISTRATION_ITEMS,
      variant: "card",
      visible: canSeeHrAdministration,
    },
    {
      label: "OEBT",
      icon: TrendingUp,
      items: OEBT_ITEMS,
      variant: "card",
      visible: canSeeOebt,
    },
    {
      label: "Operation Report",
      icon: FileText,
      items: OPERATION_REPORT_ITEMS,
      variant: "card",
      visible: canSeeOperationReport,
    },
    {
      label: "Facility Management",
      icon: Building2,
      items: FACILITY_ITEMS,
      variant: "card",
      visible: canSeeFacility,
    },
    { label: "System", icon: Settings, items: SYSTEM_ITEMS, visible: canSeeSystem },
    { label: "Admin", icon: ShieldCheck, items: ADMIN_ITEMS, visible: canSeeAdmin },
  ];
  const visibleNavGroups = navGroups.filter((g) => g.visible);

  // Accordion: one module open at a time, so opening a second one shuts the
  // first instead of pushing the nav past the bottom of the viewport. Held
  // here rather than inside each group because only a shared owner can close
  // a sibling.
  //
  // Starts at `null` — every module shut, sub-modules included. It used to
  // open whichever module held the page being loaded; the nav now always
  // starts collapsed, so the sidebar opens as a one-screen index of modules
  // regardless of which URL you land on. The active page is still marked
  // once you open its module.
  const [openNavGroup, setOpenNavGroup] = useState<string | null>(null);

  return (
    <SidebarProvider
      defaultOpen={readSidebarPreference()}
      // The sidebar keeps its original 220px expanded width; the icon rail
      // width is what the collapsed state shrinks to.
      style={
        {
          "--sidebar-width": "220px",
          "--sidebar-width-icon": "3.25rem",
        } as React.CSSProperties
      }
    >
      <div className="flex h-screen w-full bg-background overflow-hidden">
        <Sidebar
          collapsible="icon"
          className="border-r border-sidebar-border shrink-0"
        >
          {/* Company logo, always at the very top. Collapsed, the mark alone
              stays and the wordmark drops away with the rest of the labels. */}
          <div className="px-3 py-3 border-b border-sidebar-border group-data-[collapsible=icon]:px-1.5">
            <Link
              href="/"
              className="flex items-center gap-2 group-data-[collapsible=icon]:justify-center"
            >
              {/* The mark alone, not the full lockup — the lockup is a wide
                  wordmark on a white plate and at 28px rendered as a smudge.
                  Taken from the supplied brand artwork with the white ground
                  removed to real transparency (edge pixels un-composited from
                  white rather than knocked out, so there is no pale fringe on
                  the dark sidebar). The mark is 1.15:1, centred on a square
                  canvas, so object-contain letterboxes it rather than
                  stretching it. */}
              <img
                src={logoMark}
                alt="Lenog"
                className="h-7 w-7 object-contain shrink-0"
              />
              <div className="min-w-0 group-data-[collapsible=icon]:hidden">
                <div className="font-bold text-[13px] text-sidebar-foreground leading-tight">
                  Lenog
                </div>
                <div className="text-[10px] text-sidebar-foreground/60 leading-tight">
                  Operation Department Operating System
                </div>
              </div>
            </Link>
          </div>

          <SidebarContent className="pt-2">
            {visibleNavGroups.length === 0 && (
              <p className="px-3 py-2 text-xs text-sidebar-foreground/80">
                No OPS modules have been assigned. Ask an OPS administrator to review your access.
              </p>
            )}
            {visibleNavGroups.map((group) => (
              <NavGroupSection
                key={group.label}
                label={group.label}
                icon={group.icon}
                items={group.items}
                isActive={isActive}
                variant={group.variant}
                open={openNavGroup === group.label}
                onOpenChange={(next) =>
                  setOpenNavGroup(next ? group.label : null)
                }
              />
            ))}
          </SidebarContent>

          <div className="mt-auto px-3 py-3 border-t border-sidebar-border group-data-[collapsible=icon]:px-1.5">
            <div className="flex items-center justify-between group-data-[collapsible=icon]:justify-center">
              <p className="text-[9px] text-sidebar-foreground/40 group-data-[collapsible=icon]:hidden">
                Operation Dept OS · Lenog
              </p>
              <button
                onClick={toggleTheme}
                className="p-1 rounded hover:bg-sidebar-foreground/10 text-sidebar-foreground/60 hover:text-sidebar-foreground transition-colors"
                title={`Switch to ${theme === "light" ? "dark" : "light"} mode`}
              >
                {theme === "light" ? (
                  <Moon className="h-3 w-3" />
                ) : (
                  <Sun className="h-3 w-3" />
                )}
              </button>
            </div>
          </div>
        </Sidebar>

        <div className="flex-1 flex flex-col overflow-hidden">
          {/* Top header bar */}
          <header className="h-14 border-b border-border/60 bg-card/70 backdrop-blur-xl supports-[backdrop-filter]:bg-card/55 shadow-[0_1px_0_hsl(var(--foreground)/0.02)] flex items-center px-4 gap-3 shrink-0 relative z-10">
            {/* Shrink/expand. Available at every width now, not just mobile —
                it is the control for the icon rail, not just the drawer. */}
            <SidebarTrigger className="shrink-0" />

            {/* Search sits in the middle of the bar: the two side groups are
                equal-basis flex children, so the centre stays centred
                regardless of how wide the right-hand controls get. */}
            {/* Back to the company portal to pick another system. A plain
                link, not a sign-out: the session here stays alive. */}
            {ssoConfig?.portalUrl && (
              <a
                href={ssoConfig.portalUrl}
                className="shrink-0 flex items-center gap-1.5 px-2 py-1.5 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground transition-colors text-xs"
                title="Back to the company portal"
              >
                <Home className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Home</span>
              </a>
            )}
            {/* The tutorial: on every page and for every role. On the left,
                where the header has room for its label; the right-hand group
                is already full beside the centred search bar. */}
            <div className="flex-1 basis-0 min-w-0 flex items-center">
              {/* Inside the left spacer, not beside it, so the spacers stay
                  equal and the search bar stays exactly where it was. */}
              <TutorialButton />
            </div>
            <div className="w-full max-w-xl shrink" data-tour="header-search">
              <GlobalSearch />
            </div>
            <div className="flex-1 basis-0 min-w-0 flex items-center justify-end gap-1">
            {/* Left of the bell — the thing you reach for just before
                sharing a screen. */}
            <PresentationModeToggle />
            <NotificationBell />
            <button
              onClick={handleRefreshAll}
              disabled={refreshing}
              className="p-1.5 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50"
              title="Refresh data on this page"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
              />
            </button>
            {/* The theme toggle moved into the user menu below — it was one
                of three identical toggles once the menu gained one. */}
            {user && (
              <div className="pl-2 ml-1 border-l border-border">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      data-tour="header-user-menu"
                      className="flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground transition-colors max-w-[220px]"
                    >
                      <div className="w-6 h-6 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                        <UserCircle className="h-4 w-4 text-primary" />
                      </div>
                      <span className="text-xs truncate hidden sm:block">
                        {user.firstName} {user.lastName}
                      </span>
                      <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-60">
                    <DropdownMenuLabel className="pb-1">
                      <div className="text-sm font-semibold truncate">
                        {user.firstName} {user.lastName}
                      </div>
                      <div className="text-[11px] font-normal text-muted-foreground truncate">
                        {user.email}
                      </div>
                      {user.position && (
                        <div className="text-[11px] font-normal text-muted-foreground truncate">
                          {user.position}
                        </div>
                      )}
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem asChild>
                      <Link
                        href="/account/profile"
                        className="gap-2 cursor-pointer"
                      >
                        <IdCard className="h-3.5 w-3.5" />
                        <span className="flex-1">Account Profile</span>
                        <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={toggleTheme}
                      className="gap-2 cursor-pointer"
                    >
                      {theme === "light" ? (
                        <Moon className="h-3.5 w-3.5" />
                      ) : (
                        <Sun className="h-3.5 w-3.5" />
                      )}
                      <span>
                        Switch to {theme === "light" ? "dark" : "light"} mode
                      </span>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={() => logout()}
                      className="gap-2 cursor-pointer text-destructive focus:text-destructive"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>Sign out</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            )}
            </div>
          </header>

          <main className="flex-1 overflow-y-auto bg-background dot-grid-bg">
            {children}
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}
