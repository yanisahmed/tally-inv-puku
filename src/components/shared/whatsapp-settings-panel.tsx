'use client';

import { useCallback, useState } from 'react';

import { Card, Field } from '@/components/ui';
import { api } from '@/lib/api-client';
import { useQuery } from '@/hooks/use-query';
import { useDictionary } from '@/locales/provider';

/**
 * The WhatsApp settings of the business.
 *
 * A switch is saved as soon as it is changed, so a merchant never has to press
 * a separate save button and forget it.
 */

interface WhatsappSettingsResponse {
  enabled: boolean;
  locale: 'en' | 'bn';
  notifyOnSale: boolean;
  notifyOnPurchase: boolean;
  notifyOnWelcome: boolean;
  notifyOnPayment: boolean;
  notifyOnEveryActivity: boolean;
  /** True when a real provider is configured, so the messages can be sent. */
  providerConfigured: boolean;
  providerName: string;
}

export function WhatsappSettingsPanel() {
  const dictionary = useDictionary();
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const fetcher = useCallback(
    (signal: AbortSignal) => api.get<WhatsappSettingsResponse>('/api/whatsapp/settings', { signal }),
    [],
  );

  const { data: settings, error: loadError, isLoading, refetch } =
    useQuery<WhatsappSettingsResponse>(fetcher, []);

  async function update(changes: Partial<WhatsappSettingsResponse>) {
    setIsSaving(true);
    setSaveError(null);

    try {
      await api.patch<WhatsappSettingsResponse>('/api/whatsapp/settings', changes);
      await refetch();
    } catch {
      // The saved values are reloaded so the switch shows the real state.
      setSaveError(dictionary.common.saveFailed);
      await refetch();
    } finally {
      setIsSaving(false);
    }
  }

  if (isLoading || !settings) {
    return (
      <Card className="flex flex-col gap-3 p-4">
        <p className="text-sm text-muted-foreground">{dictionary.common.loading}</p>
      </Card>
    );
  }

  return (
    <Card className="flex flex-col gap-4 p-4">
      <div>
        <h2 className="text-base font-semibold tracking-tight">{dictionary.whatsapp.title}</h2>
      </div>

      {loadError || saveError ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {saveError ?? loadError?.message}
        </p>
      ) : null}

      {settings.providerConfigured ? null : (
        <p className="rounded-lg border border-warning/30 bg-warning/5 px-3 py-2 text-xs text-muted-foreground">
          {dictionary.whatsapp.providerMissing}
        </p>
      )}

      <label className="flex min-h-[56px] items-center justify-between gap-3">
        <span className="flex flex-col">
          <span className="text-sm font-medium">{dictionary.whatsapp.enabled}</span>
          <span className="text-xs text-muted-foreground">{dictionary.whatsapp.enabledHint}</span>
        </span>
        <input
          type="checkbox"
          id="whatsapp-enabled"
          checked={settings.enabled}
          disabled={isSaving}
          onChange={(event) => update({ enabled: event.target.checked })}
          className="h-6 w-11 shrink-0 appearance-none rounded-full bg-border transition-colors checked:bg-primary disabled:opacity-50"
        />
      </label>

      <Field
        label={dictionary.whatsapp.defaultLanguage}
        htmlFor="whatsapp-locale"
        hint={dictionary.whatsapp.defaultLanguageHint}
      >
        <select
          id="whatsapp-locale"
          value={settings.locale}
          disabled={isSaving}
          onChange={(event) => update({ locale: event.target.value as 'en' | 'bn' })}
          className="h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm"
        >
          <option value="en">English</option>
          <option value="bn">বাংলা</option>
        </select>
      </Field>

      <label className="flex min-h-[48px] items-center justify-between gap-3">
        <span className="text-sm font-medium">{dictionary.whatsapp.notifyOnSale}</span>
        <input
          type="checkbox"
          checked={settings.notifyOnSale}
          disabled={isSaving}
          onChange={(event) => update({ notifyOnSale: event.target.checked })}
          className="h-6 w-11 shrink-0 appearance-none rounded-full bg-border transition-colors checked:bg-primary disabled:opacity-50"
        />
      </label>

      <label className="flex min-h-[48px] items-center justify-between gap-3">
        <span className="text-sm font-medium">{dictionary.whatsapp.notifyOnPurchase}</span>
        <input
          type="checkbox"
          checked={settings.notifyOnPurchase}
          disabled={isSaving}
          onChange={(event) => update({ notifyOnPurchase: event.target.checked })}
          className="h-6 w-11 shrink-0 appearance-none rounded-full bg-border transition-colors checked:bg-primary disabled:opacity-50"
        />
      </label>

      <label className="flex min-h-[48px] items-center justify-between gap-3">
        <span className="text-sm font-medium">{dictionary.whatsapp.notifyOnWelcome}</span>
        <input
          type="checkbox"
          checked={settings.notifyOnWelcome}
          disabled={isSaving}
          onChange={(event) => update({ notifyOnWelcome: event.target.checked })}
          className="h-6 w-11 shrink-0 appearance-none rounded-full bg-border transition-colors checked:bg-primary disabled:opacity-50"
        />
      </label>

      <label className="flex min-h-[56px] items-center justify-between gap-3">
        <span className="flex flex-col">
          <span className="text-sm font-medium">{dictionary.whatsapp.notifyOnPayment}</span>
          <span className="text-xs text-muted-foreground">
            {dictionary.whatsapp.notifyOnPaymentHint}
          </span>
        </span>
        <input
          type="checkbox"
          id="whatsapp-notify-on-payment"
          checked={settings.notifyOnPayment}
          disabled={isSaving}
          onChange={(event) => update({ notifyOnPayment: event.target.checked })}
          className="h-6 w-11 shrink-0 appearance-none rounded-full bg-border transition-colors checked:bg-primary disabled:opacity-50"
        />
      </label>

      <label className="flex min-h-[56px] items-center justify-between gap-3">
        <span className="flex flex-col">
          <span className="text-sm font-medium">{dictionary.whatsapp.notifyOnEveryActivity}</span>
          <span className="text-xs text-muted-foreground">
            {dictionary.whatsapp.notifyOnEveryActivityHint}
          </span>
        </span>
        <input
          type="checkbox"
          id="whatsapp-notify-on-every-activity"
          checked={settings.notifyOnEveryActivity}
          disabled={isSaving}
          onChange={(event) => update({ notifyOnEveryActivity: event.target.checked })}
          className="h-6 w-11 shrink-0 appearance-none rounded-full bg-border transition-colors checked:bg-primary disabled:opacity-50"
        />
      </label>
    </Card>
  );
}
