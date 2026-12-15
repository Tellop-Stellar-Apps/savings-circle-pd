'use client';

import { Copy } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';

import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';

/**
 * A long address on its own line, with a button that copies it. The address
 * stays on screen whole, so a browser that does not allow copying still lets
 * the person select it by hand.
 */
export function CopyLine({ value, locale }: { readonly value: string; readonly locale: Locale }) {
  const [copied, setCopied] = useState<'copied' | 'failed' | null>(null);

  const copy = async () => {
    setCopied(null);
    try {
      await navigator.clipboard.writeText(value);
      setCopied('copied');
    } catch {
      // A browser that does not allow copying here: the address stays on screen to select by hand.
      setCopied('failed');
    }
  };

  return (
    <div className="circle-copy">
      <p className="circle-address">{value}</p>
      <Button className="circle-button-small text-foreground" onClick={() => void copy()} size="sm" variant="outline">
        <Copy aria-hidden="true" data-icon="inline-start" />
        {t('circle.copy', locale)}
      </Button>
      <div className="circle-copy-said" role="status">
        {copied === 'copied' ? <p className="m-0 text-sm">{t('circle.copied', locale)}</p> : null}
        {copied === 'failed' ? <p className="m-0 text-sm">{t('circle.copyFailed', locale)}</p> : null}
      </div>
    </div>
  );
}
