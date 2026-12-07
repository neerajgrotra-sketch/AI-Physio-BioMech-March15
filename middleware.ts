import { createServerClient, type CookieOptions } from '@supabase/ssr'
import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (cookiesToSet: { name: string; value: string; options: CookieOptions }[]) => {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          response = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  const { data: { user } } = await supabase.auth.getUser()

  const path = request.nextUrl.pathname

  // The patient portal (v0.60.0): everything but the sign-in, activation and join (v0.62.0) pages needs a signed-in user;
  // app/portal/page.tsx checks that the user is a patient.
  if (path.startsWith('/portal') && !path.startsWith('/portal/login') && !path.startsWith('/portal/activate') && !path.startsWith('/portal/join') && !user) {
    return NextResponse.redirect(new URL('/portal/login', request.url))
  }

  if (path.startsWith('/admin')) {
    if (!user) {
      const loginUrl = new URL('/login', request.url)
      loginUrl.searchParams.set('redirectTo', request.nextUrl.pathname)
      return NextResponse.redirect(loginUrl)
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single()

    if (profile?.role === 'patient') return NextResponse.redirect(new URL('/portal', request.url))
    // v0.68.0: a deactivated team member loses access.
    if (profile && profile.role !== 'patient') {
      const { data: staff } = await supabase.from('physio_profiles').select('active').eq('id', user.id).maybeSingle()
      if (staff && staff.active === false) return NextResponse.redirect(new URL('/unauthorized', request.url))
    }
    if (!profile || !['physio', 'clinic_admin', 'super_admin'].includes(profile.role)) {
      return NextResponse.redirect(new URL('/unauthorized', request.url))
    }
  }

  return response
}

export const config = {
  matcher: ['/admin/:path*', '/auth/callback', '/portal/:path*', '/portal'],
}
