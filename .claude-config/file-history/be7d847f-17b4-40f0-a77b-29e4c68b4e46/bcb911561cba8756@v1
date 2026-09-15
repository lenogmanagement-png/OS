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
import { ModuleScope } from "@/components/module-scope";
import { isContractSuperAdmin, type ModuleKey } from "@/lib/auth-api";
import HseToolbox from "@/pages/hse-toolbox";
import HseScheduledWaste from "@/pages/hse-scheduled-waste";
import ToolboxAttendancePage from "@/pages/toolbox-attendance";
import Login from "@/pages/login";
import Register from "@/pages/register";
import AccountStatus from "@/pages/account-status";
import ResetPassword from "@/pages/reset-password";
import AdminUsers from "@/pages/admin-users";
import AdminAccountProfiles from "@/pages/admin-account-profiles";
import AdminProcessOwnership from "@/pages/admin-process-ownership";
import AccountProfilePage from "@/pages/account-profile";
import OfferLetters from "@/pages/offer-letters";
import HrPayrollSummary from "@/pages/hr-payroll-summary";
import OebtImprovement from "@/pages/oebt-improvement";
import OebtCapa from "@/pages/oebt-capa";
import OebtClientFeedback from "@/pages/oebt-client-feedback";
import FacilityEforms from "@/pages/facility-eforms";
import FacilityBookings from "@/pages/facility-bookings";
import LoginMonitoring from "@/pages/login-monitoring";
import Dashboard from "@/pages/dashboard";
import DashboardSrfDrilldown from "@/pages/dashboard-srf-drilldown";
import PersonalWorkspace from "@/pages/personal-workspace";
import ContractsList from "@/pages/contracts-list";
import ContractDataViewer from "@/pages/contract-data-viewer";
import ContractForm from "@/pages/contract-form";
import ContractWorkspace from "@/pages/contract-workspace";
import ContractWeeklyProgress from "@/pages/contract-weekly-progress";
import TimesheetMCS from "@/pages/timesheet-mcs";
import Board from "@/pages/board";
import ActivityPage from "@/pages/activity";
import SystemCompanies from "@/pages/system-companies";
import Performance from "@/pages/performance";
import ContactDepository from "@/pages/contact-depository";
import HseManpowerPage from "@/pages/hse-manpower";
import HseManpowerDatabasePage from "@/pages/hse-manpower-database";
import UaucPage from "@/pages/uauc";
import IncidentRegisterPage from "@/pages/incident-register";
import SafeManhoursPage from "@/pages/hse-safe-manhours";
import HseExternalProjectsPage from "@/pages/hse-external-projects";
import HseLocationsPage from "@/pages/hse-locations";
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
import HrmsReference from "@/pages/hrms-reference";
import HrmsAttrition from "@/pages/hrms-attrition";
import HrmsEndOfContract from "@/pages/hrms-end-of-contract";
import HrmsTraining from "@/pages/hrms-training";
import HrmsRecruitment from "@/pages/hrms-recruitment";
import HrmsSatisfaction from "@/pages/hrms-satisfaction";
import HrmsDashboard from "@/pages/hrms-dashboard";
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
      {/* There is only one kind of account now, so /login is the staff sign
          in itself. /login/staff stays as an alias — it is what the old
          chooser linked to and what people have bookmarked. */}
      <Route path="/login" component={Login} />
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

// The Contract Management equivalent — a DC super admin is a super admin
// inside this module, so the contract-side super-admin screens open for them
// too. Mirrors `requireContractSuperAdmin` on the server.
function ContractSuperAdminRoute({
  component: Component,
}: {
  component: () => React.JSX.Element;
}) {
  const { user } = useAuth();
  if (!isContractSuperAdmin(user)) return <NotFound />;
  return (
    <ModuleScope moduleKey="contract_management">
      <Component />
    </ModuleScope>
  );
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
    (user.role === "dc_super_admin" && moduleKey === "contract_management") ||
    user.moduleAccess == null ||
    user.moduleAccess.includes(moduleKey);
  if (!allowed) return <NotFound />;
  // Wrapped rather than passed as a prop: the pages under here are deep, and
  // threading a `canWrite` flag down through each one is exactly the kind of
  // change that gets applied to four of five screens.
  return (
    <ModuleScope moduleKey={moduleKey}>
      <Component />
    </ModuleScope>
  );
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
  // Scoped to "hse" for the same reason the server checks view-only inside
  // `requireOperationOrSuperAdmin`: HSE is reached through the department
  // rather than through a module grant, so without this the one module most
  // likely to be handed out read-only would never know it.
  return (
    <ModuleScope moduleKey="hse">
      <Component />
    </ModuleScope>
  );
}

