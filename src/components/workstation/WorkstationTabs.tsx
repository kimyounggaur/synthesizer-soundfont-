import { useUiStore } from '../../store/uiStore';
import { workstationPages, workstationPageTabId } from './workstationPages';

export function WorkstationTabs() {
  const activePage = useUiStore((state) => state.activeWorkstationPage);
  const setActivePage = useUiStore((state) => state.setActiveWorkstationPage);

  return (
    <nav className="workstation-side-buttons workstation-page-tabs" role="tablist" aria-label="Workstation pages">
      {workstationPages.map((page, index) => {
        const active = page.id === activePage;
        return (
          <button
            key={page.id}
            id={workstationPageTabId(page.id)}
            type="button"
            role="tab"
            tabIndex={active ? 0 : -1}
            aria-selected={active}
            aria-controls="workstation-panel"
            className={active ? 'workstation-side-button is-active' : 'workstation-side-button'}
            onClick={() => setActivePage(page.id)}
            onKeyDown={(event) => {
              const length = workstationPages.length;
              const positions: Record<string, number | undefined> = {
                ArrowLeft: (index + length - 1) % length,
                ArrowUp: (index + length - 1) % length,
                ArrowRight: (index + 1) % length,
                ArrowDown: (index + 1) % length,
                Home: 0,
                End: length - 1,
              };
              const next = positions[event.key];
              if (next === undefined) return;
              event.preventDefault();
              const nextPage = workstationPages[next].id;
              setActivePage(nextPage);
              document.getElementById(workstationPageTabId(nextPage))?.focus();
            }}
          >
            <span>{page.label}</span>
            <i className="workstation-button-led" aria-hidden="true" />
          </button>
        );
      })}
    </nav>
  );
}
