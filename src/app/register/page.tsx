'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

import { Button, Card, Field, Input } from '@/components/ui';
import { LanguageSwitcher } from '@/components/layout/language-switcher';
import { ApiRequestError, api } from '@/lib/api-client';
import { useDictionary } from '@/locales/provider';

/** Registration screen. Creates the owner, the business and the first session. */
export default function RegisterPage() {
  const dictionary = useDictionary();
  const router = useRouter();

  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    businessName: '',
    phone: '',
    address: '',
  });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  function update(field: keyof typeof form, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);
    setIsSubmitting(true);

    try {
      await api.post('/api/auth/register', {
        name: form.name,
        email: form.email,
        password: form.password,
        business: {
          name: form.businessName,
          phone: form.phone,
          address: form.address || null,
        },
      });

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
            <h2 className="text-lg font-semibold">{dictionary.auth.registerTitle}</h2>

            {formError ? (
              <p
                role="alert"
                className="rounded-lg border border-destructive/25 bg-destructive-soft px-3 py-2 text-sm font-medium text-destructive"
              >
                {formError}
              </p>
            ) : null}

            <form className="flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
              <Field label={dictionary.auth.ownerName} htmlFor="name" error={fieldErrors.name?.[0]} required>
                <Input
                  id="name"
                  name="name"
                  autoComplete="name"
                  value={form.name}
                  onChange={(event) => update('name', event.target.value)}
                  required
                />
              </Field>

              <Field
                label={dictionary.auth.email}
                htmlFor="email"
                error={fieldErrors.email?.[0]}
                required
              >
                <Input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  inputMode="email"
                  value={form.email}
                  onChange={(event) => update('email', event.target.value)}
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
                  autoComplete="new-password"
                  value={form.password}
                  onChange={(event) => update('password', event.target.value)}
                  required
                  minLength={8}
                />
              </Field>

              <Field
                label={dictionary.auth.businessName}
                htmlFor="businessName"
                error={fieldErrors['business.name']?.[0]}
                required
              >
                <Input
                  id="businessName"
                  name="businessName"
                  value={form.businessName}
                  onChange={(event) => update('businessName', event.target.value)}
                  required
                />
              </Field>

              <Field
                label={dictionary.auth.phone}
                htmlFor="phone"
                error={fieldErrors['business.phone']?.[0]}
                required
              >
                <Input
                  id="phone"
                  name="phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  value={form.phone}
                  onChange={(event) => update('phone', event.target.value)}
                  required
                />
              </Field>

              <Field
                label={dictionary.auth.address}
                htmlFor="address"
                error={fieldErrors['business.address']?.[0]}
                hint={dictionary.common.optional}
              >
                <Input
                  id="address"
                  name="address"
                  autoComplete="street-address"
                  value={form.address}
                  onChange={(event) => update('address', event.target.value)}
                />
              </Field>

              <Button type="submit" size="lg" disabled={isSubmitting}>
                {isSubmitting ? dictionary.common.loading : dictionary.actions.signUp}
              </Button>
            </form>

            <p className="text-sm text-muted-foreground">
              {dictionary.auth.hasAccount}{' '}
              <Link
                href="/login"
                className="font-medium text-primary-strong underline-offset-4 hover:underline"
              >
                {dictionary.actions.signIn}
              </Link>
            </p>
          </Card>
        </div>
      </main>
    </div>
  );
}
