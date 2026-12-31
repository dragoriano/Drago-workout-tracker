import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Copy, ImagePlus, Send, Trash2 } from 'lucide-react';
import { AppDialog } from '../../components/ui/Dialog';
import { Button } from '../../components/ui/Button';
import { getAccountId } from '../../storage/accountScope';
import { useAppStore } from '../../store/useAppStore';
import { supabase } from '../../supabase/supabaseClient';
import { resolveUiMode } from '../../utils/uiMode';
import { readyToSend, reportScreen, sendBugReport, SIGN_IN, type BugReport } from './bugReport';
import { captureScreenshot, prepareScreenshot } from './screenshot';

function newId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
}

export default function BugReportDialog({ onClose }: { onClose: () => void }) {
  const [report, setReport] = useState<BugReport>(() => ({
    id: newId(), title: '', description: '', screenshot: null, consent: false,
    screen: reportScreen(location.pathname, import.meta.env.BASE_URL), version: __APP_VERSION__,
    mode: resolveUiMode(useAppStore.getState().settings),
    theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
    viewport: window.innerWidth + 'x' + window.innerHeight,
  }));
  const [online, setOnline] = useState(navigator.onLine);
  const [capturing, setCapturing] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [sending, setSending] = useState(false);
  const [receipt, setReceipt] = useState<number | null>();
  const [message, setMessage] = useState('');
  const attachment = useRef<HTMLInputElement>(null);
  const details = [report.screen, 'v' + report.version, report.mode, report.theme, report.viewport].join(' · ');
  const blocked = !online ? 'You’re offline. Reconnect to send or copy the report.'
    : !supabase ? 'Sending is unavailable in this build. You can still copy your report.'
    : !getAccountId() ? SIGN_IN : '';

  useEffect(() => {
    let active = true;
    const updateConnection = () => setOnline(navigator.onLine);
    window.addEventListener('online', updateConnection);
    window.addEventListener('offline', updateConnection);
    const frame = requestAnimationFrame(() => {
      void captureScreenshot().then(screenshot => {
        if (active) setReport(prev => ({ ...prev, screenshot }));
      }).catch(() => {
        if (active) setMessage('Couldn’t capture this screen. Attach an image or send without one.');
      }).finally(() => { if (active) setCapturing(false); });
    });
    return () => {
      active = false;
      cancelAnimationFrame(frame);
      window.removeEventListener('online', updateConnection);
      window.removeEventListener('offline', updateConnection);
    };
  }, []);

  function edit(changes: Partial<Pick<BugReport, 'title' | 'description' | 'screenshot'>>) {
    // Retries of the same content keep their ID, edits require a new confirmation.
    const id = newId();
    setReport(prev => ({ ...prev, ...changes, id, consent: false }));
    setMessage('');
  }

  async function chooseImage(file: File) {
    setCapturing(true);
    setExpanded(false);
    edit({ screenshot: null });
    try {
      edit({ screenshot: await prepareScreenshot(file) });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Couldn’t open that image.');
    } finally {
      setCapturing(false);
    }
  }

  async function submit() {
    if (sending || capturing || blocked || !readyToSend(report) || !supabase) return;
    setSending(true);
    setMessage('');
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session || session.user.id !== getAccountId()) return setMessage(SIGN_IN);
      setReceipt(await sendBugReport(report, session.access_token, import.meta.env.VITE_SUPABASE_ANON_KEY ?? '', import.meta.env.BASE_URL));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Couldn’t confirm delivery. Try again.');
    } finally {
      setSending(false);
    }
  }

  async function copyText() {
    try {
      await navigator.clipboard.writeText([report.title, report.description, details].join('\n\n'));
      setMessage('Report text copied. The screenshot stays on this device.');
    } catch {
      setMessage('Clipboard unavailable. Select and copy the text manually.');
    }
  }

  return (
    <AppDialog open onOpenChange={open => { if (!open && !sending) onClose(); }}
      title={receipt === undefined ? 'Report a bug' : receipt ? 'Issue created' : 'Report queued'}
      description={receipt === undefined ? details : 'Thank you for helping improve Dragoriano.'}>
      {receipt !== undefined ? (
        <div className="space-y-4 pb-4 text-sm text-content">
          <CheckCircle2 className="text-primary-500" size={32} />
          {receipt ? <a className="underline" href={'https://github.com/dragoriano/Drago-workout-tracker/issues/' + receipt}
            target="_blank" rel="noreferrer">View issue #{receipt}</a>
            : <p>Your report was received. It will appear in GitHub Issues after processing.</p>}
          <Button className="w-full" onClick={onClose}>Done</Button>
        </div>
      ) : (
        <form onSubmit={event => { event.preventDefault(); void submit(); }} className="space-y-3 pb-4 text-sm text-content">
          <fieldset disabled={sending} className="min-w-0 space-y-3">
            <label className="block font-bold">Short title
              <input required minLength={3} maxLength={100} value={report.title} placeholder="What went wrong?"
                onChange={event => edit({ title: event.target.value })}
                className="liquid-input mt-1 w-full rounded-xl p-3 text-base font-normal" />
            </label>
            <label className="block font-bold">Steps to reproduce
              <textarea required minLength={10} maxLength={3000} value={report.description} rows={3}
                placeholder="What did you do? What happened instead of what you expected? (10+ characters)"
                onChange={event => edit({ description: event.target.value })}
                className="liquid-input mt-1 block w-full resize-y rounded-xl p-3 text-base font-normal" />
            </label>
            <div className="flex items-center gap-3 rounded-2xl border border-content/10 p-2">
              {report.screenshot && !expanded && (
                <button type="button" aria-label="Enlarge screenshot" onClick={() => setExpanded(true)}>
                  <img className="h-24 w-16 rounded-lg object-contain" src={report.screenshot} alt="Screenshot preview" />
                </button>
              )}
              <div className="min-w-0 flex-1">
                <p className="mb-1 font-bold">{capturing ? 'Preparing screenshot…' : report.screenshot ? 'Screenshot attached' : 'Screenshot (optional)'}</p>
                <input hidden type="file" accept="image/jpeg,image/png,image/webp" ref={attachment}
                  onChange={event => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = '';
                    if (file) void chooseImage(file);
                  }} />
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="secondary" disabled={capturing} onClick={() => attachment.current?.click()}>
                    <ImagePlus size={15} />{report.screenshot ? 'Replace' : 'Attach image'}
                  </Button>
                  {report.screenshot && <Button type="button" size="sm" variant="secondary" aria-label="Remove screenshot"
                    onClick={() => { edit({ screenshot: null }); setExpanded(false); }}>
                    <Trash2 size={15} />Remove
                  </Button>}
                </div>
              </div>
            </div>
            {report.screenshot && expanded && (
              <button type="button" aria-label="Shrink screenshot" className="w-full" onClick={() => setExpanded(false)}>
                <img className="mx-auto w-full rounded-xl" src={report.screenshot} alt="Screenshot preview" />
              </button>
            )}
            <p className="text-xs leading-relaxed text-muted">Only the app owner can view your screenshot. It expires after 90 days. Remove personal details from the public text.</p>
            <label className="flex items-start gap-3 rounded-xl bg-content/5 p-3 text-xs font-semibold leading-relaxed">
              <input type="checkbox" required disabled={capturing} checked={report.consent}
                onChange={event => setReport({ ...report, consent: event.target.checked })}
                className="mt-0.5 h-5 w-5 shrink-0 accent-primary-500" />
              I agree to publish the text and app details on GitHub and share any screenshot privately with the app owner.
            </label>
          </fieldset>
          {blocked && <p className="text-xs text-muted">{blocked}</p>}
          {message && <p role="status" className="text-sm font-medium">{message}</p>}
          <div className="flex gap-2">
            <Button type="button" variant="secondary" disabled={sending} onClick={() => void copyText()}><Copy size={16} />Copy text</Button>
            <Button type="submit" className="flex-1" disabled={!!blocked || capturing || sending || !readyToSend(report)}>
              <Send size={16} />{sending ? 'Sending…' : 'Send report'}
            </Button>
          </div>
        </form>
      )}
    </AppDialog>
  );
}
