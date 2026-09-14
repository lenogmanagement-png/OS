import { useSearch, Link } from "wouter";
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Clock, XCircle } from "lucide-react";

export default function AccountStatus() {
  const search = useSearch();
  const status = new URLSearchParams(search).get("status") === "rejected" ? "rejected" : "pending";

  const isPending = status === "pending";

  return (
    <div className="min-h-screen flex items-center justify-center bg-muted/30 p-4">
      <Card className="w-full max-w-sm text-center">
        <CardHeader className="items-center">
          {isPending ? (
            <Clock className="h-10 w-10 text-amber-500 mb-2" />
          ) : (
            <XCircle className="h-10 w-10 text-destructive mb-2" />
          )}
          <CardTitle>{isPending ? "Awaiting approval" : "Request rejected"}</CardTitle>
          <CardDescription>
            {isPending
              ? "Your registration has been submitted and is waiting for a super admin to review it. You'll be able to sign in once approved."
              : "Your registration request was not approved. If you believe this is a mistake, contact your super admin directly."}
          </CardDescription>
        </CardHeader>
        <CardContent />
        <CardFooter className="justify-center">
          <Button variant="outline" asChild>
            <Link href="/login">Back to sign in</Link>
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
