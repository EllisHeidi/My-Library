import { useState } from 'react';
import { Check, Plus } from 'lucide-react';
import { useLibrary } from '@/contexts/LibraryContext';
import { useToast } from '@/contexts/ToastContext';
import { errorMessage } from '@/lib/supabase';

/** Toggle membership of any number of collections, or create one inline. */
export function CollectionPicker({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) {
  const { collections, createCollection } = useLibrary();
  const { error } = useToast();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);

  const create = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      const c = await createCollection(name);
      onChange([...value, c.id]);
      setName('');
      setAdding(false);
    } catch (e) {
      error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap gap-2">
      {collections.map((c) => {
        const on = value.includes(c.id);
        return (
          <button type="button" key={c.id} className="chip" aria-pressed={on} onClick={() => toggle(c.id)}>
            {on && <Check size={12} />}
            {c.name}
          </button>
        );
      })}
      {adding ? (
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            create();
          }}
        >
          <input
            autoFocus
            className="field !w-44 !py-1 text-sm"
            placeholder="Collection name"
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), setAdding(false))}
          />
          <button className="btn btn-ghost btn-sm" disabled={busy || !name.trim()}>
            Create
          </button>
        </form>
      ) : (
        <button type="button" className="chip border-dashed" onClick={() => setAdding(true)}>
          <Plus size={12} /> New collection
        </button>
      )}
    </div>
  );
}
