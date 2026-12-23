import { BrandMark, Icon, type IconName } from "./Icons";
import { useSession, type PageId } from "../session/SessionContext";

interface NavItem {
  id: PageId;
  label: string;
  icon: IconName;
  hint: string;
}

const NAV_ITEMS: NavItem[] = [
  { id: "mission", label: "Mission Control", icon: "mission", hint: "Launch scans and Omega missions" },
  { id: "intelligence", label: "Accessibility Intelligence", icon: "intelligence", hint: "Axe-core findings and severity" },
  { id: "agents", label: "Agent Operations", icon: "agents", hint: "Detective and Engineer results" },
  { id: "repair", label: "Repair Engineering", icon: "repair", hint: "Human-approved repairs" },
  { id: "recovery", label: "Recovery Center", icon: "recovery", hint: "Checkpoints and resume" },
  { id: "verification", label: "Verification Lab", icon: "verification", hint: "Baseline comparison" },
  { id: "activity", label: "Mission Activity", icon: "activity", hint: "This session's responses" },
  { id: "settings", label: "System Settings", icon: "settings", hint: "Operator and connection" }
];

export function Sidebar() {
  const { page, navigate, missionPhase } = useSession();
  const missionActive = missionPhase === "submitting" || missionPhase === "running";

  return (
    <aside className="sidebar" aria-label="Primary">
      <div className="brand">
        <BrandMark />
        <span className="brand-text">
          <strong>Accessibility</strong>
          <small>Guardian AI</small>
        </span>
      </div>

      <nav className="side-nav" aria-label="Dashboard sections">
        <p className="nav-label">Operations</p>
        <ul>
          {NAV_ITEMS.map(item => {
            const active = page === item.id;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  className={`nav-link${active ? " is-active" : ""}`}
                  aria-current={active ? "page" : undefined}
                  onClick={() => navigate(item.id)}
                  title={item.hint}
                >
                  <Icon name={item.icon} size={17} />
                  <span>{item.label}</span>
                  {item.id === "mission" && missionActive && <span className="nav-pip" aria-label="Mission running" />}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="sidebar-foot">
        <div className="foot-row">
          <span className="foot-glyph" aria-hidden="true"><Icon name="pulse" size={15} /></span>
          <span>
            <strong>Omega runtime</strong>
            <small>Durable workflow + checkpoints</small>
          </span>
        </div>
        <p className="foot-tagline">Making the digital world accessible, one night at a time.</p>
      </div>
    </aside>
  );
}
