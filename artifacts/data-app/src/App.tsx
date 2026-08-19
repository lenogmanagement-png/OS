import {
  Switch,
  Route,
  Router as WouterRouter,
  Redirect,
  useLocation,
  Link,
} from "wouter";
import { FileText, CalendarDays, Clock, Receipt } from "lucide-react";
import { Button } from "@/components/ui/button";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";
import { AppLayout } from "@/components/layout";
import { AuthProvider, useAuth } from "@/components/auth-provider";
import type { ModuleKey } from "@/lib/auth-api";
import {
  ManpowerAuthProvider,
  useManpowerAuth,
} from "@/components/manpower-auth-provider";
import ManpowerLogin from "@/pages/manpower-login";
import LoginChooser from "@/pages/login-chooser";
import HseToolbox from "@/pages/hse-toolbox";
import ToolboxAttendancePage from "@/pages/toolbox-attendance";
import ManpowerTimesheetPage from "@/pages/manpower-timesheet";
import ManpowerLeavePage from "@/pages/manpower-leave";
import ManpowerOvertimePage from "@/pages/manpower-overtime";
import ManpowerClaimsPage from "@/pages/manpower-claims";
import Login from "@/pages/login";
import Register from "@/pages/register";
import AccountStatus from "@/pages/account-status";
import ResetPassword from "@/pages/reset-password";
import AdminUsers from "@/pages/admin-users";
import AdminAccountProfiles from "@/pages/admin-account-profiles";
import AdminProcessOwnership from "@/pages/admin-process-ownership";
import AccountProfilePage from "@/pages/account-profile";
import AdminManpowerUsers from "@/pages/admin-manpower-users";
import AdminLeaveCancellations from "@/pages/admin-leave-cancellations";
import AdminOvertimeCancellations from "@/pages/admin-overtime-cancellations";
import LoginMonitoring from "@/pages/login-monitoring";
import Dashboard from "@/pages/dashboard";
import PersonalWorkspace from "@/pages/personal-workspace";
import ContractsList from "@/pages/contracts-list";
import ContractForm from "@/pages/contract-form";
import ContractWorkspace from "@/pages/contract-workspace";
import TimesheetMCS from "@/pages/timesheet-mcs";
import Board from "@/pages/board";
import DigitalWorkflow from "@/pages/digital-workflow";
import ActivityPage from "@/pages/activity";
import Performance from "@/pages/performance";
import ContactDepository from "@/pages/contact-depository";
import HseManpowerPage from "@/pages/hse-manpower";
import UaucPage from "@/pages/uauc";
import IncidentRegisterPage from "@/pages/incident-register";
import SafeManhoursPage from "@/pages/hse-safe-manhours";
import HseWeeklyActivityPage from "@/pages/hse-weekly-activity";
import HseAwarenessPage from "@/pages/hse-awareness";
import InspectionSchedulePage from "@/pages/inspection-schedule";
import BocPage from "@/pages/boc";
import OpenActionItemsPage from "@/pages/open-action-items";
import QuotationRunningNumbers from "@/pages/quotation-running-numbers";
import InitialQuotation from "@/pages/initial-quotation";
import InitialQuotationEditor from "@/pages/initial-quotation-editor";
import AiAssistant from "@/pages/ai-assistant";
import HrmsEmployees from "@/pages/hrms-employees";
import HrmsTraining from "@/pages/hrms-training";
import HrmsRecruitment from "@/pages/hrms-recruitment";
import HrmsSatisfaction from "@/pages/hrms-satisfaction";
import HrmsDashboard from "@/pages/hrms-dashboard";
import HrmsLinking from "@/pages/hrms-linking";
import HseDashboard from "@/pages/hse-dashboard";
import HseRiskRegister from "@/pages/hse-risk-register";
import HsePpe from "@/pages/hse-ppe";
import HseCompetency from "@/pages/hse-competency";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
    },
  },
});

// Routes reachable without a signed-in session.
function PublicRouter() {
  return (
    <Switch>
      <Route path="/login" component={LoginChooser} />
      <Route path="/login/staff" component={Login} />
      <Route path="/register" component={Register} />
      <Route path="/account-status" component={AccountStatus} />
      <Route path="/reset-password" component={ResetPassword} />
      <Route>
        <Redirect to="/login" />
      </Route>
    </Switch>
  );
}

