import * as React from "react"

// Task 161 — the app shell treats everything below lg (1024px) as
// mobile: the shadcn sidebar renders as an off-canvas Sheet there
// instead of a fixed column squeezing the content on phones/tablets.
// Only ui/sidebar consumes this hook, so the change is shell-scoped;
// at >=1024px behaviour is identical to before.
const MOBILE_BREAKPOINT = 1024

export function useIsMobile() {
  const [isMobile, setIsMobile] = React.useState<boolean | undefined>(undefined)

  React.useEffect(() => {
    const mql = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`)
    const onChange = () => {
      setIsMobile(window.innerWidth < MOBILE_BREAKPOINT)
    }
    mql.addEventListener("change", onChange)
    setIsMobile(window.innerWidth < MOBILE_BREAKPOINT)
    return () => mql.removeEventListener("change", onChange)
  }, [])

  return !!isMobile
}
