import { useEffect, useState } from 'react';
import { AppDialog } from '../../components/ui/Dialog';
import { getAccountId } from '../../storage/accountScope';
import { supabase } from '../../supabase/supabaseClient';
import { loadPrivateScreenshot } from './bugReport';

export default function ScreenshotViewer({ id, onClose }: { id: string; onClose: () => void }) {
  const [url, setUrl] = useState('');
  const [status, setStatus] = useState('Checking access…');

  useEffect(() => {
    let active = true;
    let objectUrl: string | undefined;
    async function load() {
      const session = (await supabase?.auth.getSession())?.data.session;
      if (!active) return;
      if (!session || session.user.id !== getAccountId()) {
        setStatus('Sign in as the app owner under Settings → Cloud Sync, then reopen the link from GitHub.');
        return;
      }
      const image = await loadPrivateScreenshot(id, session.access_token, import.meta.env.VITE_SUPABASE_ANON_KEY ?? '', import.meta.env.BASE_URL);
      if (active) {
        objectUrl = URL.createObjectURL(image);
        setUrl(objectUrl);
        setStatus('Visible only to the app owner.');
      }
    }
    void load().catch(error => {
      if (active) setStatus(error instanceof Error ? error.message : 'Couldn’t load this screenshot.');
    });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id]);

  return (
    <AppDialog open onOpenChange={open => { if (!open) onClose(); }} title="Private screenshot" description={status}>
      {url && <img data-report-private className="mx-auto mb-4 w-full rounded-xl" src={url} alt="Bug report screenshot" />}
    </AppDialog>
  );
}
