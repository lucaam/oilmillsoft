import { useLayoutEffect, useRef } from 'react'

// Gives the focus back to what had it when a drawer or a modal opened, once it closes or
// unmounts. Mantine does it only for a panel opened after mounting and closed while mounted:
// a page that mounts one open ({open && <FormDrawer/>}) left the focus on the body. The check
// waits for the panel to leave the page (a portal goes after the commit), and moves only a focus
// that is lost (on the body or still in the panel) to an element still there: a confirmation
// that closes with its drawer leaves the focus to the drawer's own return. Returns the ref of the
// panel's root.
export default function useReturnFocus(opened) {
  const panel = useRef(null)
  useLayoutEffect(() => {
    if (!opened) return undefined
    // before the panel's focus trap moves it in (on its next tick)
    const trigger = document.activeElement
    return () => {
      // read at close: the panel's portal mounts after the effect, so it had no node yet
      // eslint-disable-next-line react-hooks/exhaustive-deps
      const node = panel.current
      setTimeout(() => {
        const current = document.activeElement
        const lost = !current || current === document.body || Boolean(node?.isConnected && node.contains(current))
        if (lost && trigger instanceof HTMLElement && trigger !== document.body && trigger.isConnected) trigger.focus({ preventScroll: true })
      }, 0)
    }
  }, [opened])
  return panel
}
