import { useRegisterSW } from 'virtual:pwa-register/react';
import { Button } from '@/components/ui/button';

/**
 * "Update available, reload" (BUILD_PLAN.md 6.2). The app never updates by itself,
 * so a new version cannot reload the page in the middle of encoding.
 */
export function UpdatePrompt() {
  const { needRefresh: [needRefresh, setNeedRefresh], updateServiceWorker } = useRegisterSW();
  if (!needRefresh) return null;
  return (
    <div role="status" data-update-prompt className="fixed inset-x-3 bottom-20 z-50 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-background p-3 font-bold md:bottom-4 md:left-auto md:max-w-md print:hidden">
      <span>Update available, reload</span>
      <span className="flex gap-2">
        <Button variant="ghost" size="sm" onClick={() => setNeedRefresh(false)}>Later</Button>
        <Button size="sm" onClick={() => updateServiceWorker(true)}>Reload</Button>
      </span>
    </div>
  );
}
