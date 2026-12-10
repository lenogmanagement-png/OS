import { hasModuleAccess, hasAdminAccess, defaultOpsPath } from "@workspace/db/permissions";
import { ModuleAccessDenied } from "@/components/module-access-denied";
import {
  Switch,
  Route,
  Router as WouterRouter,
  Redirect,
  useLocation,
} from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";
import { AppLayout } from "@/components/layout";
import { AuthProvider, useAuth } from "@/components/auth-provider";
import { PresentationModeProvider } from "@/components/presentation-mode";
import { TutorialProvider } from "@/tutorial/tutorial-provider";
import { ModuleScope } from "@/components/module-scope";
import { isContractSuperAdmin, type ModuleKey } from "@/lib/auth-api";
import Login from "@/pages/login";
import AccountStatus from "@/pages/account-status";
import AdminUsers from "@/pages/admin-users";
import AdminAccountProfiles from "@/pages/admin-account-profiles";
import AdminProcessOwnership from "@/pages/admin-process-ownership";
import AccountProfilePage from "@/pages/account-profile";
import OfferLetters from "@/pages/offer-letters";
import HrPayrollSummary from "@/pages/hr-payroll-summary";
import HrManpowerDatabase from "@/pages/hr-manpower-database";
import HrPotentialManpower from "@/pages/hr-potential-manpower";
import OebtImprovement from "@/pages/oebt-improvement";
import OebtCapa from "@/pages/oebt-capa";
import OebtClientFeedback from "@/pages/oebt-client-feedback";
import OebtWorkloadCalendar from "@/pages/oebt-workload-calendar";
import OebtWorkloadDashboard, { OebtWorkloadUpdate } from "@/pages/oebt-workload";
import FacilityRequestManagement from "@/pages/facility-request-management";
import FacilityMyRequests from "@/pages/facility-my-requests";
import FacilityEforms from "@/pages/facility-eforms";
import FacilityBookings from "@/pages/facility-bookings";
import OperationReport from "@/pages/operation-report";
import LoginMonitoring from "@/pages/login-monitoring";
import Dashboard from "@/pages/dashboard";
import DashboardSrfDrilldown from "@/pages/dashboard-srf-drilldown";
import PersonalWorkspace from "@/pages/personal-workspace";
import ContractsList from "@/pages/contracts-list";
import ContractDataViewer from "@/pages/contract-data-viewer";
import ContractForm from "@/pages/contract-form";
import ContractWorkspace from "@/pages/contract-workspace";
import ContractWeeklyProgress from "@/pages/contract-weekly-progress";
import ContractAlignmentMeeting from "@/pages/contract-alignment-meeting";
import TimesheetMCS from "@/pages/timesheet-mcs";
import Board from "@/pages/board";
import ActivityPage from "@/pages/activity";
import SystemCompanies from "@/pages/system-companies";
import Performance from "@/pages/performance";
import ContactDepository from "@/pages/contact-depository";
import QuotationRunningNumbers from "@/pages/quotation-running-numbers";
import InitialQuotation from "@/pages/initial-quotation";
import InitialQuotationEditor from "@/pages/initial-quotation-editor";
import AiAssistant from "@/pages/ai-assistant";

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
      {/* /login is only a "Sign in with Lenog" button — there is no password
          login, registration or reset. /login/staff stays as an alias for old
          bookmarks. */}
      <Route path="/login" component={Login} />
      <Route path="/login/staff" component={Login} />
      <Route path="/account-status" component={AccountStatus} />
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
  component: React.ComponentType;
}) {
  const { user } = useAuth();
  if (!hasAdminAccess(user)) return <ModuleAccessDenied />;
  return <Component />;
}

// The Contract Management equivalent — a DC super admin is a super admin
// inside this module, so the contract-side super-admin screens open for them
// too. Mirrors `requireContractSuperAdmin` on the server.
function ContractSuperAdminRoute({
  component: Component,
}: {
  component: React.ComponentType;
}) {
  const { user } = useAuth();
  if (!isContractSuperAdmin(user)) return <NotFound />;
  return (
    <ModuleScope moduleKey="contract_management">
      <Component />
    </ModuleScope>
  );
}

// Sidebar, route guards and API all import the same browser-safe policy.
function ModuleRoute({
  moduleKey,
  component: Component,
}: {
  moduleKey: ModuleKey;
  component: React.ComponentType;
}) {
  const { user } = useAuth();
  if (!hasModuleAccess(user, moduleKey)) return <ModuleAccessDenied />;
  // Wrapped rather than passed as a prop: the pages under here are deep, and
  // threading a `canWrite` flag down through each one is exactly the kind of
  // change that gets applied to four of five screens.
  return (
    <ModuleScope moduleKey={moduleKey}>
      <Component />
    </ModuleScope>
  );
}

