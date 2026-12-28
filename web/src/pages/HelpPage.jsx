import React from 'react';
import { helpTopicsFor } from '@bhc/shared';
import { useAuth } from '../context/AuthContext.jsx';
import { Icon } from '@/lib/icons';
import { Card, CardContent } from '@/components/ui/card';

/** Help: short numbered guides for each job, by role (BUILD_PLAN.md 5.13). Text comes from packages/shared. */
export function HelpPage() {
  const { user } = useAuth();
  const topics = helpTopicsFor(user.role);

  return (
    <div className="grid w-full grid-cols-[minmax(0,1fr)] items-start gap-4 md:grid-cols-2" data-help-page>
      <h1 className="sr-only">
        <Icon.Help size={20} strokeWidth={2} aria-hidden="true" />Help
      </h1>
      <p className="md:col-span-2">Pick a job to see the steps. This page works without a connection.</p>
      {topics.map((t) => (
        <Card key={t.id} data-help-topic={t.id}>
          <CardContent className="space-y-2 p-4">
            <h2 className="text-lg font-bold">{t.title}</h2>
            <ol className="list-decimal space-y-1 pl-6">
              {t.steps.map((step) => <li key={step}>{step}</li>)}
            </ol>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
