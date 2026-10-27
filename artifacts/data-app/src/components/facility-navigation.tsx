import { Link, useLocation } from "wouter";
import { FileStack, ClipboardList, CalendarCheck } from "lucide-react";

/** Facility-local navigation. The global sidebar and top bar remain unchanged. */
export function FacilityNavigation() {
  const [location] = useLocation();
  return (
    <nav
      aria-label="Facility sections"
      className="flex flex-wrap gap-1 rounded-xl border bg-card p-1"
    >
      {[
        {
          href: "/facility/e-forms",
          label: "E-Form Templates",
          icon: FileStack,
        },
        {
          href: "/facility/my-requests",
          label: "My Requests",
          icon: ClipboardList,
        },
        {
          href: "/facility/request-management",
          label: "Request Management",
          icon: ClipboardList,
        },
        {
          href: "/facility/bookings",
          label: "Booking System",
          icon: CalendarCheck,
        },
      ].map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          aria-current={location === href ? "page" : undefined}
          className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${location === href ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}
        >
          <Icon className="h-4 w-4" />
          {label}
        </Link>
      ))}
    </nav>
  );
}
