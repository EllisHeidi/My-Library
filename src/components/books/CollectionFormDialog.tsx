import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Modal } from '../ui/Modal';
import { Spinner } from '../ui/Spinner';
import { useLibrary } from '@/contexts/LibraryContext';
import { useToast } from '@/contexts/ToastContext';
import { errorMessage } from '@/lib/supabase';
import type { Collection } from '@/lib/types';

/** Create a collection, or edit one when `collection` is given. */
export function CollectionFormDialog({ open, onClose, collection }: { open: boolean; onClose: () => void; collection?: Collection }) {
  const { createCollection, updateCollection } = useLibrary();
  const { error, success } = useToast();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setName(collection?.name ?? '');
      setDescription(collection?.description ?? '');
    }
  }, [open, collection]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return error('Please give the collection a name.');
    setBusy(true);
    try {
      if (collection) {
        await updateCollection(collection.id, { name: name.trim(), description: description.trim() || null });
        success('Collection updated.');
        onClose();
      } else {
        const c = await createCollection(name, description);
        onClose();
        navigate(`/collections/${c.id}`);
      }
    } catch (err) {
      error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} eyebrow={collection ? 'Edit shelf' : 'A new shelf'} title={collection ? collection.name : 'New collection'} size="sm">
      <form onSubmit={submit} className="space-y-8">
        <label className="block">
          <span className="eyebrow label">Name</span>
          <input className="field serif !text-xl" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="e.g. German Learning" />
        </label>
        <label className="block">
          <span className="eyebrow label">Description</span>
          <textarea className="field-box min-h-24" value={description} maxLength={2000} onChange={(e) => setDescription(e.target.value)} placeholder="Optional" />
        </label>
        <div className="flex justify-end gap-3">
          <button type="button" className="btn btn-quiet" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={busy}>
            {busy && <Spinner size={14} />} {collection ? 'Save' : 'Create'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
