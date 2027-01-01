import { useLayoutEffect, useRef } from 'react'

// Gives the focus back to what had it when a drawer or a modal opened, once it closes or
// unmounts. Mantine does it only for a panel opened after mounting and closed while mounted:
// a page that mounts one open ({open && <FormDrawer/>}) left the focus on the body. Only a focus
// that would be lost moves (on the body or still in the panel), so a confirmation that closes
// with its drawer leaves the focus to the drawer's own return. Returns the ref of the panel's root.
export default function useReturnFocus(opened) {
  const panel = useRef(null)
  useLayoutEffect(() => {
    if (!opened) return undefined
    // before the panel's focus trap moves it in (on its next tick)
    const trigger = document.activeElement
    return () => {
      const current = document.activeElement
      // read at close: the panel's portal mounts after this effect, so it had no node yet
      // eslint-disable-next-line react-hooks/exhaustive-deps
      const lost = !current || current === document.body || Boolean(panel.current?.contains(current))
      if (lost && trigger instanceof HTMLElement && trigger !== document.body && trigger.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [opened])
  return panel
}
