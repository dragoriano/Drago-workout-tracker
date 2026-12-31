import { useState, type ChangeEvent } from 'react';
import { importRecords, readLocalBackup } from '../../storage/localBackup';
import { useAppStore } from '../../store/useAppStore';
import { decodeLocalBackup, encodeLocalBackup, type LocalBackupData } from '../../utils/localBackup';
import type { WeightUnit } from '../../utils/strength';

type Notice = { title: string; message: string };

export function useLocalBackup(unit: WeightUnit, notify: (notice: Notice) => void) {
  const [pending, setPending] = useState<LocalBackupData | null>(null);
  const [busy, setBusy] = useState(false);

  async function exportBackup() {
    if (busy) return;
    setBusy(true);
    try {
      const blob = await encodeLocalBackup(await readLocalBackup());
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `dragoriano-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      try {
        link.click();
      } finally {
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch {
      notify({ title: 'Export failed', message: 'Could not create a complete backup. Your local data is unchanged.' });
    } finally {
      setBusy(false);
    }
  }

  async function selectBackup(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || busy) return;
    setBusy(true);
    try {
      setPending(await decodeLocalBackup(await file.text(), unit));
    } catch (error) {
      notify({
        title: 'Invalid backup',
        message: error instanceof Error && !(error instanceof SyntaxError)
          ? error.message
          : 'Choose a valid Dragoriano backup file. Your data is unchanged.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function confirmImport() {
    if (!pending || busy) return;
    setBusy(true);
    setPending(null);
    try {
      await importRecords(pending);
      await useAppStore.getState().hydrate();
      notify({ title: 'Backup imported', message: 'The backup was merged into this profile. Your workout drafts are unchanged.' });
    } catch (error) {
      notify({
        title: 'Import failed',
        message: error instanceof Error && error.message.startsWith('Import would exceed')
          ? error.message
          : 'No records were imported. Check available device storage and try again.',
      });
    } finally {
      setBusy(false);
    }
  }

  const preview = pending
    ? `${pending.programs.length} programs, ${pending.sessions.length} workouts, ${pending.readinessCheckins.length} check-ins, ${pending.progressPhotos.length} photos and ${pending.formReviews.length} form reviews. Matching records${pending.settings ? ' and settings' : ''} will be overwritten. Other records and workout drafts will stay in place.`
    : '';
  return { busy, preview, exportBackup, selectBackup, confirmImport, cancelImport: () => setPending(null) };
}
