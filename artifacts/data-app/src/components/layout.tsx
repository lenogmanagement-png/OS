import { ReactNode } from "react";
import { Link, useLocation } from "wouter";
import {
  LayoutDashboard, FileText, Clock, LayoutGrid, Workflow, History, Gauge,
} from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { GlobalSearch } from "@/components/global-search";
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
  const isActive = (href: string) =>
    href === "/" ? location === "/" : location.startsWith(href);

  return (
    <SidebarProvider>
      <div className="flex min-h-screen w-full bg-background">
        <Sidebar className="border-r border-sidebar-border">
          <SidebarHeader className="px-4 py-4 border-b border-sidebar-border">
            <div className="bg-white rounded-lg px-3 py-2.5 flex items-center justify-center">
              <img src={logoUrl} alt="Lenog" className="h-8 object-contain" />
            </div>
            <div className="mt-3">
              <div className="font-bold text-sm text-white leading-tight">Operation Department</div>
              <div className="text-[11px] text-white/60 leading-tight mt-0.5">Operating System</div>
            </div>
            <div className="mt-3">
              <GlobalSearch />
            </div>
          </SidebarHeader>

          <SidebarContent className="pt-2">
            {NAV_GROUPS.map((group) => (
              <SidebarGroup key={group.label}>
                <SidebarGroupLabel className="text-white/40 text-[10px] uppercase tracking-widest px-4 pb-1">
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
                            className="text-white/80 hover:text-white hover:bg-white/10 data-[active=true]:bg-white/15 data-[active=true]:text-white data-[active=true]:font-semibold rounded-lg mx-2"
                          >
                            <Link href={item.href}>
                              <Icon className="w-4 h-4" />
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

          <div className="mt-auto px-4 py-4 border-t border-white/10">
            <p className="text-[10px] text-white/40 text-center leading-relaxed">
              Operation Department<br />Operating System · Lenog
            </p>
          </div>
        </Sidebar>

        <div className="flex-1 flex flex-col min-h-screen overflow-hidden">
          <header className="h-14 border-b border-border flex items-center px-4 lg:hidden bg-background gap-3">
            <SidebarTrigger />
            <img src={logoUrl} alt="Lenog" className="h-6 object-contain" />
            <span className="font-bold text-sm">Operation Dept OS</span>
          </header>
          <main className="flex-1 overflow-y-auto bg-background">
            {children}
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}
