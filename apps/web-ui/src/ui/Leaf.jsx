import leafUrl from './assets/leaf-olive.svg'

// The olive-leaf motif, painted in a theme colour (it follows the mill's palette). Decorative:
// hidden from assistive technology.
export default function Leaf({ color = 'secondary', shade = 4, size = 48, flip = false, style, ...rest }) {
  return (
    <span
      aria-hidden="true"
      style={{
        display: 'inline-block',
        width: size,
        height: size * 1.13,
        backgroundColor: `var(--mantine-color-${color}-${shade})`,
        mask: `url("${leafUrl}") center / contain no-repeat`,
        WebkitMask: `url("${leafUrl}") center / contain no-repeat`,
        transform: flip ? 'scaleX(-1)' : undefined,
        flexShrink: 0,
        ...style,
      }}
      {...rest}
    />
  )
}
