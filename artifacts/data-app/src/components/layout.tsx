import { ReactNode, useState } from "react";
import { Link, useLocation } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  LayoutDashboard,
  FileText,
  LayoutGrid,
  Workflow,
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
  PenTool,
  LogOut,
  ShieldAlert,
  Briefcase,
  Settings,
  Contact,
  RefreshCw,
  Hash,
  Sparkles,
  Users,
  GraduationCap,
  Star,
  Link2,
} from "lucide-react";
import { useAuth } from "@/components/auth-provider";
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
} from "@/components/ui/sidebar";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { GlobalSearch } from "@/components/global-search";
import { useTheme } from "@/components/theme-provider";
import logoUrl from "@assets/logo_lenog_1783142058982.jpeg";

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

// The four top-level sidebar sections, in the exact order they should render.
// Each one is a dropdown: clicking the header expands/collapses its module list.
const CONTRACT_MANAGEMENT_ITEMS: NavItem[] = [
  { href: "/", label: "Personal Workspace", icon: LayoutDashboard },
  { href: "/dashboard", label: "Dashboard", icon: BarChart3 },
  { href: "/contracts", label: "Contract Record", icon: FileText },
  { href: "/contact-depository", label: "Contact Depository", icon: Contact },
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
  { href: "/board", label: "Workflow Board", icon: LayoutGrid },
  { href: "/performance", label: "Performance", icon: Gauge },
];

const HSE_ITEMS: NavItem[] = [
  { href: "/hse/dashboard", label: "HSE Dashboard", icon: ShieldAlert },
  { href: "/hse/risks", label: "Risk Register / HIRARC", icon: ShieldAlert },
  { href: "/hse/ppe", label: "PPE Management", icon: ShieldAlert },
  { href: "/hse/competency", label: "Training & Competency", icon: ShieldAlert },
  {
    href: "/hse/manpower",
    label: "Manpower Entry Monitoring",
    icon: ShieldAlert,
  },
  { href: "/hse/uauc", label: "UAUC Submission Record", icon: ShieldAlert },
  { href: "/hse/incidents", label: "Incident Register", icon: ShieldAlert },
  { href: "/hse/safe-manhours", label: "Safe Manhours", icon: ShieldAlert },
  {
    href: "/hse/weekly-activity",
    label: "Weekly Activity Schedule",
    icon: ShieldAlert,
  },
  { href: "/hse/inspections", label: "Inspection Schedule", icon: ShieldAlert },
  { href: "/hse/boc", label: "BOC Record", icon: ShieldAlert },
  {
    href: "/hse/open-action-items",
    label: "Open Action Item",
    icon: ShieldAlert,
  },
];

const SYSTEM_ITEMS: NavItem[] = [
  { href: "/workflow", label: "Digital Workflow", icon: Workflow },
  { href: "/activity", label: "Activity Log", icon: History },
];

const ADMIN_ITEMS: NavItem[] = [
  { href: "/admin/ai-assistant", label: "AI Assistant", icon: Sparkles },
  { href: "/admin/users", label: "Users", icon: ShieldCheck },
  { href: "/admin/login-monitoring", label: "Login Monitoring", icon: Clock },
  { href: "/admin/signatures", label: "Signature Depository", icon: PenTool },
];

const HRMS_ITEMS: NavItem[] = [
  {
    href: "/hrms/dashboard",
    label: "HRMS Dashboard",
    icon: LayoutDashboard,
  },
  {
    href: "/hrms/employees",
    label: "Employee Directory",
    icon: Users,
  },
  {
    href: "/hrms/training",
    label: "Training & Competency",
    icon: GraduationCap,
  },
  {
    href: "/hrms/recruitment",
    label: "Recruitment Requests",
    icon: Briefcase,
  },
  {
    href: "/hrms/satisfaction",
    label: "Employee Satisfaction",
    icon: Star,
  },
  {
    href: "/hrms/linking",
    label: "Record Linking",
    icon: Link2,
  },
];