// Routes that require role = super_admin on top of being signed in.
function SuperAdminRoute({
  component: Component,
}: {
  component: () => React.JSX.Element;
}) {
  const { user } = useAuth();
  if (user?.role !== "super_admin") return <NotFound />;
  return <Component />;
}

// Frontend mirror of `hasModuleAccess` on the server. The null case is
// deliberate and must match: a user whose moduleAccess has never been set by
// a super admin keeps access to everything, so shipping a new module doesn't
// lock out anyone who could already use the app.
function ModuleRoute({
  moduleKey,
  component: Component,
}: {
  moduleKey: ModuleKey;
  component: () => React.JSX.Element;
}) {
  const { user } = useAuth();
  if (!user) return <NotFound />;
  const allowed =
    user.role === "super_admin" ||
    (user.role === "hr_super_admin" && moduleKey === "hrms") ||
    (user.role === "hse_super_admin" && moduleKey === "hse") ||
    user.moduleAccess == null ||
    user.moduleAccess.includes(moduleKey);
  if (!allowed) return <NotFound />;
  return <Component />;
}

// HSE is a sub-department of Operation — restricted to that department, super admin always allowed.
function OperationRoute({
  component: Component,
}: {
  component: () => React.JSX.Element;
}) {
  const { user } = useAuth();
  const allowed =
    user?.role === "super_admin" ||
    (user?.companyType === "lenog" && user?.department === "Operation");
  if (!allowed) return <NotFound />;
  return <Component />;
}

// Shell — keeps a small header with the signed-in name and a logout
// button, wraps whichever section (chooser, timesheet, leave) is
// actually being shown.
function ManpowerShell({ children }: { children: React.ReactNode }) {
  const { user, logout } = useManpowerAuth();
  const [, setLocation] = useLocation();
  return (
    <div className="min-h-screen">
      <div className="flex items-center justify-between px-4 py-2 border-b bg-card">
        <span className="text-sm font-medium">{user?.name}</span>
        <Button
          variant="outline"
          size="sm"
          onClick={async () => {
            await logout();
            setLocation("/login");
          }}
        >
          Log out
        </Button>
      </div>
      {children}
    </div>
  );
}

// The first thing a Manpower user sees after logging in — the self-service
// functions available to this account type, and nothing else.
function ManpowerChooser() {
  return (
    <div className="min-h-[calc(100vh-49px)] flex items-center justify-center p-4">
      <div className="w-full max-w-sm space-y-3">
        <Link
          href="/manpower/timesheet"
          className="flex items-center gap-3 rounded-lg border border-border px-4 py-4 hover:bg-muted/60 transition-colors bg-card"
        >
          <FileText className="w-5 h-5 text-primary shrink-0" />
          <div>
            <p className="text-sm font-medium">Timesheet</p>
            <p className="text-xs text-muted-foreground">
              Fill in and print your timesheet
            </p>
          </div>
        </Link>
        <Link
          href="/manpower/leave"
          className="flex items-center gap-3 rounded-lg border border-border px-4 py-4 hover:bg-muted/60 transition-colors bg-card"
        >
          <CalendarDays className="w-5 h-5 text-primary shrink-0" />
          <div>
            <p className="text-sm font-medium">Leave Application</p>
            <p className="text-xs text-muted-foreground">
              Apply for leave and check your balance
            </p>
          </div>
        </Link>
        <Link
          href="/manpower/overtime"
          className="flex items-center gap-3 rounded-lg border border-border px-4 py-4 hover:bg-muted/60 transition-colors bg-card"
        >
          <Clock className="w-5 h-5 text-primary shrink-0" />
          <div>
            <p className="text-sm font-medium">OT Requests</p>
            <p className="text-xs text-muted-foreground">
              Apply for overtime and track approval
            </p>
          </div>
        </Link>
        <Link
          href="/manpower/claims"
          className="flex items-center gap-3 rounded-lg border border-border px-4 py-4 hover:bg-muted/60 transition-colors bg-card"
        >
          <Receipt className="w-5 h-5 text-primary shrink-0" />
          <div>
            <p className="text-sm font-medium">Claims</p>
            <p className="text-xs text-muted-foreground">
              Submit expenses with receipts for HR to verify
            </p>
          </div>
        </Link>
      </div>
    </div>
  );
}

