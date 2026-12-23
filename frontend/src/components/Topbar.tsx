import { Icon } from "./Icons";
import { Button, Chip, cx } from "./ui";
import { useSession, type PageId } from "../session/SessionContext";

const PAGE_TITLES: Record<PageId, string> = {
  mission: "Mission Control",
  intelligence: "Accessibility Intelligence",
  agents: "Agent Operations",
  repair: "Repair Engineering",
  recovery: "Recovery Center",
  verification: "Verification Lab",
  activity: "Mission Activity",
  settings: "System Settings"
};

export function Topbar() {
  const { page, health, refreshHealth, authState, disconnect, navigate, activity } = useSession();

  const healthLabel = health.state === "online"
    ? "Backend online"
    : health.state === "offline"
      ? "Backend offline"
      : "Checking backend";

  return (
    <header className="topbar">
      <div className="topbar-left">
        <span className="topbar-product">Mission Control</span>
        <span className="topbar-sep" aria-hidden="true">/</span>
        <span className="topbar-page">{PAGE_TITLES[page]}</span>
      </div>

      <div className="topbar-right">
        <button
          type="button"
          className="status-pill"
          onClick={() => void refreshHealth()}
          title="Re-check backend health"
        >
          <span className={cx("status-dot", health.state)} aria-hidden="true" />
          <span>{healthLabel}</span>
          {health.checkedAt && (
            <time dateTime={health.checkedAt}>{new Date(health.checkedAt).toLocaleTimeString()}</time>
          )}
          <Icon name="refresh" size={13} className="status-refresh" />
        </button>

        <span className="topbar-divider" aria-hidden="true" />

        <span className="session-counter" title="Operations recorded in this tab">
          <Icon name="activity" size={13} />
          {activity.length}
        </span>

        {authState === "connected" ? (
          <Chip tone="cyan"><Icon name="lock" size={12} /> Operator linked</Chip>
        ) : (
          <Chip tone="neutral"><Icon name="lock" size={12} /> No operator</Chip>
        )}

        {authState === "connected" ? (
          <Button variant="quiet" onClick={disconnect}>Disconnect</Button>
        ) : (
          <Button variant="secondary" onClick={() => navigate("settings")}>Connect token</Button>
        )}
      </div>
    </header>
  );
}