function AuthenticatedRouter() {
  return (
    <AppLayout>
      <Switch>
        <Route path="/" component={PersonalWorkspace} />
        <Route path="/dashboard" component={Dashboard} />
        {/* The table behind a dashboard KPI card. The bucket is in the path
            and the dashboard's filters ride in the query string, so the rows
            match what the card counted. */}
        <Route path="/dashboard/srfs/:bucket" component={DashboardSrfDrilldown} />
        <Route path="/contracts" component={ContractsList} />
        <Route path="/weekly-progress" component={ContractWeeklyProgress} />
        {/* Rendered as children rather than `component`, since ContractForm
            also takes an optional `embed` prop for ContractWorkspace's
            overlay and so no longer matches wouter's RouteComponentProps. */}
        <Route path="/contracts/new">
          <ContractForm />
        </Route>
        <Route path="/contracts/:id/edit">
          <ContractForm />
        </Route>
        {/* Above /contracts/:id, or wouter reads "audit" as a contract id. */}
        <Route path="/contracts/audit">
          <ContractSuperAdminRoute component={ContractDataViewer} />
        </Route>
        <Route path="/contracts/:id" component={ContractWorkspace} />
        <Route path="/board" component={Board} />
        <Route path="/activity" component={ActivityPage} />
        {/* The group's legal entities. Under System because it is not an HRMS
            list — recruitment is only the first module to point at it. */}
        <Route path="/system/companies">
          <ModuleRoute moduleKey="system" component={SystemCompanies} />
        </Route>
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
        {/* OEBT — a module of its own, gated on requireModule("oebt") the
            same way the server gates both routers. */}
        <Route path="/oebt/improvement-plans">
          <ModuleRoute moduleKey="oebt" component={OebtImprovement} />
        </Route>
        <Route path="/oebt/capa">
          <ModuleRoute moduleKey="oebt" component={OebtCapa} />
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
        {/* Facility Management — a module of its own, gated on
            requireModule("facility_management") the same way the server gates
            both of its routers. */}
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
        <Route path="/hrms/employees">
          <ModuleRoute moduleKey="hrms" component={HrmsEmployees} />
        </Route>
        <Route path="/hrms/attrition">
          <ModuleRoute moduleKey="hrms" component={HrmsAttrition} />
        </Route>
        {/* The other half of the exit register — contracts that ran their
            course, which leave headcount but are not attrition. */}
        <Route path="/hrms/end-of-contract">
          <ModuleRoute moduleKey="hrms" component={HrmsEndOfContract} />
        </Route>
        <Route path="/hrms/reference">
          <ModuleRoute moduleKey="hrms" component={HrmsReference} />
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
        <Route path="/hse/manpower">
          <OperationRoute component={HseManpowerPage} />
        </Route>
        <Route path="/hse/manpower-database">
          <OperationRoute component={HseManpowerDatabasePage} />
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
        {/* Reading the register is open to the module; only an HSE super admin
            can register or edit, gated on the page and on the server. */}
        <Route path="/hse/external-projects">
          <OperationRoute component={HseExternalProjectsPage} />
        </Route>
        <Route path="/hse/locations">
          <OperationRoute component={HseLocationsPage} />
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

        <Route path="/hse/scheduled-waste">
          <OperationRoute component={HseScheduledWaste} />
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
  return (
    <AuthProvider>
      {/* Above the router: client presentation mode is a display setting for
          the whole app, and must survive moving between pages. */}
      <PresentationModeProvider>
        <RootRouter />
      </PresentationModeProvider>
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
