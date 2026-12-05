import { NextResponse, type NextRequest } from 'next/server';

/**
 * Middleware that redirects unauthenticated visitors away from the protected
 * application area. Real authorization happens in the route handlers and
 * services, where the business membership is verified against the database.
 */

const SESSION_COOKIE_NAME = process.env.SESSION_COOKIE_NAME ?? 'app_session';

const PROTECTED_PREFIXES = ['/dashboard', '/sales', '/purchases', '/products', '/customers', '/suppliers', '/payments', '/expenses', '/reports', '/settings', '/inventory'];

const AUTH_PREFIXES = ['/login', '/register', '/forgot-password', '/reset-password'];

function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

function isAuthPath(pathname: string): boolean {
  return AUTH_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export function middleware(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;
  const hasSessionCookie = request.cookies.has(SESSION_COOKIE_NAME);

  if (isProtectedPath(pathname) && !hasSessionCookie) {
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('next', pathname);
    return NextResponse.redirect(loginUrl);
  }

  if (isAuthPath(pathname) && hasSessionCookie) {
    return NextResponse.redirect(new URL('/dashboard', request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/dashboard/:path*',
    '/sales/:path*',
    '/purchases/:path*',
    '/products/:path*',
    '/customers/:path*',
    '/suppliers/:path*',
    '/payments/:path*',
    '/expenses/:path*',
    '/reports/:path*',
    '/settings/:path*',
    '/inventory/:path*',
    '/login',
    '/register',
    '/forgot-password',
    '/reset-password',
  ],
};
