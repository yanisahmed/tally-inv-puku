'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

import { Button, Card, Field, Input } from '@/components/ui';
import { LanguageSwitcher } from '@/components/layout/language-switcher';
import { ApiRequestError, api } from '@/lib/api-client';
import { useDictionary } from '@/locales/provider';

/** Sign-in screen. */
export default function LoginPage() {
  const dictionary = useDictionary();
  const router = useRouter();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);
    setIsSubmitting(true);

    try {
      await api.post('/api/auth/login', { email, password });
      router.push('/dashboard');
      router.refresh();
    } catch (caught: unknown) {
      if (caught instanceof ApiRequestError) {
        setFieldErrors(caught.fields);
        setFormError(caught.message);
      } else {
        setFormError('Something went wrong. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col">
      <div className="flex justify-end p-4">
        <LanguageSwitcher />
      </div>

      <main className="flex flex-1 items-center justify-center px-4 pb-16">
        <div className="w-full max-w-md">
          <div className="mb-6 text-center">
            <h1 className="text-2xl font-semibold tracking-tight">{dictionary.appName}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{dictionary.tagline}</p>
          </div>

          <Card className="flex flex-col gap-4 p-6">
            <h2 className="text-lg font-semibold">{dictionary.auth.signInTitle}</h2>

            {formError ? (
              <p
                role="alert"
                className="rounded-lg border border-destructive/25 bg-destructive-soft px-3 py-2 text-sm font-medium text-destructive"
              >
                {formError}
              </p>
            ) : null}

            <form className="flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
              <Field label={dictionary.auth.email} htmlFor="email" error={fieldErrors.email?.[0]} required>
                <Input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  inputMode="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                />
              </Field>

              <Field
                label={dictionary.auth.password}
                htmlFor="password"
                error={fieldErrors.password?.[0]}
                required
              >
                <Input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                />
              </Field>

              <Button type="submit" size="lg" disabled={isSubmitting}>
                {isSubmitting ? dictionary.common.loading : dictionary.actions.signIn}
              </Button>
            </form>

            <div className="flex flex-col gap-2 text-sm">
              <Link
                href="/password/forgot"
                className="font-medium text-primary-strong underline-offset-4 hover:underline"
              >
                {dictionary.auth.forgotPassword}
              </Link>
              <p className="text-muted-foreground">
                {dictionary.auth.noAccount}{' '}
                <Link
                  href="/register"
                  className="font-medium text-primary-strong underline-offset-4 hover:underline"
                >
                  {dictionary.actions.signIn}
                </Link>
              </p>
            </div>
          </Card>
        </div>
      </main>
    </div>
  );
}
