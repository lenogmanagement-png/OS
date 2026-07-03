import { ReactNode, useState } from "react";
import { Link, useLocation } from "wouter";
import { LayoutDashboard, FileText, Clock, Users, ChevronDown } from "lucide-react";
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
  SidebarMenuSub,
  SidebarMenuSubItem,
  SidebarMenuSubButton,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";

const NAV_ITEMS = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/contracts", label: "Contract Record", icon: FileText },
  { href: "/timesheet-mcs", label: "Timesheet & MCS", icon: Clock },
];

export function AppLayout({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const [menuOpen, setMenuOpen] = useState(true);
  const isActive = (href: string) =>
    href === "/" ? location === "/" : location.startsWith(href);
  const isAnyActive = NAV_ITEMS.some(i => isActive(i.href));

  return (
    <SidebarProvider>
      <div className="flex min-h-screen w-full bg-background">
        <Sidebar className="border-r border-sidebar-border">
          <SidebarHeader className="px-4 py-5 border-b border-sidebar-border">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-white/10 flex items-center justify-center shrink-0">
                <Users className="w-5 h-5 text-white" />
              </div>
              <div>
                <div className="font-bold text-base tracking-tight text-white leading-none">MSC</div>
                <div className="text-[11px] text-white/60 mt-0.5 leading-none">Plant 1 MTCE</div>
              </div>
            </div>
          </SidebarHeader>
          <SidebarContent className="pt-2">
            <SidebarGroup>
              <SidebarGroupLabel className="text-white/40 text-[10px] uppercase tracking-widest px-4 pb-1">Menu</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      onClick={() => setMenuOpen(v => !v)}
                      isActive={isAnyActive}
                      className="text-white/80 hover:text-white hover:bg-white/10 data-[active=true]:bg-white/15 data-[active=true]:text-white rounded-lg mx-2 justify-between"
                    >
                      <span className="flex items-center gap-2">
                        <Users className="w-4 h-4" />
                        <span className="font-medium text-[11px]">Manpower Supply Contract Management</span>
                      </span>
                      <ChevronDown className={`w-3 h-3 transition-transform ${menuOpen ? "rotate-180" : ""}`} />
                    </SidebarMenuButton>
                    {menuOpen && (
                      <SidebarMenuSub>
                        {NAV_ITEMS.map(item => {
                          const Icon = item.icon;
                          const active = isActive(item.href);
                          return (
                            <SidebarMenuSubItem key={item.href}>
                              <SidebarMenuSubButton
                                asChild
                                isActive={active}
                                className="text-white/80 hover:text-white hover:bg-white/10 data-[active=true]:bg-white/15 data-[active=true]:text-white rounded-lg"
                              >
                                <Link href={item.href}>
                                  <Icon className="w-4 h-4" />
                                  <span>{item.label}</span>
                                </Link>
                              </SidebarMenuSubButton>
                            </SidebarMenuSubItem>
                          );
                        })}
                      </SidebarMenuSub>
                    )}
                  </SidebarMenuItem>
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>

          <div className="mt-auto px-4 py-4 border-t border-white/10">
            <p className="text-[10px] text-white/30 text-center">Manpower Supply Contract Management</p>
          </div>
        </Sidebar>

        <div className="flex-1 flex flex-col min-h-screen overflow-hidden">
          <header className="h-12 border-b border-border flex items-center px-4 lg:hidden bg-background">
            <SidebarTrigger />
            <span className="ml-3 font-bold text-sm">MSC</span>
          </header>
          <main className="flex-1 overflow-y-auto bg-background">
            {children}
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}
