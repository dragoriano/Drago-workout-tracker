import { useEffect, useState } from 'react';
import { useAppStore } from './useAppStore';

type MediaRevision = 'progressPhotosRevision' | 'formReviewsRevision';

/** Read media into the active screen and discard results from superseded reads. */
export function useLocalMedia<T>(revisionKey: MediaRevision, read: (() => Promise<T>) | null) {
  const revision = useAppStore((state) => state[revisionKey]);
  const [result, setResult] = useState<{ read: () => Promise<T>; revision: number; data: T | null }>();

  useEffect(() => {
    setResult(undefined);
    if (!read) return;

    let cancelled = false;
    const publish = (data: T | null) => {
      if (!cancelled && useAppStore.getState()[revisionKey] === revision) {
        setResult({ read, revision, data });
      }
    };

    read().then(publish, (error) => {
      if (cancelled) return;
      console.error('Could not read local media:', error);
      publish(null);
    });

    return () => { cancelled = true; };
  }, [read, revision, revisionKey]);

  return result && result.read === read && result.revision === revision ? result.data : undefined;
}
