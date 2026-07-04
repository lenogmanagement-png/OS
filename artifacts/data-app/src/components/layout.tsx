import { ReactNode } from "react";
import { Link, useLocation } from "wouter";
import {
  LayoutDashboard, FileText, Clock, LayoutGrid, Workflow, History, Gauge,
  Moon, Sun,
} from "lucide-react";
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
} from "@/components/ui/sidebar";
import { GlobalSearch } from "@/components/global-search";
import { useTheme } from "@/components/theme-provider";
import logoUrl from "@assets/logo_lenog_1783142058982.jpeg";

type NavItem = { href: string; label: string; icon: typeof LayoutDashboard };

const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: "Operations",
    items: [
      { href: "/", label: "Dashboard", icon: LayoutDashboard },
      { href: "/contracts", label: "Contract Record", icon: FileText },
      { href: "/board", label: "Workflow Board", icon: LayoutGrid },
      { href: "/timesheet-mcs", label: "Timesheet & MCS", icon: Clock },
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

export function AppLayout({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const { theme, toggleTheme } = useTheme();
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
          </header>

          <main className="flex-1 overflow-y-auto bg-background">
            {children}
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}
