const FOCUSABLE_SELECTOR = [
  "button:not([disabled])",
  "[href]",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "details > summary:first-of-type",
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

function isInClosedDetails(node: HTMLElement): boolean {
  let details = node.closest("details:not([open])");
  while (details) {
    if (!details.querySelector(":scope > summary")?.contains(node)) return true;
    details = details.parentElement?.closest("details:not([open])") ?? null;
  }
  return false;
}

export function getDialogFocusable(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(
    (node) => isElementVisible(node)
      && (!node.hasAttribute("tabindex") || node.tabIndex >= 0)
      && !node.closest("[inert]")
      && !isInClosedDetails(node),
  );
}

export function isElementVisible(node: HTMLElement | null): boolean {
  if (!node) return false;
  return node.offsetParent !== null || node.getClientRects().length > 0;
}

export function cycleDialogTab(event: KeyboardEvent, root: HTMLElement): void {
  if (event.key !== "Tab") return;
  if (!isElementVisible(root)) return;
  const focusable = getDialogFocusable(root);
  if (focusable.length === 0) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const active = document.activeElement;
  if (!root.contains(active)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
    return;
  }
  if (event.shiftKey && (active === first || active === root)) {
    event.preventDefault();
    last.focus();
    return;
  }
  if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}
