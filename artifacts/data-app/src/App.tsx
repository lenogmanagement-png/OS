import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";
import { AppLayout } from "@/components/layout";
import Dashboard from "@/pages/dashboard";
import ContractsList from "@/pages/contracts-list";
import ContractForm from "@/pages/contract-form";
import ContractWorkspace from "@/pages/contract-workspace";
import TimesheetMCS from "@/pages/timesheet-mcs";
import Board from "@/pages/board";
import DigitalWorkflow from "@/pages/digital-workflow";
import ActivityPage from "@/pages/activity";
import Performance from "@/pages/performance";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
    },
  },
});

function Router() {
  return (
    <AppLayout>
      <Switch>
        <Route path="/" component={Dashboard} />
        <Route path="/contracts" component={ContractsList} />
        <Route path="/contracts/new" component={ContractForm} />
        <Route path="/contracts/:id/edit" component={ContractForm} />
        <Route path="/contracts/:id" component={ContractWorkspace} />
        <Route path="/board" component={Board} />
        <Route path="/workflow" component={DigitalWorkflow} />
        <Route path="/activity" component={ActivityPage} />
        <Route path="/timesheet-mcs" component={TimesheetMCS} />
        <Route path="/performance" component={Performance} />
        <Route component={NotFound} />
      </Switch>
    </AppLayout>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <Router />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
