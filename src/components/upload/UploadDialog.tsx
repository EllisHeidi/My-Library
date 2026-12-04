import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Check, ChevronDown, Heart, ImagePlus, RotateCcw, Trash2, Upload, X } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Spinner } from '../ui/Spinner';
import { ProgressLine } from '../ui/ProgressLine';
import { CollectionPicker } from '../books/CollectionPicker';
import { TypographicCover } from '../books/BookCover';
import { useUploads, type UploadItem } from '@/contexts/UploadContext';
import { useToast } from '@/contexts/ToastContext';
import { formatBytes } from '@/lib/format';
import { normaliseCoverImage, validateImageFile } from '@/lib/images';
import { MAX_UPLOAD_MB } from '@/lib/supabase';

const STAGE_TEXT: Record<UploadItem['stage'], string> = {
  analysing: 'Reading file…',
  ready: 'Ready to add',
  queued: 'Waiting…',
  uploading: 'Uploading',
  saving: 'Shelving…',
  done: 'Added to your library',
  error: 'Upload failed',
  cancelled: 'Cancelled',
  invalid: 'Cannot be added',
};

function UploadRow({ item }: { item: UploadItem }) {
  const { updateMeta, setCustomCover, start, cancel, retry, remove } = useUploads();
  const { error } = useToast();
  const [open, setOpen] = useState(false);
  const coverInput = useRef<HTMLInputElement>(null);
  const editable = item.stage === 'ready' || item.stage === 'analysing' || item.stage === 'error' || item.stage === 'cancelled';
  const busy = item.stage === 'uploading' || item.stage === 'saving' || item.stage === 'queued';

  return (
    <li className="border-b border-line py-5 last:border-0">
      <div className="grid grid-cols-[3.25rem_1fr] gap-4 sm:grid-cols-[3.75rem_1fr_auto] sm:gap-5">
        <div className="cover aspect-[2/3] w-full [container-type:inline-size]">
          {item.coverPreview ? (
            <img src={item.coverPreview} alt="" className="absolute inset-0 h-full w-full object-cover" />
          ) : (
            <TypographicCover title={item.meta.title} author={null} compact />
          )}
        </div>

        <div className="min-w-0">
          {editable ? (
            <input
              className="field serif !py-1 !text-lg"
              value={item.meta.title}
              onChange={(e) => updateMeta(item.id, { title: e.target.value })}
              aria-label="Title"
              maxLength={500}
            />
          ) : (
            <p className="serif truncate text-lg">{item.meta.title}</p>
          )}
          {editable ? (
            <input
              className="field !py-1 text-sm"
              placeholder="Author"
              value={item.meta.author}
              onChange={(e) => updateMeta(item.id, { author: e.target.value })}
              aria-label="Author"
              maxLength={300}
            />
          ) : (
            <p className="truncate text-sm text-muted">{item.meta.author || 'Unknown author'}</p>
          )}
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-faint">
            <span className="max-w-[14rem] truncate">{item.file.name}</span>
            <span>{formatBytes(item.file.size)}</span>
            {item.totalPages > 0 && <span>{item.totalPages} pages</span>}
          </p>

          <div className="mt-3">
            {busy && (
              <div className="flex items-center gap-3">
                <ProgressLine value={item.progress * 100} thick />
                <span className="numeral w-10 text-right text-xs text-muted">{Math.round(item.progress * 100)}%</span>
              </div>
            )}
            <p
              className={`mt-1.5 flex items-center gap-1.5 text-xs ${
                item.stage === 'error' || item.stage === 'invalid' ? 'text-danger' : item.stage === 'done' ? 'text-success' : 'text-muted'
              }`}
            >
              {item.stage === 'analysing' && <Spinner size={11} />}
              {item.stage === 'done' && <Check size={12} />}
              {(item.stage === 'error' || item.stage === 'invalid') && <AlertCircle size={12} />}
              {item.error || STAGE_TEXT[item.stage]}
              {item.stage === 'done' && (
                <Link to={`/books/${item.id}`} className="ml-2 text-ink underline underline-offset-4">
                  View
                </Link>
              )}
            </p>
          </div>
        </div>

        <div className="col-span-2 flex items-start justify-end gap-1 sm:col-span-1">
          {editable && item.stage !== 'analysing' && (
            <button className="btn btn-quiet btn-sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
              Details <ChevronDown size={13} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
            </button>
          )}
          {item.stage === 'ready' && (
            <button className="btn btn-ghost btn-sm" onClick={() => start(item.id)}>
              Add
            </button>
          )}
          {(item.stage === 'error' || item.stage === 'cancelled') && (
            <button className="btn btn-ghost btn-sm" onClick={() => retry(item.id)}>
              <RotateCcw size={13} /> Retry
            </button>
          )}
          {busy && item.stage !== 'saving' && (
            <button className="btn btn-quiet btn-sm" onClick={() => cancel(item.id)}>
              <X size={13} /> Cancel
            </button>
          )}
          {!busy && (
            <button className="btn btn-quiet btn-icon btn-sm" aria-label="Remove from list" onClick={() => remove(item.id)}>
              <Trash2 size={14} strokeWidth={1.5} />
            </button>
          )}
        </div>
      </div>

      {open && editable && (
        <div className="mt-5 grid animate-rise gap-6 border-l border-line-strong pl-5 sm:ml-[4.75rem]">
          <label>
            <span className="eyebrow label">Description</span>
            <textarea
              className="field-box min-h-24 resize-y"
              value={item.meta.description}
              maxLength={10000}
              onChange={(e) => updateMeta(item.id, { description: e.target.value })}
            />
          </label>
          <div className="grid grid-cols-2 gap-6">
            <label>
              <span className="eyebrow label">ISBN</span>
              <input
                className="field"
                value={item.meta.isbn}
                maxLength={17}
                placeholder="Optional"
                onChange={(e) => updateMeta(item.id, { isbn: e.target.value.replace(/[^0-9Xx\- ]/g, '') })}
              />
            </label>
            <label>
              <span className="eyebrow label">Year published</span>
              <input
                className="field"
                inputMode="numeric"
                value={item.meta.publishedYear}
                placeholder="Optional"
                onChange={(e) => updateMeta(item.id, { publishedYear: e.target.value.replace(/\D/g, '').slice(0, 4) })}
              />
            </label>
          </div>
          <div>
            <span className="eyebrow label mb-3">Collections</span>
            <CollectionPicker value={item.meta.collectionIds} onChange={(ids) => updateMeta(item.id, { collectionIds: ids })} />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              className="chip"
              aria-pressed={item.meta.favourite}
              onClick={() => updateMeta(item.id, { favourite: !item.meta.favourite })}
            >
              <Heart size={12} fill={item.meta.favourite ? 'currentColor' : 'none'} /> Favourite
            </button>
            <button type="button" className="chip" onClick={() => coverInput.current?.click()}>
              <ImagePlus size={12} /> {item.customCover ? 'Change cover' : 'Upload custom cover'}
            </button>
            {item.customCover && (
              <button type="button" className="chip" onClick={() => setCustomCover(item.id, null)}>
                Use first page
              </button>
            )}
            <input
              ref={coverInput}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                const invalid = await validateImageFile(f, 15);
                if (invalid) return error(invalid);
                try {
                  setCustomCover(item.id, await normaliseCoverImage(f));
                } catch {
                  error('That image could not be read.');
                }
              }}
            />
          </div>
        </div>
      )}
    </li>
  );
}

