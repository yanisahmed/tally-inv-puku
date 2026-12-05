import { redirect } from 'next/navigation';

/**
 * Root entry point.
 *
 * The application has no public landing page, so the root path sends visitors
 * straight to the dashboard. The middleware and the app layout then apply the
 * session rules: signed-out visitors land on the login screen.
 */
export default function Home(): never {
  redirect('/dashboard');
}