function HomeRoute() {
  const { user } = useAuth();
  if (!user) return <ModuleAccessDenied />;
  const path = defaultOpsPath(user);
  return path === "/" ? (
    <ModuleRoute moduleKey="contract_management" component={PersonalWorkspace} />
  ) : <Redirect to={path} />;
}

function AuthenticatedRouter() {
  return (
    <AppLayout>
      <Switch>
        <Route path="/" component={HomeRoute} />
        <Route path="/dashboard">
          <ModuleRoute moduleKey="contract_management" component={Dashboard} />
        </Route>
        {/* The table behind a dashboard KPI card. The bucket is in the path
            and the dashboard's filters ride in the query string, so the rows
            match what the card counted. */}
        <Route path="/dashboard/srfs/:bucket">
          <ModuleRoute moduleKey="contract_management" component={DashboardSrfDrilldown} />
        </Route>
        <Route path="/contracts">
          <ModuleRoute moduleKey="contract_management" component={ContractsList} />
        </Route>
        <Route path="/weekly-progress">
          <ModuleRoute moduleKey="contract_management" component={ContractWeeklyProgress} />
        </Route>
        <Route path="/alignment-meeting-minute">
          <ModuleRoute
            moduleKey="contract_management"
            component={ContractAlignmentMeeting}
          />
        </Route>
        {/* Rendered as children rather than `component`, since ContractForm
            also takes an optional `embed` prop for ContractWorkspace's
            overlay and so no longer matches wouter's RouteComponentProps. */}
        <Route path="/contracts/new">
          <ModuleRoute moduleKey="contract_management" component={ContractForm} />
        </Route>
        <Route path="/contracts/:id/edit">
          <ModuleRoute moduleKey="contract_management" component={ContractForm} />
        </Route>
        {/* Above /contracts/:id, or wouter reads "audit" as a contract id. */}
        <Route path="/contracts/audit">
          <ContractSuperAdminRoute component={ContractDataViewer} />
        </Route>
        <Route path="/contracts/:id">
          <ModuleRoute moduleKey="contract_management" component={ContractWorkspace} />
        </Route>
        <Route path="/board">
          <ModuleRoute moduleKey="contract_management" component={Board} />
        </Route>
        <Route path="/activity">
          <ModuleRoute moduleKey="system" component={ActivityPage} />
        </Route>
        {/* The group's legal entities. Under System because it is not an HRMS
            list — recruitment is only the first module to point at it. */}
        <Route path="/system/companies">
          <ModuleRoute moduleKey="system" component={SystemCompanies} />
        </Route>
        <Route path="/timesheet-mcs">
          <ModuleRoute moduleKey="contract_management" component={TimesheetMCS} />
        </Route>
        <Route path="/performance">
          <ModuleRoute moduleKey="contract_management" component={Performance} />
        </Route>
        <Route path="/contact-depository">
          <ModuleRoute moduleKey="contract_management" component={ContactDepository} />
        </Route>
        <Route path="/quotation-running-numbers">
          <ModuleRoute moduleKey="contract_management" component={QuotationRunningNumbers} />
        </Route>
        <Route path="/initial-quotation">
          <ModuleRoute moduleKey="contract_management" component={InitialQuotation} />
        </Route>
        <Route path="/initial-quotation/:id">
          <ModuleRoute moduleKey="contract_management" component={InitialQuotationEditor} />
        </Route>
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
        {/* Offer Letter Register. Gated on the module rather than on
            super_admin, matching the sidebar entry and the server's
            requireModule("hr_administration") — the register front page and
            each letter type's list are the same component, told apart by the
            optional :type segment. */}
        <Route path="/admin/offer-letters">
          <ModuleRoute moduleKey="hr_administration" component={OfferLetters} />
        </Route>
        <Route path="/admin/offer-letters/:type">
          <ModuleRoute moduleKey="hr_administration" component={OfferLetters} />
        </Route>
        {/* Payroll Summary — the month cards, then that month's contracts,
            then one contract's worker list (`overall` for the whole roster).
            Same component throughout, told apart by how much the route
            carried, exactly as the offer-letter register is. */}
        <Route path="/admin/payroll-summary">
          <ModuleRoute moduleKey="hr_administration" component={HrPayrollSummary} />
        </Route>
        <Route path="/admin/payroll-summary/:year/:month">
          <ModuleRoute moduleKey="hr_administration" component={HrPayrollSummary} />
        </Route>
        <Route path="/admin/payroll-summary/:year/:month/:contract">
          <ModuleRoute moduleKey="hr_administration" component={HrPayrollSummary} />
        </Route>
        {/* Overall Manpower Database — every contract's Active Manpower in
            one read-only list, on the same module gate as its siblings. */}
        <Route path="/admin/manpower-database">
          <ModuleRoute moduleKey="hr_administration" component={HrManpowerDatabase} />
        </Route>
        {/* Potential Manpower — candidates not yet onboarded; confirming one
            adds them to their contract. Same module gate. */}
        <Route path="/admin/potential-manpower">
          <ModuleRoute moduleKey="hr_administration" component={HrPotentialManpower} />
        </Route>
        {/* OEBT — a module of its own, gated on requireModule("oebt") the
            same way the server gates both routers. */}
        <Route path="/oebt/improvement-plans">
          <ModuleRoute moduleKey="oebt" component={OebtImprovement} />
        </Route>
        <Route path="/oebt/capa">
          <ModuleRoute moduleKey="oebt" component={OebtCapa} />
        </Route>
        <Route path="/oebt/workload/dashboard">
          <ModuleRoute moduleKey="oebt" component={OebtWorkloadDashboard} />
        </Route>
        <Route path="/oebt/workload/update">
          <ModuleRoute moduleKey="oebt" component={OebtWorkloadUpdate} />
        </Route>
        <Route path="/oebt/workload/calendar">
          <ModuleRoute moduleKey="oebt" component={OebtWorkloadCalendar} />
        </Route>
        <Route path="/oebt/workload">
          <Redirect to="/oebt/workload/dashboard" />
        </Route>
        {/* Client Feedback Action Tracker — both service lines are the same
            component, told apart by the :service segment, the same way the
            offer-letter register serves each letter type. */}
        <Route path="/oebt/client-feedback/:service">
          <ModuleRoute moduleKey="oebt" component={OebtClientFeedback} />
        </Route>
        <Route path="/oebt/client-feedback">
          <Redirect to="/oebt/client-feedback/manpower-supply" />
        </Route>
        <Route path="/operation-report">
          <div className="flex h-full min-h-0 flex-col">
            <ModuleRoute moduleKey="operation_report" component={OperationReport} />
          </div>
        </Route>
        {/* Facility Management — a module of its own, gated on
            requireModule("facility_management") the same way the server gates
            both of its routers. */}
        <Route path="/facility/request-management">
          <ModuleRoute moduleKey="facility_management" component={FacilityRequestManagement} />
        </Route>
        <Route path="/facility/my-requests">
          <ModuleRoute moduleKey="facility_management" component={FacilityMyRequests} />
        </Route>
        <Route path="/facility/e-forms">
          <ModuleRoute moduleKey="facility_management" component={FacilityEforms} />
        </Route>
        <Route path="/facility/bookings">
          <ModuleRoute
            moduleKey="facility_management"
            component={FacilityBookings}
          />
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
        {/* Signed-in users hitting /login etc. just land on the dashboard. */}
        <Route path="/login">
          <Redirect to="/" />
        </Route>
        <Route path="/account-status">
          <Redirect to="/" />
        </Route>
        <Route component={NotFound} />
      </Switch>
    </AppLayout>
  );
}

