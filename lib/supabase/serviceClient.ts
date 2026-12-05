import { createClient } from '@supabase/supabase-js'

// v0.44.6 (the owner, run A-6F600ED1: "your last session was 4 days ago" after sessions earlier that day): Next.js 14
// keeps server-side fetch() results in its Data Cache unless told not to, and that cache outlives deploys. The session
// page's query for the patient's past sessions (the same URL every time) was answered from a copy days old, and the
// clinic's Coach Lab settings could be too. Every read through the service client now goes to the database.
const noStore: typeof fetch = (input, init) => fetch(input, { ...init, cache: 'no-store' })

export function getServiceClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { global: { fetch: noStore } }
  )
}
