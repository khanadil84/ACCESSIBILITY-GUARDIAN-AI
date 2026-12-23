import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from "react";

export function cx(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(" ");
}

/* ------------------------------------------------------------------ layout */

interface PanelProps {
  id?: string;
  eyebrow?: string;
  title?: string;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
  labelledBy?: string;
}

export function Panel({ id, eyebrow, title, description, actions, className, children, labelledBy }: PanelProps) {
  const headingId = labelledBy ?? (title ? `${id ?? "panel"}-heading` : undefined);
  return (
    <section className={cx("panel", className)} id={id} aria-labelledby={headingId}>
      {(title || actions) && (
        <header className="panel-head">
          <div className="panel-head-text">
            {eyebrow && <p className="eyebrow">{eyebrow}</p>}
            {title && <h2 id={headingId}>{title}</h2>}
            {description && <p className="panel-description">{description}</p>}
          </div>
          {actions && <div className="panel-actions">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

interface PageHeaderProps {
  eyebrow: string;
  title: string;
  description: ReactNode;
  actions?: ReactNode;
  status?: ReactNode;
}

export function PageHeader({ eyebrow, title, description, actions, status }: PageHeaderProps) {
  return (
    <header className="page-header">
      <div className="page-header-text">
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        <p className="page-lede">{description}</p>
      </div>
      {(actions || status) && (
        <div className="page-header-aside">
          {status}
          {actions && <div className="page-header-actions">{actions}</div>}
        </div>
      )}
    </header>
  );
}

/* ------------------------------------------------------------------ status */

export type Tone = "neutral" | "cyan" | "violet" | "good" | "warn" | "bad" | "info";

export function Chip({ children, tone = "neutral", className }: { children: ReactNode; tone?: Tone; className?: string }) {
  return <span className={cx("chip", `chip-${tone}`, className)}>{children}</span>;
}

export function Spinner({ label }: { label?: string }) {
  return (
    <span className="spinner" role="status" aria-live="polite">
      <span className="spinner-glyph" aria-hidden="true" />
      {label && <span className="sr-only">{label}</span>}
    </span>
  );
}

export function Notice({ tone = "bad", children, role = "alert" }: { tone?: Tone; children: ReactNode; role?: "alert" | "status" }) {
  return (
    <p className={cx("notice", `notice-${tone}`)} role={role}>
      {children}
    </p>
  );
}

export function EmptyState({ title, description, action, glyph }: {
  title: string;
  description: ReactNode;
  action?: ReactNode;
  glyph?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <span className="empty-glyph" aria-hidden="true">{glyph ?? "—"}</span>
      <strong>{title}</strong>
      <p>{description}</p>
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ data */

export function MetricTile({ label, value, hint, tone = "neutral" }: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: Tone;
}) {
  return (
    <div className={cx("metric-tile", `metric-${tone}`)}>
      <span className="metric-label">{label}</span>
      <strong className="metric-value">{value}</strong>
      {hint && <span className="metric-hint">{hint}</span>}
    </div>
  );
}

export function JsonBlock({ value, label, maxHeight }: { value: unknown; label: string; maxHeight?: number }) {
  const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  return (
    <div className="json-block-wrap">
      <div className="json-block-bar">
        <span>{label}</span>
        <button
          type="button"
          className="link-button"
          onClick={() => {
            void navigator.clipboard?.writeText(text ?? "");
          }}
        >
          Copy
        </button>
      </div>
      <pre className="json-block" style={maxHeight ? { maxHeight } : undefined}>{text}</pre>
    </div>
  );
}

export function KeyValues({ items }: { items: Array<{ label: ReactNode; value: ReactNode; mono?: boolean }> }) {
  return (
    <dl className="key-values">
      {items.map((item, index) => (
        <div key={index}>
          <dt>{item.label}</dt>
          <dd className={item.mono ? "mono" : undefined}>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Meter({ label, value, total, tone }: { label: string; value: number; total: number; tone: Tone }) {
  const percent = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <div className="meter">
      <div className="meter-head">
        <span>{label}</span>
        <span className="meter-count">{value}</span>
      </div>
      <div className="meter-track" role="img" aria-label={`${label}: ${value} of ${total}`}>
        <span className={cx("meter-fill", `meter-${tone}`)} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ forms */

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "quiet";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  busy?: boolean;
  busyLabel?: string;
  icon?: ReactNode;
}

export function Button({ variant = "secondary", busy = false, busyLabel, icon, children, className, disabled, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      className={cx("btn", `btn-${variant}`, className)}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      {...rest}
    >
      {busy ? <Spinner /> : icon}
      <span>{busy && busyLabel ? busyLabel : children}</span>
    </button>
  );
}

interface FieldProps {
  id: string;
  label: string;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
  className?: string;
}

export function Field({ id, label, hint, error, children, className }: FieldProps) {
  return (
    <div className={cx("field", className)}>
      <label className="field-label" htmlFor={id}>{label}</label>
      {children}
      {hint && !error && <p className="field-hint" id={`${id}-hint`}>{hint}</p>}
      {error && <p className="field-error" id={`${id}-error`} role="alert">{error}</p>}
    </div>
  );
}

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const { className, ...rest } = props;
  return <input className={cx("input", className)} {...rest} />;
}

export function TextArea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const { className, ...rest } = props;
  return <textarea className={cx("input", "input-area", className)} {...rest} />;
}

export function Disclosure({ summary, children }: { summary: string; children: ReactNode }) {
  return (
    <details className="disclosure">
      <summary>{summary}</summary>
      {children}
    </details>
  );
}
