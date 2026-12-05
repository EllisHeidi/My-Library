import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Download, HardDrive, Moon, Monitor, Palette, Sun, Trash2, Upload } from 'lucide-react';
import { useSettings } from '@/contexts/SettingsContext';
import { useLibrary } from '@/contexts/LibraryContext';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { PageHeader } from '@/components/ui/PageHeader';
import { ProgressLine } from '@/components/ui/ProgressLine';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Spinner } from '@/components/ui/Spinner';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { validatePassword } from './auth/ResetPasswordPage';
import { errorMessage, supabase, BUCKETS } from '@/lib/supabase';
import { listOfflineFiles, storageEstimate } from '@/lib/offline';
import { removeFiles } from '@/lib/storage';
import { formatBytes, formatDate } from '@/lib/format';
import type { LibraryLayout, LibrarySort, ReaderTint, ReadingMode, ZoomPreference } from '@/lib/types';

function Section({ id, title, kicker, children }: { id: string; title: string; kicker: string; children: ReactNode }) {
  return (
    <section id={id} className="grid scroll-mt-24 gap-8 border-t border-line py-12 xl:grid-cols-[14rem_1fr] xl:gap-12 2xl:grid-cols-[16rem_1fr] 2xl:gap-16">
      <div>
        <p className="eyebrow mb-2">{kicker}</p>
        <h2 className="display text-3xl">{title}</h2>
      </div>
      <div className="max-w-2xl space-y-9">{children}</div>
    </section>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-8">
      <div>
        <p className="text-sm text-ink">{label}</p>
        {hint && <p className="mt-1 text-xs leading-relaxed text-muted">{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 rounded-[var(--btn-radius)] border transition-colors ${checked ? 'border-wine bg-wine' : 'border-line-strong bg-transparent'}`}
    >
      <span className={`absolute top-0.5 left-0 h-[18px] w-[18px] rounded-[var(--btn-radius)] bg-ink transition-transform duration-300 ${checked ? 'translate-x-[22px] !bg-paper' : 'translate-x-0.5'}`} />
    </button>
  );
}

function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function SettingsPage() {
  useDocumentTitle('Settings');
  const { prefs, setPref } = useSettings();
  const lib = useLibrary();
  const { user } = useAuth();
  const { error, success } = useToast();

  // Password
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [pwBusy, setPwBusy] = useState(false);

  // Data
  const [task, setTask] = useState<{ label: string; fraction: number } | null>(null);
  const restoreInput = useRef<HTMLInputElement>(null);
  const [offline, setOffline] = useState<{ bookId: string; size: number; savedAt: string }[]>([]);
  const [device, setDevice] = useState<{ usage: number; quota: number } | null>(null);
  const [cloud, setCloud] = useState<{ pdfBytes: number; coverBytes: number; orphans: { pdfs: string[]; covers: string[]; bytes: number } } | null>(null);
  const [checking, setChecking] = useState(false);
  const [tidyOpen, setTidyOpen] = useState(false);

  useEffect(() => {
    listOfflineFiles().then(setOffline);
    storageEstimate().then(setDevice);
  }, [lib.offlineIds]);

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const invalid = validatePassword(newPw);
    if (invalid) return error(invalid);
    setPwBusy(true);
    try {
      // Confirm the current password before changing it.
      const { error: e1 } = await supabase.auth.signInWithPassword({ email: user!.email!, password: currentPw });
      if (e1) throw new Error('Your current password is not correct.');
      const { error: e2 } = await supabase.auth.updateUser({ password: newPw });
      if (e2) throw e2;
      setCurrentPw('');
      setNewPw('');
      success('Password changed.');
    } catch (err) {
      error(errorMessage(err));
    } finally {
      setPwBusy(false);
    }
  };

  const runTask = async (fn: (p: (label: string, fraction: number) => void) => Promise<string>) => {
    setTask({ label: 'Starting…', fraction: 0 });
    try {
      const msg = await fn((label, fraction) => setTask({ label, fraction }));
      success(msg);
    } catch (e) {
      error(errorMessage(e));
    } finally {
      setTask(null);
    }
  };

  const checkStorage = async () => {
    if (!user) return;
    setChecking(true);
    try {
      const { findOrphanedFiles } = await import('@/lib/backup');
      const r = await findOrphanedFiles(user.id, lib.books);
      setCloud({
        pdfBytes: r.usage.pdfBytes,
        coverBytes: r.usage.coverBytes,
        orphans: {
          pdfs: r.pdfs.map((f) => f.path),
          covers: r.covers.map((f) => f.path),
          bytes: [...r.pdfs, ...r.covers].reduce((s, f) => s + f.size, 0),
        },
      });
    } catch (e) {
      error(errorMessage(e));
    } finally {
      setChecking(false);
    }
  };

  const libraryBytes = lib.books.reduce((s, b) => s + b.file_size, 0);
  const offlineBytes = offline.reduce((s, f) => s + f.size, 0);

  return (
    <div>
      <PageHeader
        eyebrow="House rules"
        title={<em className="text-wine-ink">Settings</em>}
        actions={
          <nav className="flex flex-wrap gap-2 text-xs">
            {['appearance', 'reading', 'library', 'account', 'offline', 'data'].map((s) => (
              <a key={s} href={`#${s}`} className="chip capitalize">
                {s}
              </a>
            ))}
          </nav>
        }
      />

      <Section id="appearance" kicker="I." title="Appearance">
        <Row label="Theme" hint="Saved to your account and applied on every device.">
          <Segmented
            label="Theme"
            value={prefs.theme}
            onChange={(v) => setPref('theme', v)}
            options={[
              { value: 'blue', label: <><Palette size={12} /> Blue</> },
              { value: 'dark', label: <><Moon size={12} /> Dark</> },
              { value: 'light', label: <><Sun size={12} /> Light</> },
              { value: 'system', label: <><Monitor size={12} /> System</> },
            ]}
          />
        </Row>
      </Section>

      <Section id="reading" kicker="II." title="Reading">
        <Row label="Default layout" hint="Continuous scrolling or one page at a time.">
          <Segmented<ReadingMode>
            label="Reading layout"
            value={prefs.readingMode}
            onChange={(v) => setPref('readingMode', v)}
            options={[
              { value: 'continuous', label: 'Continuous' },
              { value: 'single', label: 'Single page' },
            ]}
          />
        </Row>
        <Row label="Default zoom">
          <select className="field-box !w-auto !py-1.5 text-sm" value={prefs.defaultZoom} onChange={(e) => setPref('defaultZoom', e.target.value as ZoomPreference)}>
            <option value="fit-width">Fit width</option>
            <option value="fit-page">Fit page</option>
            <option value="100">100%</option>
            <option value="125">125%</option>
            <option value="150">150%</option>
          </select>
        </Row>
        <Row label="Page tone" hint="Night inverts pages for reading in the dark; images are tinted too. Auto uses Night in Dark mode.">
          <Segmented<ReaderTint>
            label="Page tone"
            value={prefs.readerTint}
            onChange={(v) => setPref('readerTint', v)}
            options={[
              { value: 'auto', label: 'Auto' },
              { value: 'original', label: 'Original' },
              { value: 'sepia', label: 'Sepia' },
              { value: 'dim', label: 'Night' },
            ]}
          />
        </Row>
        <Row label="Reader interface" hint="Auto matches the app theme.">
          <Segmented
            label="Reader interface"
            value={prefs.readerChrome}
            onChange={(v) => setPref('readerChrome', v)}
            options={[
              { value: 'auto', label: 'Auto' },
              { value: 'dark', label: 'Dark' },
              { value: 'light', label: 'Light' },
            ]}
          />
        </Row>
        <Row label="Remember last reading position" hint="Reopen each book at the page you last read, on any device.">
          <Toggle label="Remember last reading position" checked={prefs.rememberPosition} onChange={(v) => setPref('rememberPosition', v)} />
        </Row>
      </Section>

      <Section id="library" kicker="III." title="Library">
        <Row label="Default layout">
          <Segmented<LibraryLayout>
            label="Library layout"
            value={prefs.libraryLayout}
            onChange={(v) => setPref('libraryLayout', v)}
            options={[
              { value: 'grid', label: 'Grid' },
              { value: 'list', label: 'List' },
              { value: 'shelf', label: 'Shelf' },
            ]}
          />
        </Row>
        <Row label="Default sorting">
          <select className="field-box !w-auto !py-1.5 text-sm" value={prefs.librarySort} onChange={(e) => setPref('librarySort', e.target.value as LibrarySort)}>
            <option value="added">Date added</option>
            <option value="recent">Recently read</option>
            <option value="title">Title A–Z</option>
            <option value="author">Author A–Z</option>
            <option value="colour">Colour (rainbow)</option>
          </select>
        </Row>
        <Row label="Default collection for new uploads" hint="Pre-selected when you add books.">
          <select
            className="field-box !w-auto !py-1.5 text-sm"
            value={prefs.defaultCollectionId ?? ''}
            onChange={(e) => setPref('defaultCollectionId', e.target.value || null)}
          >
            <option value="">None</option>
            {lib.collections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Row>
        <Row label="Show empty collections">
          <Toggle label="Show empty collections" checked={prefs.showEmptyCollections} onChange={(v) => setPref('showEmptyCollections', v)} />
        </Row>
      </Section>

      <Section id="account" kicker="IV." title="Account">
        <Row label="Email" hint="Change it and your profile picture on the profile page.">
          <Link to="/profile" className="text-sm text-muted underline-offset-4 hover:text-ink hover:underline">
            {user?.email}
          </Link>
        </Row>
        <form onSubmit={changePassword} className="space-y-6">
          <p className="text-sm text-ink">Change password</p>
          <div className="grid gap-6 sm:grid-cols-2">
            <label>
              <span className="eyebrow label">Current password</span>
              <input className="field" type="password" autoComplete="current-password" value={currentPw} onChange={(e) => setCurrentPw(e.target.value)} />
            </label>
            <label>
              <span className="eyebrow label">New password</span>
              <input className="field" type="password" autoComplete="new-password" value={newPw} onChange={(e) => setNewPw(e.target.value)} />
            </label>
          </div>
          <button className="btn btn-ghost btn-sm" disabled={pwBusy || !currentPw || !newPw}>
            {pwBusy && <Spinner size={12} />} Update password
          </button>
        </form>
      </Section>

      <Section id="offline" kicker="V." title="On this device">
        <p className="serif text-lg text-muted">
          Books you download are stored privately in this browser and open without a connection. Reading progress made offline syncs when you reconnect.
        </p>
        {device && (
          <div>
            <div className="mb-2 flex justify-between text-xs text-muted">
              <span>Offline books: {formatBytes(offlineBytes)}</span>
              <span>Browser storage used: {formatBytes(device.usage)} of {formatBytes(device.quota)}</span>
            </div>
            <ProgressLine value={device.quota ? (device.usage / device.quota) * 100 : 0} thick />
          </div>
        )}
        {offline.length ? (
          <ul className="border-t border-line">
            {offline.map((f) => {
              const b = lib.byId.get(f.bookId);
              return (
                <li key={f.bookId} className="flex items-center justify-between gap-4 border-b border-line py-3">
                  <div className="min-w-0">
                    <p className="serif truncate">{b?.title ?? 'A removed book'}</p>
                    <p className="text-xs text-faint">
                      {formatBytes(f.size)} · saved {formatDate(f.savedAt, { day: 'numeric', month: 'short' })}
                    </p>
                  </div>
                  <button className="btn btn-quiet btn-icon btn-sm hover:text-danger!" aria-label="Remove offline copy" onClick={() => lib.removeOffline(f.bookId)}>
                    <Trash2 size={14} />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="flex items-center gap-2 text-sm text-faint">
            <HardDrive size={14} /> No books downloaded yet — use “Download for offline” on any book’s page.
          </p>
        )}
      </Section>

      <Section id="data" kicker="VI." title="Your data">
        {task && (
          <div className="border border-line-strong bg-surface p-5">
            <p className="mb-3 flex items-center gap-2 text-sm">
              <Spinner size={13} /> {task.label}
            </p>
            <ProgressLine value={task.fraction * 100} thick />
          </div>
        )}
        <Row label="Export library metadata" hint="Books, collections, progress, bookmarks, notes and history as a JSON file. Small and quick.">
          <button
            className="btn btn-ghost btn-sm"
            disabled={!!task}
            onClick={() =>
              runTask(async () => {
                const { exportMetadata } = await import('@/lib/backup');
                const n = await exportMetadata();
                return `Exported metadata for ${n} books.`;
              })
            }
          >
            <Download size={13} /> Export JSON
          </button>
        </Row>
        <Row label="Complete backup" hint={`Everything above plus every PDF and cover in one ZIP (about ${formatBytes(libraryBytes)}). Best on a desktop.`}>
          <button
            className="btn btn-ghost btn-sm"
            disabled={!!task || !lib.books.length}
            onClick={() =>
              runTask(async (p) => {
                const { exportFull } = await import('@/lib/backup');
                const n = await exportFull(p);
                return `Backup of ${n} books downloaded.`;
              })
            }
          >
            <Download size={13} /> Download ZIP
          </button>
        </Row>
        <Row label="Restore from a backup" hint="Merges a JSON or ZIP backup into this library. Nothing is deleted; existing books are matched, missing ones are re-created from a ZIP.">
          <>
            <button className="btn btn-ghost btn-sm" disabled={!!task} onClick={() => restoreInput.current?.click()}>
              <Upload size={13} /> Restore…
            </button>
            <input
              ref={restoreInput}
              type="file"
              accept=".json,.zip,application/json,application/zip"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                runTask(async (p) => {
                  const { restoreBackup } = await import('@/lib/backup');
                  const s = await restoreBackup(f, p);
                  await lib.refresh();
                  return `Restored: ${s.booksCreated} books added, ${s.booksMatched} matched${s.booksSkipped ? `, ${s.booksSkipped} skipped (no PDF in backup)` : ''}; ${s.notes} notes, ${s.bookmarks} bookmarks.`;
                });
              }}
            />
          </>
        </Row>

        <div className="border-t border-line pt-8">
          <Row label="Cloud storage" hint="What your library occupies in Supabase Storage.">
            <button className="btn btn-ghost btn-sm" onClick={checkStorage} disabled={checking}>
              {checking && <Spinner size={12} />} {cloud ? 'Recheck' : 'Check usage'}
            </button>
          </Row>
          <div className="mt-6 grid grid-cols-3 border-t border-l border-line">
            {[
              ['Books', lib.books.length.toLocaleString('en-GB')],
              ['PDFs', formatBytes(cloud?.pdfBytes ?? libraryBytes)],
              ['Covers', cloud ? formatBytes(cloud.coverBytes) : '—'],
            ].map(([k, v]) => (
              <div key={k} className="border-r border-b border-line p-4">
                <p className="numeral text-2xl">{v}</p>
                <p className="eyebrow mt-1 !text-[11.5px]">{k}</p>
              </div>
            ))}
          </div>
          {cloud && (
            <p className="mt-4 text-xs text-muted">
              {cloud.orphans.pdfs.length + cloud.orphans.covers.length === 0 ? (
                'Storage and database are in sync — no stray files.'
              ) : (
                <>
                  {cloud.orphans.pdfs.length + cloud.orphans.covers.length} stray files ({formatBytes(cloud.orphans.bytes)}) are not attached to any book.{' '}
                  <button className="text-ink underline underline-offset-4" onClick={() => setTidyOpen(true)}>
                    Remove them
                  </button>
                </>
              )}
            </p>
          )}
        </div>
      </Section>

      <ConfirmDialog
        open={tidyOpen}
        danger
        title="Remove stray files?"
        confirmLabel="Remove"
        body="These files were left behind by interrupted uploads or replacements and are not used by any book. They will be permanently deleted."
        onClose={() => setTidyOpen(false)}
        onConfirm={async () => {
          if (!cloud) return;
          try {
            await removeFiles(BUCKETS.books, cloud.orphans.pdfs);
            await removeFiles(BUCKETS.covers, cloud.orphans.covers);
            success('Storage tidied.');
            await checkStorage();
          } catch (e) {
            error(errorMessage(e));
          }
        }}
      />
    </div>
  );
}
