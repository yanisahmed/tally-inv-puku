'use client';

import { useState } from 'react';

import { Button } from '@/components/ui';
import { api } from '@/lib/api-client';
import { useDictionary } from '@/locales/provider';

/**
 * Share the account activity of a customer or a supplier on WhatsApp.
 *
 * The button is shown next to the account, so a merchant can send the full
 * statement without leaving the page.
 */

export type ShareAccountKind = 'customer' | 'supplier';

interface ShareAccountButtonProps {
  kind: ShareAccountKind;
  /** The id of the customer or the supplier whose account is shared. */
  id: string;
  className?: string;
}

interface ShareAccountResult {
  messageId: string | null;
  reason: 'queued' | 'no_phone' | 'disabled';
}

export function ShareAccountButton({ kind, id, className }: ShareAccountButtonProps) {
  const dictionary = useDictionary();
  const [isSharing, setIsSharing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [hasError, setHasError] = useState(false);

  async function share() {
    setIsSharing(true);
    setMessage(null);
    setHasError(false);

    try {
      const result = await api.post<ShareAccountResult>(`/api/${kind}s/${id}/share`);

      if (result.reason === 'queued') {
        setMessage(dictionary.whatsapp.shareQueued);
      } else {
        setMessage(dictionary.whatsapp.shareNoPhone);
        setHasError(true);
      }
    } catch {
      setMessage(dictionary.whatsapp.shareFailed);
      setHasError(true);
    } finally {
      setIsSharing(false);
    }
  }

  return (
    <div className={className}>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={isSharing}
        onClick={share}
        title={dictionary.whatsapp.shareHint}
      >
        {isSharing ? dictionary.whatsapp.sharing : dictionary.whatsapp.share}
      </Button>

      {message ? (
        <p
          role="status"
          className={
            hasError
              ? 'mt-2 text-xs font-medium text-destructive'
              : 'mt-2 text-xs font-medium text-success'
          }
        >
          {message}
        </p>
      ) : null}
    </div>
  );
}
