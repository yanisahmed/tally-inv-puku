'use client';

import { useCallback, useState } from 'react';

import { Button, Card, EmptyState, Skeleton } from '@/components/ui';
import { api } from '@/lib/api-client';
import { useQuery } from '@/hooks/use-query';
import { useDictionary } from '@/locales/provider';

/**
 * The WhatsApp message log.
 *
 * The log shows what was sent, what is still waiting and what failed, so a
 * merchant can see why a message was not received and send it again.
 */

interface WhatsappMessageView {
  id: string;
  kind: 'sale_receipt' | 'purchase_receipt' | 'welcome';
  counterpartyType: 'customer' | 'supplier';
  counterpartyName: string;
  toPhone: string;
  locale: 'en' | 'bn';
  body: string;
  sourceType: string;
  sourceDocumentNumber: string | null;
  status: 'queued' | 'sent' | 'delivered' | 'failed' | 'skipped';
  attempts: number;
  lastError: string | null;
  sentAt: string | null;
  createdAt: string;
}

interface MessagesResponse {
  items: WhatsappMessageView[];
  page: number;
  limit: number;
  total: number;
}

export function WhatsappMessageLog() {
  const dictionary = useDictionary();
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const fetcher = useCallback(
    (signal: AbortSignal) => api.get<MessagesResponse>('/api/whatsapp/messages?limit=50', { signal }),
    [],
  );

  const { data, error: loadError, isLoading, refetch } = useQuery<MessagesResponse>(fetcher, []);

  async function retry(messageId: string) {
    setRetryingId(messageId);

    try {
      await api.post('/api/whatsapp/messages/retry', { messageId });
      await refetch();
    } catch {
      // The log is reloaded so the recorded outcome is shown either way.
      await refetch();
    } finally {
      setRetryingId(null);
    }
  }

  const statusLabel: Record<WhatsappMessageView['status'], string> = {
    queued: dictionary.whatsapp.statusQueued,
    sent: dictionary.whatsapp.statusSent,
    delivered: dictionary.whatsapp.statusDelivered,
    failed: dictionary.whatsapp.statusFailed,
    skipped: dictionary.whatsapp.statusSkipped,
  };

  const kindLabel: Record<WhatsappMessageView['kind'], string> = {
    sale_receipt: dictionary.whatsapp.kindSaleReceipt,
    purchase_receipt: dictionary.whatsapp.kindPurchaseReceipt,
    welcome: dictionary.whatsapp.kindWelcome,
  };

  const messages = data?.items ?? [];

  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-base font-semibold tracking-tight">{dictionary.whatsapp.messages}</h2>

      {loadError ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {loadError.message}
        </p>
      ) : null}

      {isLoading ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : messages.length === 0 ? (
        <Card className="p-4">
          <EmptyState title={dictionary.whatsapp.empty} />
        </Card>
      ) : (
        <ul className="divide-y divide-border">
          {messages.map((message) => (
            <li key={message.id} className="flex flex-col gap-2 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{message.counterpartyName}</p>
                  <p className="text-xs text-muted-foreground">
                    {kindLabel[message.kind]} · {statusLabel[message.status]} · {message.toPhone}
                  </p>
                </div>

                {message.status === 'failed' || message.status === 'queued' ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={retryingId === message.id}
                    onClick={() => retry(message.id)}
                  >
                    {dictionary.whatsapp.retry}
                  </Button>
                ) : null}
              </div>

              <p className="whitespace-pre-wrap rounded-lg bg-surface-muted p-3 text-xs">
                {message.body}
              </p>

              {message.lastError ? (
                <p className="text-xs text-destructive">{message.lastError}</p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
