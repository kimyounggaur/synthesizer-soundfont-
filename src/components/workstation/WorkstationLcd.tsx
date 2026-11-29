import { useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import type { WorkstationPageId } from '../../store/uiStore';
import { workstationPageTabId } from './workstationPages';

interface WorkstationLcdProps {
  activePageId: WorkstationPageId;
  children: ReactNode;
}

export function WorkstationLcd({ activePageId, children }: WorkstationLcdProps) {
  const panel = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    if (panel.current) panel.current.scrollTop = 0;
  }, [activePageId]);

  return (
    <section ref={panel} id="workstation-panel" className="workstation-lcd-frame workstation-page-container" role="tabpanel" aria-labelledby={workstationPageTabId(activePageId)} tabIndex={0}>
      {children}
    </section>
  );
}
