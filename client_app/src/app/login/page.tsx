import { redirect } from 'next/navigation'
import { loginUrl } from '../../loginUrl'

export default async function Page({ searchParams }: { searchParams: Promise<{ mode?: string; returnTo?: string }> }) {
  redirect(loginUrl(await searchParams))
}
