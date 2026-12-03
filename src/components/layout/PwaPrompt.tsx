import { useEffect } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useToast } from '@/contexts/ToastContext';

/** Registers the service worker and offers a reload when a new version is deployed. */
export function PwaPrompt() {
  const { toast } = useToast();
  const {
    needRefresh: [needRefresh],
    offlineReady: [offlineReady],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      // Check for a new deployment every hour while the app is open.
      if (reg) setInterval(() => reg.update().catch(() => undefined), 60 * 60 * 1000);
    },
  });

  useEffect(() => {
    if (offlineReady) toast('The Reading Room is ready to work offline.');
  }, [offlineReady, toast]);

  useEffect(() => {
    if (needRefresh)
      toast('A new edition of the Reading Room is available.', {
        duration: 60_000,
        action: { label: 'Reload', onClick: () => updateServiceWorker(true) },
      });
  }, [needRefresh, toast, updateServiceWorker]);

  return null;
}
