'use client';

import { useState, type FormEvent } from 'react';

import { Button, Card, Field, Input } from '@/components/ui';
import { ApiRequestError, api } from '@/lib/api-client';
import { useDictionary } from '@/locales/provider';

/**
 * Category form.
 *
 * The same fields are used to add a category and to edit one, so the two
 * screens cannot drift apart.
 */

export interface CategoryFormProps {
  /** The category being edited, or null when a new category is being added. */
  category?: {
    id: string;
    name: string;
  } | null;
  /**
   * Called after the category is saved.
   *
   * The callback may be asynchronous; the form waits for it, so a parent that
   * reloads the record can finish before the success state is shown.
   */
  onSaved?: (categoryId: string) => void | Promise<void>;
  /** Called when the form is cancelled. */
  onCancel?: () => void;
  /** Heading shown above the form. */
  title: string;
  /** Extra hint shown under the heading. */
  hint?: string;
  /** Submit button label. */
  submitLabel: string;
}

export function CategoryForm({
  category = null,
  onSaved,
  onCancel,
  title,
  hint,
  submitLabel,
}: CategoryFormProps) {
  const dictionary = useDictionary();

  const [name, setName] = useState(category?.name ?? '');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);
    setIsSubmitting(true);

    try {
      if (category) {
        const updated = await api.patch<{ id: string }>(`/api/categories/${category.id}`, { name });
        await onSaved?.(updated?.id ?? category.id);
      } else {
        const created = await api.post<{ id: string }>('/api/categories', { name });
        await onSaved?.(created?.id ?? '');
      }
    } catch (caught: unknown) {
      if (caught instanceof ApiRequestError) {
        setFieldErrors(caught.fields);
        setFormError(caught.message);
      } else {
        setFormError(dictionary.common.saveFailed);
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {hint ? <p className="mt-1 text-sm text-muted-foreground">{hint}</p> : null}
      </div>

      {formError ? (
        <p
          role="alert"
          className="rounded-lg border border-destructive/25 bg-destructive-soft px-3 py-2 text-sm font-medium text-destructive"
        >
          {formError}
        </p>
      ) : null}

      <Card className="flex flex-col gap-4">
        <Field label={dictionary.category.name} htmlFor="name" error={fieldErrors.name?.[0]} required>
          <Input
            id="name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            autoFocus
          />
        </Field>

        <div className="flex gap-2">
          <Button type="submit" size="lg" disabled={isSubmitting}>
            {isSubmitting ? dictionary.common.loading : submitLabel}
          </Button>

          {onCancel ? (
            <Button type="button" variant="outline" size="lg" onClick={onCancel}>
              {dictionary.actions.cancel}
            </Button>
          ) : null}
        </div>
      </Card>
    </form>
  );
}
