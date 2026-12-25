const router = {
  push: (destination: string) => window.location.assign(destination),
  replace: (destination: string) => window.location.replace(destination),
}

export const useRouter = () => router
export const usePathname = () => window.location.pathname === '/' ? '/offers' : window.location.pathname
