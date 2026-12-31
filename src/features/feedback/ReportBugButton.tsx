import { lazy, Suspense, useEffect, useState } from 'react';
import { Bug } from 'lucide-react';
import { Button } from '../../components/ui/Button';

const BugReportDialog = lazy(() => import('./BugReportDialog'));
const ScreenshotViewer = lazy(() => import('./ScreenshotViewer'));
const eventName = 'dragoriano-report-bug';

export function openBugReport() {
  window.dispatchEvent(new Event(eventName));
}

export function ReportBugButton({ labeled = false }: { labeled?: boolean }) {
  return (
    <Button type="button" variant="secondary" size={labeled ? 'md' : 'iconSm'}
      className={labeled ? 'w-full' : 'shrink-0'} aria-label="Report a bug" title="Report a bug"
      onClick={openBugReport}>
      <Bug size={17} />{labeled && 'Report a bug'}
    </Button>
  );
}

export function BugReporter() {
  const [imageId, setImageId] = useState(() => new URLSearchParams(location.search).get('report-image'));
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    const shortcut = (event: KeyboardEvent) => {
      if (!event.repeat && event.altKey && event.shiftKey && event.code === 'KeyB') {
        event.preventDefault();
        show();
      }
    };
    window.addEventListener(eventName, show);
    window.addEventListener('keydown', shortcut);
    return () => {
      window.removeEventListener(eventName, show);
      window.removeEventListener('keydown', shortcut);
    };
  }, []);

  if (imageId) {
    return <Suspense fallback={null}><ScreenshotViewer id={imageId} onClose={() => {
      const url = new URL(location.href);
      url.searchParams.delete('report-image');
      history.replaceState(history.state, '', url);
      setImageId(null);
    }} /></Suspense>;
  }
  return open ? <Suspense fallback={null}><BugReportDialog onClose={() => setOpen(false)} /></Suspense> : null;
}