function RootRouter() {
  const { status, refresh } = useAuth();

  if (status === "checking") {
    return (
      <div className="min-h-screen flex items-center justify-center text-muted-foreground">
        Loading…
      </div>
    );
  }

  if (status === "unavailable") {
    return <div className="min-h-screen flex flex-col gap-3 items-center justify-center">
      <p>Unable to check your OPS access. Please try again.</p>
      <button onClick={() => void refresh().catch(() => {})}>Retry</button>
    </div>;
  }

  return status === "signed-in" ? <AuthenticatedRouter /> : <PublicRouter />;
}

// Plain string check, deliberately not relying on any router library's
// wildcard/nest path-matching semantics for this top-level split — those
// have subtle edge cases (e.g. whether a bare prefix with nothing after
// it counts as a match) that are easy to get wrong and hard to verify
// without running the app live. This is unambiguous either way.
function AppRouterSplit() {
  return (
    <AuthProvider>
      {/* The tutorial sits inside auth (it needs the signed-in person) and
          around everything else: during a lesson it swaps in the tutorial
          account and remounts the app on dummy data. */}
      <TutorialProvider>
        {/* Above the router: client presentation mode is a display setting for
            the whole app, and must survive moving between pages. */}
        <PresentationModeProvider>
          <RootRouter />
        </PresentationModeProvider>
      </TutorialProvider>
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
