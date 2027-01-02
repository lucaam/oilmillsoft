const FOCUSABLE = 'input:not([type="hidden"]), select, textarea, button, a[href], [tabindex]:not([tabindex="-1"])'
const enabled = (element) => !element.disabled

// The focus on the first field in error of `container` (a form, or any element), in the order of
// the page: the first [aria-invalid="true"] that takes it, or, for a group marked invalid (the
// slot buttons of a booking), its first enabled control. [data-invalid="true"] marks in the same
// way what has no ARIA meaning of its own (the box of an alert whose retry takes the focus).
// Called once the errors are on screen (flushSync). Returns the element focused, or null.
export function focusFirstInvalid(container) {
  for (const marked of container?.querySelectorAll('[aria-invalid="true"], [data-invalid="true"]') ?? []) {
    const target = marked.matches(FOCUSABLE) ? marked : [...marked.querySelectorAll(FOCUSABLE)].find(enabled)
    if (target && enabled(target)) {
      target.focus()
      return target
    }
  }
  return null
}
