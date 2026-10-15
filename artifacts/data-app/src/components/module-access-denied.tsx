import { Link } from "wouter";

export function ModuleAccessDenied() {
  return (
    <div role="alert" className="p-6 space-y-3">
      <h1 className="text-lg font-semibold">Module access required</h1>
      <p>Your OPS account does not have access to this module. Ask an OPS administrator to review your module permissions.</p>
      <Link href="/account/profile" className="underline">View your account and permissions</Link>
    </div>
  );
}
