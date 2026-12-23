import { ErrorBoundary } from "./components/ErrorBoundary";
import { Sidebar } from "./components/Sidebar";
import { Topbar } from "./components/Topbar";
import { SessionProvider, useSession } from "./session/SessionContext";
import { MissionControlPage } from "./pages/MissionControlPage";
import { IntelligencePage } from "./pages/IntelligencePage";
import { AgentOperationsPage } from "./pages/AgentOperationsPage";
import { RepairEngineeringPage } from "./pages/RepairEngineeringPage";
import { RecoveryCenterPage } from "./pages/RecoveryCenterPage";
import { VerificationLabPage } from "./pages/VerificationLabPage";
import { ActivityPage } from "./pages/ActivityPage";
import { SettingsPage } from "./pages/SettingsPage";
import "./styles/dashboard.css";

function CurrentPage() {
  const { page } = useSession();
  switch (page) {
    case "mission":
      return <MissionControlPage />;
    case "intelligence":
      return <IntelligencePage />;
    case "agents":
      return <AgentOperationsPage />;
    case "repair":
      return <RepairEngineeringPage />;
    case "recovery":
      return <RecoveryCenterPage />;
    case "verification":
      return <VerificationLabPage />;
    case "activity":
      return <ActivityPage />;
    case "settings":
      return <SettingsPage />;
    default:
      return <MissionControlPage />;
  }
}

function Dashboard() {
  const { health } = useSession();
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <Sidebar />
      <div className="app-frame">
        <Topbar />
        <main className="main-content" id="main-content" tabIndex={-1}>
          <div className="content-column">
            <ErrorBoundary>
              <CurrentPage />
            </ErrorBoundary>
            <footer className="page-footer">
              <span>Accessibility Guardian AI · Mission Control</span>
              <span>
                Automated evidence supports — never replaces — human accessibility review.
                {health.checkedAt ? ` Health checked ${new Date(health.checkedAt).toLocaleTimeString()}.` : ""}
              </span>
            </footer>
          </div>
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <SessionProvider>
        <Dashboard />
      </SessionProvider>
    </ErrorBoundary>
  );
}
