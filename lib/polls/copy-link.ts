/** Select the visible link, not a hidden input, so manual copying remains possible. */
function selectLink(element: HTMLElement) {
  const selection = window.getSelection();
  if (!selection) return false;
  const range = document.createRange();
  range.selectNodeContents(element);
  selection.removeAllRanges();
  selection.addRange(range);
  return true;
}

export async function copyVotingLink(link: string, element: HTMLElement): Promise<boolean> {
  try {
    // Invoke the Clipboard API immediately inside the caller's tap handler.
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(link);
      return true;
    }
  } catch { /* Try the selected-text fallback even if Clipboard API access is denied. */ }

  try {
    if (selectLink(element) && document.execCommand('copy')) return true;
  } catch { /* Some browsers disallow execCommand or programmatic selection. */ }

  // Restore the selection in case the failed command cleared it; the link stays visible.
  try { selectLink(element); } catch { /* Long-press selection is still available. */ }
  return false;
}
