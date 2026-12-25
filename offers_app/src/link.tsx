import type { ComponentProps } from 'react'

export default function BrowserLink({ href, ...props }: ComponentProps<'a'>) {
  const mainSite = href?.startsWith('/') && !href.startsWith('//')
  return <a {...props} href={mainSite ? `https://riscvcourse.ru${href}` : href} />
}
