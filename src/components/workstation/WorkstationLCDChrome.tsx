export type WorkstationStatus = 'READY' | 'LOADING SAMPLE' | 'FALLBACK SAMPLE' | 'CLIPPING' | 'AUDIO SUSPENDED';

interface WorkstationBreadcrumbProps {
  items: Array<string | null | undefined>;
}

interface WorkstationStatusBarProps {
  message: string;
  status?: WorkstationStatus;
}

function statusClassName(status: WorkstationStatus): string {
  return `workstation-status-${status.toLowerCase().replace(/\s+/g, '-')}`;
}

export function WorkstationBreadcrumb({ items }: WorkstationBreadcrumbProps) {
  const visibleItems = items.filter((item): item is string => Boolean(item));

  return (
    <div className="workstation-breadcrumb" aria-label="LCD location">
      {visibleItems.map((item, index) => (
        <span key={`${item}-${index}`}>{item}</span>
      ))}
    </div>
  );
}

export function WorkstationStatusBar({ message, status = 'READY' }: WorkstationStatusBarProps) {
  return (
    <footer role="status" className={`workstation-status-bar ${statusClassName(status)}`}>
      <span>{message}</span>
      <strong className="workstation-status-code">{status}</strong>
    </footer>
  );
}
