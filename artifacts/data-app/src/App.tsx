import {
  Switch,
  Route,
  Router as WouterRouter,
  Redirect,
} from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";
import { AppLayout } from "@/components/layout";
import { AuthProvider, useAuth } from "@/components/auth-provider";
import Login from "@/pages/login";
import Register from "@/pages/register";
import AccountStatus from "@/pages/account-status";
import AdminUsers from "@/pages/admin-users";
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
import InspectionSchedulePage from "@/pages/inspection-schedule";
import BocPage from "@/pages/boc";
import OpenActionItemsPage from "@/pages/open-action-items";
import QuotationRunningNumbers from "@/pages/quotation-running-numbers";
import InitialQuotation from "@/pages/initial-quotation";
import InitialQuotationEditor from "@/pages/initial-quotation-editor";
import SignatureDepository from "@/pages/signature-depository";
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
      <Route path="/login" component={Login} />
      {/* Old bookmarks from when /login was a staff/Manpower chooser. */}
      <Route path="/login/staff">
        <Redirect to="/login" />
      </Route>
      <Route path="/register" component={Register} />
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
  component: () => React.JSX.Element;
}) {
  const { user } = useAuth();
  if (user?.role !== "super_admin") return <NotFound />;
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

function AuthenticatedRouter() {
  return (
    <AppLayout>
      <Switch>
        <Route path="/" component={PersonalWorkspace} />
        <Route path="/dashboard" component={Dashboard} />
        <Route path="/contracts" component={ContractsList} />
        <Route path="/contracts/new" component={ContractForm} />
        <Route path="/contracts/:id/edit" component={ContractForm} />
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
        <Route path="/admin/users">
          <SuperAdminRoute component={AdminUsers} />
        </Route>
        <Route path="/admin/ai-assistant">
          <SuperAdminRoute component={AiAssistant} />
        </Route>
        <Route path="/admin/login-monitoring">
          <SuperAdminRoute component={LoginMonitoring} />
        </Route>
        <Route path="/admin/signatures">
          <SuperAdminRoute component={SignatureDepository} />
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
        <Route path="/hse/inspections">
          <OperationRoute component={InspectionSchedulePage} />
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

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <AuthProvider>
            <RootRouter />
          </AuthProvider>
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
