import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { getDatabaseName } from '../../storage/accountScope';
import { importRecords, readLocalBackup } from '../../storage/localBackup';
import { useAppStore } from '../../store/useAppStore';
import { decodeLocalBackup, describeLocalBackup, encodeLocalBackup, type LocalBackupData } from '../../utils/localBackup';
import type { WeightUnit } from '../../utils/strength';

type Notice = { title: string; message: string };

export function useLocalBackup(unit: WeightUnit, notify: (notice: Notice) => void) {
  const [pending, setPending] = useState<{ data: LocalBackupData; profile: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  function beginOperation() {
    if (!mounted.current || working.current) return false;
    working.current = true;
    setBusy(true);
    return true;
  }

  function endOperation() {
    working.current = false;
    if (mounted.current) setBusy(false);
  }

  async function exportBackup() {
    if (!beginOperation()) return;
    try {
      const profile = getDatabaseName();
      const blob = await encodeLocalBackup(await readLocalBackup(profile));
      if (!mounted.current || getDatabaseName() !== profile) return;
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
      if (mounted.current) {
        notify({ title: 'Export failed', message: 'Could not create a complete backup. Your local data is unchanged.' });
      }
    } finally {
      endOperation();
    }
  }

  async function selectBackup(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !beginOperation()) return;
    setPending(null);
    try {
      const profile = getDatabaseName();
      const data = await decodeLocalBackup(await file.text(), unit);
      if (mounted.current && getDatabaseName() === profile) setPending({ data, profile });
    } catch (error) {
      if (mounted.current) {
        notify({
          title: 'Invalid backup',
          message: error instanceof Error && !(error instanceof SyntaxError)
            ? error.message
            : 'Choose a valid Dragoriano backup file. Your data is unchanged.',
        });
      }
    } finally {
      endOperation();
    }
  }

  async function confirmImport() {
    if (!pending || !beginOperation()) return;
    setPending(null);
    try {
      await importRecords(pending.data, pending.profile);
      if (mounted.current) {
        await useAppStore.getState().hydrate().catch(() => undefined);
        if (mounted.current) {
          notify({ title: 'Backup imported', message: 'The backup was merged into this profile. Your workout drafts are unchanged.' });
        }
      }
    } catch (error) {
      if (mounted.current) {
        const message = error instanceof Error &&
          (error.message.startsWith('Import would exceed') || error.message.startsWith('The workout profile changed'))
          ? error.message
          : 'No records were imported. Check available device storage and try again.';
        notify({ title: 'Import failed', message });
      }
    } finally {
      endOperation();
    }
  }

  const preview = pending ? describeLocalBackup(pending.data) : '';
  return { busy, preview, exportBackup, selectBackup, confirmImport, cancelImport: () => setPending(null) };
}
