import { useState } from 'react';
import { Button } from '../../components/ui/Button';
import { describeRestAlert, readLastRestAlert, sendTestAlert } from '../../utils/nativeHardware';

/** Shows why rest alerts fail on this device, because the browser gives no visible error. */
export function RestAlertCheck() {
  const [result, setResult] = useState<string | null>(null);
  const [lastAlert] = useState(readLastRestAlert);

  const test = async () => {
    setResult('Sending…');
    const error = await sendTestAlert();
    setResult(
      error
        ? `The alert failed: ${error}`
        : 'Your browser accepted the alert. If you can’t see it, allow notifications for this app and your browser in the phone’s settings.',
    );
  };

  return (
    <div className="space-y-2 p-4">
      <Button variant="secondary" size="sm" className="w-full" onClick={test}>Send test alert</Button>
      <p role="status" className="text-xs text-muted">{result}</p>
      <p className="text-xs text-muted">
        To see alerts over other apps on Android, open this app’s notification settings on your phone and turn on “Pop on
        screen”. On Samsung it is “Show as pop-up”, and you may first need to turn on “Manage notification categories for
        each app” under Notifications, Advanced settings.
      </p>
      {lastAlert && <p className="text-xs text-muted">Last background rest: {describeRestAlert(lastAlert)}</p>}
    </div>
  );
}
