import React from 'react';
import { Icon } from '@/lib/icons';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';

/** Placeholder for Admin screens that arrive in later releases (rounds, devices, audit). */
export function NotAvailablePage({ title }) {
  return (
    <div className="page-stack mx-auto max-w-xl">
      <Alert>
        <Icon.Info size={20} strokeWidth={2} aria-hidden="true" />
        <AlertTitle>{title} is not available yet</AlertTitle>
        <AlertDescription>This screen is planned and will appear here when it is ready.</AlertDescription>
      </Alert>
    </div>
  );
}
