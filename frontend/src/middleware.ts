import { NextResponse, type NextRequest } from 'next/server';
import { ADMIN_COOKIE, verifySession } from '@/lib/admin/session';

const PUBLIC = ['/admin/login', '/admin/forgot', '/admin/api/login', '/admin/api/forgot', '/admin/api/invite'];

/** Gate every /admin page and admin API route behind a validly signed session cookie. */
export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const isPublic = PUBLIC.includes(pathname) || pathname.startsWith('/admin/invite/');
  const claims = await verifySession(req.cookies.get(ADMIN_COOKIE)?.value);
  if (isPublic || claims) {
    const requestHeaders = new Headers(req.headers);
    requestHeaders.set('x-admin-path', pathname);
    const res = NextResponse.next({ request: { headers: requestHeaders } });
    res.headers.set('Cache-Control', 'no-store');
    res.headers.set('X-Robots-Tag', 'noindex, nofollow');
    return res;
  }
  if (pathname.startsWith('/admin/api/')) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const url = req.nextUrl.clone();
  url.pathname = '/admin/login';
  url.search = pathname === '/admin' ? '' : `?next=${encodeURIComponent(pathname)}`;
  return NextResponse.redirect(url);
}

export const config = { matcher: ['/admin', '/admin/:path*'] };