const HR_ITEMS: NavItem[] = [
  {
    href: "",
    label: "Contract Manpower Management",
    icon: HardHat,
    items: [
      {
        href: "/admin/manpower-users",
        label: "Manpower Accounts",
        icon: HardHat,
      },
      {
        href: "/admin/leave-cancellations",
        label: "Leave Cancellations",
        icon: CalendarX,
      },
      {
        href: "/admin/overtime-cancellations",
        label: "OT Cancellations",
        icon: Clock,
      },
    ],
  },
];

/* ─── Collapsible nav group (dropdown) ─────────────────────────────────────── */

function NavGroupSection({
  label,
  icon: HeaderIcon,
  items,
  isActive,
  variant = "plain",
}: {
  label: string;
  icon: typeof LayoutDashboard;
  items: NavItem[];
  isActive: (href: string) => boolean;
  variant?: "card" | "plain";
}) {
  // Open by default if the group already contains the page you're on, so
  // landing directly on a URL inside a group doesn't hide it behind a closed
  // dropdown. Otherwise it starts collapsed.
  const [open, setOpen] = useState(() =>
    items.some((item) => containsActive(item, isActive)),
  );
  const isCard = variant === "card";

  return (
    <SidebarGroup className={isCard ? "py-1 px-2" : "py-0.5"}>
      <Collapsible
        open={open}
        onOpenChange={setOpen}
        className={
          isCard
            ? "rounded-xl border border-sidebar-border/70 bg-sidebar-accent/[0.06] overflow-hidden"
            : ""
        }
      >
        <CollapsibleTrigger asChild>
          <button
            type="button"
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
              className={`flex-1 min-w-0 truncate text-left ${isCard ? "text-[12px] font-semibold" : ""}`}
            >
              {label}
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 shrink-0 transition-transform ${open ? "" : "-rotate-90"}`}
            />
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <SidebarMenu className={isCard ? "px-1 pb-1.5" : ""}>
            {items.map((item) =>
              item.items && item.items.length > 0 ? (
                <NestedNavGroup
                  key={item.label}
                  item={item}
                  isActive={isActive}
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
        className="justify-start text-left text-sidebar-foreground/80 hover:text-sidebar-foreground hover:bg-sidebar-foreground/10 data-[active=true]:bg-sidebar-foreground/15 data-[active=true]:text-sidebar-foreground data-[active=true]:font-semibold rounded-md mx-1 h-8 text-[12px]"
      >
        <Link href={item.href}>
          <Icon className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate text-left flex-1">{item.label}</span>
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
}: {
  item: NavItem;
  isActive: (href: string) => boolean;
}) {
  const [open, setOpen] = useState(() => containsActive(item, isActive));
  const Icon = item.icon;

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="w-full flex items-center gap-2 text-left rounded-md mx-1 h-8 px-2 text-[12px] text-sidebar-foreground/70 hover:text-sidebar-foreground hover:bg-sidebar-foreground/10 transition-colors"
        >
          <Icon className="w-3.5 h-3.5 shrink-0" />
          <span className="flex-1 min-w-0 truncate text-left">
            {item.label}
          </span>
          <ChevronDown
            className={`w-3 h-3 shrink-0 transition-transform ${open ? "" : "-rotate-90"}`}
          />
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent>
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

export function AppLayout({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const { theme, toggleTheme } = useTheme();
  const { user, logout } = useAuth();
  const isActive = (href: string) =>
    href === "/" ? location === "/" : location.startsWith(href);

  // Mirrors the backend's hasModuleAccess: super admin always sees everything,
  // a user whose moduleAccess is still null has never been managed by a super
  // admin and keeps full access (so nobody is locked out the moment this
  // feature ships), and once explicitly managed only the granted list applies.
  const hasModule = (
    key: "contract_management" | "hse" | "system" | "hr_administration" | "hrms",
  ) => {
    if (!user) return false;
    if (user.role === "super_admin") return true;
    // An HR super admin always holds HRMS and gains nothing else.
    if (user.role === "hr_super_admin" && key === "hrms") return true;
    if (user.moduleAccess == null) return true;
    return user.moduleAccess.includes(key);
  };
  const canSeeContractManagement = hasModule("contract_management");
  // Legacy fallback kept alongside the module grant: anyone in the Operation
  // department already had HSE access before this feature existed.
  const canSeeHse =
    hasModule("hse") ||
    (user?.companyType === "lenog" && user?.department === "Operation");
  const canSeeSystem = hasModule("system");
  const canSeeHrAdministration = hasModule("hr_administration");
  const canSeeHrms = hasModule("hrms");
  // "Admin" (Users) is intentionally never grantable — stays super-admin-only.
  const canSeeAdmin = user?.role === "super_admin";

  const [refreshing, setRefreshing] = useState(false);
  const qc = useQueryClient();
  const { toast } = useToast();

  async function handleRefreshAll() {
    setRefreshing(true);
    try {
      // Refetches every currently-active query on screen — covers whichever
      // page the person is on without needing a refresh button wired into
      // every individual page.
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

  return (
    <SidebarProvider>
      <div className="flex h-screen w-full bg-background overflow-hidden">
        {/* Slim Sidebar */}
        <Sidebar className="border-r border-sidebar-border w-[220px] shrink-0">
          <div className="px-3 py-3 border-b border-sidebar-border">
            <div className="flex items-center gap-2">
              <img
                src={logoUrl}
                alt="Lenog"
                className="h-7 object-contain rounded"
              />
              <div>
                <div className="font-bold text-[13px] text-sidebar-foreground leading-tight">
                  Lenog
                </div>
                <div className="text-[10px] text-sidebar-foreground/60 leading-tight">
                  Operation Department Operating System
                </div>
              </div>
            </div>
          </div>

          <SidebarContent className="pt-2">
            {canSeeContractManagement && (
              <NavGroupSection
                label="Contract Management"
                icon={Briefcase}
                items={contractManagementItems}
                isActive={isActive}
                variant="card"
              />
            )}
            {canSeeHrms && (
              <NavGroupSection
                label="HRMS"
                icon={Users}
                items={HRMS_ITEMS}
                isActive={isActive}
                variant="card"
              />
            )}
            {canSeeHrAdministration && (
              <NavGroupSection
                label="HR Administration"
                icon={HardHat}
                items={HR_ITEMS}
                isActive={isActive}
                variant="card"
              />
            )}
            {canSeeHse && (
              <NavGroupSection
                label="HSE MS"
                icon={ShieldAlert}
                items={HSE_ITEMS}
                isActive={isActive}
                variant="card"
              />
            )}
            {canSeeSystem && (
              <NavGroupSection
                label="System"
                icon={Settings}
                items={SYSTEM_ITEMS}
                isActive={isActive}
              />
            )}
            {canSeeAdmin && (
              <NavGroupSection
                label="Admin"
                icon={ShieldCheck}
                items={ADMIN_ITEMS}
                isActive={isActive}
              />
            )}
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
          <header className="h-12 border-b border-border bg-card flex items-center px-4 gap-3 shrink-0">
            <div className="lg:hidden">
              <SidebarTrigger />
            </div>
            <img
              src={logoUrl}
              alt="Lenog"
              className="h-5 object-contain rounded hidden lg:block"
            />
            <div className="h-4 w-px bg-border hidden lg:block" />
            <span className="text-xs font-semibold text-muted-foreground hidden lg:block">
              Lenog
            </span>
            <div className="flex-1" />
            <div className="w-48">
              <GlobalSearch />
            </div>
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
            <button
              onClick={toggleTheme}
              className="p-1.5 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
              title={`Switch to ${theme === "light" ? "dark" : "light"} mode`}
            >
              {theme === "light" ? (
                <Moon className="h-3.5 w-3.5" />
              ) : (
                <Sun className="h-3.5 w-3.5" />
              )}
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

          <main className="flex-1 overflow-y-auto bg-background dot-grid-bg">
            {children}
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}
