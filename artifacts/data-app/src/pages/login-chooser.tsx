import { Link } from "wouter";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Users2, HardHat } from "lucide-react";
import logoUrl from "@assets/logo_lenog_1783142058982.jpeg";

export default function LoginChooser() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-muted/30 p-4">
      <Card className="w-full max-w-sm">
        <CardHeader className="items-center text-center">
          <img src={logoUrl} alt="Lenog" className="h-10 mb-2 object-contain" />
          <CardTitle>Sign in</CardTitle>
          <CardDescription>Lenog Operation Department System</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Link
            href="/login/staff"
            className="flex items-center gap-3 rounded-lg border border-border px-4 py-3.5 hover:bg-muted/60 transition-colors"
          >
            <Users2 className="w-5 h-5 text-primary shrink-0" />
            <div>
              <p className="text-sm font-medium">Staff</p>
              <p className="text-xs text-muted-foreground">
                Contract management, HSE, and admin
              </p>
            </div>
          </Link>
          <Link
            href="/manpower/login"
            className="flex items-center gap-3 rounded-lg border border-border px-4 py-3.5 hover:bg-muted/60 transition-colors"
          >
            <HardHat className="w-5 h-5 text-primary shrink-0" />
            <div>
              <p className="text-sm font-medium">Manpower Supply</p>
              <p className="text-xs text-muted-foreground">Timesheet access</p>
            </div>
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
