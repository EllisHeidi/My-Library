import { useEffect, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Menu, Plus, X } from 'lucide-react';
import { Sidebar } from './Sidebar';
import { Wordmark } from './Wordmark';
import { UploadDialog } from '../upload/UploadDialog';
import { useUploads } from '@/contexts/UploadContext';
import { useLibrary } from '@/contexts/LibraryContext';
import { useOnline } from '@/hooks/useOnline';

export function AppLayout() {
  const [drawer, setDrawer] = useState(false);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const { openDialog } = useUploads();
  const { stale } = useLibrary();
  const online = useOnline();
  const location = useLocation();

  useEffect(() => {
    setDrawer(false);
  }, [location.pathname]);
  // Marks the library pages (not the reader) so tablets in landscape can zoom them out.
  useEffect(() => {
    document.documentElement.classList.add('app-shell');
    return () => document.documentElement.classList.remove('app-shell');
  }, []);
  // Block body matters: scrollTo returns a Promise in current Chrome, which React would treat as a cleanup.
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [location.pathname]);

  // Drop PDFs anywhere in the room to add them.
  useEffect(() => {
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      dragDepth.current++;
      setDragging(true);
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (!dragDepth.current) setDragging(false);
    };
    const over = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current = 0;
      setDragging(false);
      // The upload dialog has its own drop zone; avoid adding twice.
      if ((e.target as HTMLElement)?.closest?.('[data-dropzone]')) return;
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length) openDialog(files);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, [openDialog]);

  return (
    <div className="min-h-dvh lg:pl-[240px] xl:pl-[264px]">
      {/* Desktop sidebar */}
      <aside className="sidebar-panel fixed inset-y-0 left-0 z-40 hidden w-[240px] overflow-hidden xl:w-[264px] border-r border-line bg-[var(--sidebar-bg)] lg:block">
        <Sidebar />
      </aside>

      {/* Mobile top bar */}
      <div className="sticky top-0 z-40 border-b border-line bg-canvas/90 backdrop-blur-md safe-top lg:hidden">
        <div className="flex h-16 items-center justify-between px-4">
          <button className="btn btn-quiet btn-icon -ml-2" aria-label="Open menu" onClick={() => setDrawer(true)}>
            <Menu size={20} strokeWidth={1.4} />
          </button>
          <Wordmark size="sm" />
          <button className="btn btn-quiet btn-icon -mr-2" aria-label="Add books" onClick={() => openDialog()}>
            <Plus size={20} strokeWidth={1.4} />
          </button>
        </div>
      </div>

      {/* Mobile drawer */}
      <div className={`fixed inset-0 z-[70] lg:hidden ${drawer ? '' : 'pointer-events-none'}`} aria-hidden={!drawer}>
        <div
          className={`absolute inset-0 bg-black/60 transition-opacity duration-300 ${drawer ? 'opacity-100' : 'opacity-0'}`}
          onClick={() => setDrawer(false)}
        />
        <aside
          className={`sidebar-panel absolute inset-y-0 left-0 w-[84%] max-w-[300px] overflow-hidden border-r border-line bg-[var(--sidebar-bg)] safe-top transition-transform duration-500 ease-[var(--ease-editorial)] ${
            drawer ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          <button className="btn btn-quiet btn-icon absolute top-6 right-3 z-10" aria-label="Close menu" onClick={() => setDrawer(false)}>
            <X size={18} />
          </button>
          {drawer && <Sidebar onNavigate={() => setDrawer(false)} />}
        </aside>
      </div>

      {(!online || stale) && (
        <div className="border-b border-line bg-surface px-6 py-2 text-center text-xs text-muted">
          {online
            ? 'Showing your last saved library — some changes may not be visible yet.'
            : 'You are offline. Downloaded books can still be read; progress will sync when you reconnect.'}
        </div>
      )}

      <main className="mx-auto w-full max-w-[1480px] px-5 pt-10 pb-24 sm:px-8 lg:px-10 lg:pt-12 xl:px-14 xl:pt-16">
        <Outlet />
      </main>

      <UploadDialog />

      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-[95] flex animate-fade items-center justify-center bg-canvas/85 backdrop-blur-sm">
          <div className="border border-dashed border-rust-ink px-16 py-14 text-center">
            <p className="eyebrow mb-3">Release to add</p>
            <p className="display text-5xl italic">Shelve these books</p>
          </div>
        </div>
      )}
    </div>
  );
}
