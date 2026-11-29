const textInputTypes = new Set(['text', 'search', 'email', 'url', 'tel', 'password', 'number', 'file', 'date', 'datetime-local', 'month', 'time', 'week']);

export function shouldIgnorePerformanceKey(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) {
    return true;
  }

  const target = event.target;
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  return target.isContentEditable || !!target.closest('dialog[open], textarea, [role="textbox"]') ||
    (target instanceof HTMLInputElement && textInputTypes.has(target.type));
}