function ManpowerRouter() {
  const { status } = useManpowerAuth();
  const [location] = useLocation();

  if (status === "checking") {
    return (
      <div className="min-h-screen flex items-center justify-center text-muted-foreground">
        Loading…
      </div>
    );
  }
  if (status === "signed-out" && location !== "/manpower/login") {
    return <Redirect to="/manpower/login" />;
  }

  return (
    <Switch>
      <Route path="/manpower/login" component={ManpowerLogin} />
      <Route path="/manpower">
        <ManpowerShell>
          <ManpowerChooser />
        </ManpowerShell>
      </Route>
      <Route path="/manpower/timesheet">
        <ManpowerShell>
          <ManpowerTimesheetPage />
        </ManpowerShell>
      </Route>
      <Route path="/manpower/leave">
        <ManpowerShell>
          <ManpowerLeavePage />
        </ManpowerShell>
      </Route>
      <Route path="/manpower/overtime">
        <ManpowerShell>
          <ManpowerOvertimePage />
        </ManpowerShell>
      </Route>
      <Route path="/manpower/claims">
        <ManpowerShell>
          <ManpowerClaimsPage />
        </ManpowerShell>
      </Route>
      <Route>
        <Redirect
          to={status === "signed-in" ? "/manpower" : "/manpower/login"}
        />
      </Route>
    </Switch>
  );
}

function AuthenticatedRouter() {
  return (
    <AppLayout>
      <Switch>
        <Route path="/" component={PersonalWorkspace} />
        <Route path="/dashboard" component={Dashboard} />
        <Route path="/contracts" component={ContractsList} />
        {/* Rendered as children rather than `component`, since ContractForm
            also takes an optional `embed` prop for ContractWorkspace's
            overlay and so no longer matches wouter's RouteComponentProps. */}
        <Route path="/contracts/new">
          <ContractForm />
        </Route>
        <Route path="/contracts/:id/edit">
          <ContractForm />
        </Route>
        <Route path="/contracts/:id" component={ContractWorkspace} />
        <Route path="/board" component={Board} />
        <Route path="/workflow" component={DigitalWorkflow} />
        <Route path="/activity" component={ActivityPage} />
        <Route path="/timesheet-mcs" component={TimesheetMCS} />
        <Route path="/performance" component={Performance} />
        <Route path="/contact-depository" component={ContactDepository} />
        <Route
          path="/quotation-running-numbers"
          component={QuotationRunningNumbers}
        />
        <Route path="/initial-quotation" component={InitialQuotation} />
        <Route
          path="/initial-quotation/:id"
          component={InitialQuotationEditor}
        />
        {/* Your own profile — every signed-in user has one, no gate. */}
        <Route path="/account/profile" component={AccountProfilePage} />
        <Route path="/admin/users">
          <SuperAdminRoute component={AdminUsers} />
        </Route>
        <Route path="/admin/account-profiles">
          <SuperAdminRoute component={AdminAccountProfiles} />
        </Route>
        <Route path="/admin/process-ownership">
          <SuperAdminRoute component={AdminProcessOwnership} />
        </Route>
        <Route path="/admin/manpower-users">
          <SuperAdminRoute component={AdminManpowerUsers} />
        </Route>
        <Route path="/admin/leave-cancellations">
          <SuperAdminRoute component={AdminLeaveCancellations} />
        </Route>
        <Route path="/admin/overtime-cancellations">
          <SuperAdminRoute component={AdminOvertimeCancellations} />
        </Route>
        <Route path="/admin/ai-assistant">
          <SuperAdminRoute component={AiAssistant} />
        </Route>
        <Route path="/admin/login-monitoring">
          <SuperAdminRoute component={LoginMonitoring} />
        </Route>
        {/* Signature Depository folded into Account Profiles — the old
            path redirects so bookmarks and links don't 404. */}
        <Route path="/admin/signatures">
          <Redirect to="/admin/account-profiles" />
        </Route>
        <Route path="/hrms/employees">
          <ModuleRoute moduleKey="hrms" component={HrmsEmployees} />
        </Route>
        <Route path="/hrms/training">
          <ModuleRoute moduleKey="hrms" component={HrmsTraining} />
        </Route>
        <Route path="/hrms/recruitment">
          <ModuleRoute moduleKey="hrms" component={HrmsRecruitment} />
        </Route>
        <Route path="/hrms/satisfaction">
          <ModuleRoute moduleKey="hrms" component={HrmsSatisfaction} />
        </Route>
        <Route path="/hrms/dashboard">
          <ModuleRoute moduleKey="hrms" component={HrmsDashboard} />
        </Route>
        <Route path="/hse/dashboard">
          <OperationRoute component={HseDashboard} />
        </Route>
        <Route path="/hse/risks">
          <OperationRoute component={HseRiskRegister} />
        </Route>
        {/* Same page, filtered to one assessment method each. */}
        <Route path="/hse/hirarc">
          <OperationRoute component={() => <HseRiskRegister type="hirarc" />} />
        </Route>
        <Route path="/hse/jhsa">
          <OperationRoute component={() => <HseRiskRegister type="jhsa" />} />
        </Route>
        <Route path="/hse/ppe">
          <OperationRoute component={HsePpe} />
        </Route>
        <Route path="/hse/competency">
          <OperationRoute component={HseCompetency} />
        </Route>
        <Route path="/hrms/linking">
          <ModuleRoute moduleKey="hrms" component={HrmsLinking} />
        </Route>
        <Route path="/hse/manpower">
          <OperationRoute component={HseManpowerPage} />
        </Route>
        <Route path="/hse/uauc">
          <OperationRoute component={UaucPage} />
        </Route>
        <Route path="/hse/incidents">
          <OperationRoute component={IncidentRegisterPage} />
        </Route>
        <Route path="/hse/safe-manhours">
          <OperationRoute component={SafeManhoursPage} />
        </Route>
        <Route path="/hse/weekly-activity">
          <OperationRoute component={HseWeeklyActivityPage} />
        </Route>
        <Route path="/hse/awareness">
          <OperationRoute component={HseAwarenessPage} />
        </Route>
        <Route path="/hse/inspections">
          <OperationRoute component={InspectionSchedulePage} />
        </Route>
        <Route path="/hse/toolbox">
          <OperationRoute component={HseToolbox} />
        </Route>
        <Route path="/hse/boc">
          <OperationRoute component={BocPage} />
        </Route>
        <Route path="/hse/open-action-items">
          <OperationRoute component={OpenActionItemsPage} />
        </Route>
        {/* Signed-in users hitting /login, /register etc. just land on the dashboard. */}
        <Route path="/login">
          <Redirect to="/" />
        </Route>
        <Route path="/register">
          <Redirect to="/" />
        </Route>
        <Route path="/account-status">
          <Redirect to="/" />
        </Route>
        <Route path="/reset-password">
          <Redirect to="/" />
        </Route>
        <Route component={NotFound} />
      </Switch>
    </AppLayout>
  );
}

