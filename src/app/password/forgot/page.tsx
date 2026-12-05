'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';

import { Button, Card, Field, Input } from '@/components/ui';
import { LanguageSwitcher } from '@/components/layout/language-switcher';
import { ApiRequestError, api } from '@/lib/api-client';
import { useDictionary } from '@/locales/provider';

/**
 * Forgot-password screen.
 *
 * The response is always the same generic message, so this screen cannot be
 * used to discover which email addresses are registered.
 */
export default function ForgotPasswordPage() {
  const dictionary = useDictionary();
  const [email, setEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSent, setIsSent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setIsSubmitting(true);

    try {
      await api.post('/api/auth/password/forgot', { email });
      setIsSent(true);
    } catch (caught: unknown) {
      setFormError(
        caught instanceof ApiRequestError
          ? caught.message
          : 'Something went wrong. Please try again.',
      );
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
          <Card className="flex flex-col gap-4 p-6">
            <h1 className="text-lg font-semibold">{dictionary.auth.forgotPassword}</h1>
            <p className="text-sm text-muted-foreground">{dictionary.auth.resetPasswordHint}</p>

            {isSent ? (
              <p
                role="status"
                className="rounded-lg border border-success/25 bg-success-soft px-3 py-2 text-sm font-medium text-success"
              >
                {dictionary.auth.resetPasswordHint}
              </p>
            ) : null}

            {formError ? (
              <p
                role="alert"
                className="rounded-lg border border-destructive/25 bg-destructive-soft px-3 py-2 text-sm font-medium text-destructive"
              >
                {formError}
              </p>
            ) : null}

            <form className="flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
              <Field label={dictionary.auth.email} htmlFor="email" required>
                <Input
                  id="email"
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                />
              </Field>

              <Button type="submit" size="lg" disabled={isSubmitting}>
                {isSubmitting ? dictionary.common.loading : dictionary.actions.save}
              </Button>
            </form>

            <Link
              href="/login"
              className="text-sm font-medium text-primary-strong underline-offset-4 hover:underline"
            >
              {dictionary.common.back}
            </Link>
          </Card>
        </div>
      </main>
    </div>
  );
}