export function UploadDialog() {
  const { items, dialogOpen, closeDialog, addFiles, startAll, clearFinished } = useUploads();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const readyCount = items.filter((i) => i.stage === 'ready').length;
  const analysing = items.some((i) => i.stage === 'analysing');
  const finished = items.filter((i) => ['done', 'invalid', 'cancelled'].includes(i.stage)).length;

  return (
    <Modal
      open={dialogOpen}
      onClose={closeDialog}
      eyebrow="Acquisitions"
      title={
        <>
          Add to the <em>collection</em>
        </>
      }
      size="lg"
      footer={
        items.length > 0 && (
          <>
            {finished > 0 && (
              <button className="btn btn-quiet mr-auto" onClick={clearFinished}>
                Clear finished
              </button>
            )}
            <button className="btn btn-quiet" onClick={closeDialog}>
              {readyCount ? 'Later' : 'Close'}
            </button>
            <button className="btn btn-primary" disabled={!readyCount} onClick={startAll}>
              {analysing && <Spinner size={13} />}
              Add {readyCount > 1 ? `all ${readyCount}` : readyCount === 1 ? 'book' : ''} to library
            </button>
          </>
        )
      }
    >
      <div
        data-dropzone
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
        }}
        className={`flex flex-col items-center justify-center border border-dashed px-6 text-center transition-colors duration-300 ${
          items.length ? 'py-8' : 'py-16'
        } ${over ? 'border-rust-ink bg-rust/5' : 'border-line-strong'}`}
      >
        <Upload size={20} strokeWidth={1.2} className="mb-4 text-muted" />
        <p className="display text-3xl">
          Drop your PDFs <em className="text-wine-ink">here</em>
        </p>
        <p className="mt-3 text-sm text-muted">
          or{' '}
          <button className="text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink" onClick={() => input.current?.click()}>
            browse this device
          </button>{' '}
          · PDF only · up to {MAX_UPLOAD_MB} MB each
        </p>
        <input
          ref={input}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files?.length) addFiles(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      {items.length > 0 && (
        <>
          <p className="eyebrow mt-8 mb-1">
            {items.length} {items.length === 1 ? 'file' : 'files'} · title, author and cover are read from each PDF — edit anything before adding
          </p>
          <ul>{items.map((item) => <UploadRow key={item.id} item={item} />)}</ul>
        </>
      )}
    </Modal>
  );
}