function RootRouter() {
  const { status } = useAuth();

  if (status === "checking") {
    return (
      <div className="min-h-screen flex items-center justify-center text-muted-foreground">
        Loading…
      </div>
    );
  }

  return status === "signed-in" ? <AuthenticatedRouter /> : <PublicRouter />;
}

// Plain string check, deliberately not relying on any router library's
// wildcard/nest path-matching semantics for this top-level split — those
// have subtle edge cases (e.g. whether a bare prefix with nothing after
// it counts as a match) that are easy to get wrong and hard to verify
// without running the app live. This is unambiguous either way.
function AppRouterSplit() {
  const [location] = useLocation();
  // Toolbox attendance is opened by scanning a QR at the muster point. The
  // people reaching it are site crew with no account of any kind, so it has
  // to resolve before either auth provider is mounted — otherwise they would
  // be bounced to a login they can never pass. Same plain string check as
  // below, for the same reason.
  if (location.startsWith("/toolbox-attendance/")) {
    return (
      <Switch>
        <Route
          path="/toolbox-attendance/:token"
          component={ToolboxAttendancePage}
        />
      </Switch>
    );
  }
  if (location === "/manpower" || location.startsWith("/manpower/")) {
    return (
      <ManpowerAuthProvider>
        <ManpowerRouter />
      </ManpowerAuthProvider>
    );
  }
  return (
    <AuthProvider>
      <RootRouter />
    </AuthProvider>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <AppRouterSplit />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
