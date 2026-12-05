import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Shuffle, Sparkles } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { BookCover } from './BookCover';
import { useLibrary } from '@/contexts/LibraryContext';
import type { LibraryBook } from '@/lib/types';
import { pluralise } from '@/lib/format';

/**
 * "What should I read next?" — shuffles through your unread books like a deck of
 * cards, slowing down until one lands face up.
 */

const LINES = ['The shelves have spoken.', 'Tonight’s read.', 'This one has been waiting for you.', 'A fine choice, if we say so ourselves.', 'Fate, lightly shuffled.'];

function pool(books: LibraryBook[]) {
  const want = books.filter((b) => b.status === 'want');
  if (want.length) return { list: want, from: 'Want to Read' };
  const reading = books.filter((b) => b.status === 'reading');
  if (reading.length) return { list: reading, from: 'Currently Reading' };
  return { list: books, from: 'your library' };
}

export function SurpriseDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { books } = useLibrary();
  const { list, from } = useMemo(() => pool(books), [books]);
  const [shown, setShown] = useState<LibraryBook | null>(null);
  const [spinning, setSpinning] = useState(false);
  const [line, setLine] = useState(LINES[0]);
  const [flip, setFlip] = useState(0); // re-keys the card so each change animates
  const timers = useRef<number[]>([]);
  const last = useRef<string | null>(null);

  const clear = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };

  const shuffle = useCallback(() => {
    clear();
    if (!list.length) return;
    const choices = list.length > 1 ? list.filter((b) => b.id !== last.current) : list;
    const pick = choices[Math.floor(Math.random() * choices.length)];
    last.current = pick.id;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || list.length === 1) {
      setShown(pick);
      setSpinning(false);
      setLine(LINES[Math.floor(Math.random() * LINES.length)]);
      setFlip((f) => f + 1);
      return;
    }
    setSpinning(true);
    // Fast at first, then slowing down — like a deck running out of momentum.
    let t = 0;
    const steps = 12;
    for (let i = 0; i < steps; i++) {
      t += 45 + i * i * 2;
      const book = i === steps - 1 ? pick : list[Math.floor(Math.random() * list.length)];
      timers.current.push(
        window.setTimeout(() => {
          setShown(book);
          setFlip((f) => f + 1);
          if (i === steps - 1) {
            setSpinning(false);
            setLine(LINES[Math.floor(Math.random() * LINES.length)]);
          }
        }, t),
      );
    }
  }, [list]);

  useEffect(() => {
    if (open) shuffle();
    else {
      clear();
      setShown(null);
    }
    return clear;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <Modal open={open} onClose={onClose} eyebrow="Surprise me" title="What to read next" size="sm">
      {!list.length ? (
        <p className="serif py-6 text-center text-lg text-muted">Add a few books first, then let the shelves choose.</p>
      ) : (
        <div className="flex flex-col items-center pb-2 text-center">
          <p className="mb-6 text-xs tracking-wide text-faint">
            Picking from {pluralise(list.length, 'book')} in {from}
          </p>
          <div className="relative mb-7 w-40 sm:w-44">
            {/* the rest of the deck, fanned behind */}
            <div className="surprise-deck absolute inset-0 -rotate-6 rounded-[3px] bg-[var(--tile-b)]" aria-hidden />
            <div className="surprise-deck absolute inset-0 rotate-[5deg] rounded-[3px] bg-[var(--tile-a)]" aria-hidden />
            {shown && (
              <div key={flip} className={spinning ? 'surprise-flick' : 'surprise-land'}>
                <BookCover book={shown} eager />
              </div>
            )}
          </div>
          <div className="min-h-[6.5rem]" aria-live="polite">
            {shown && !spinning && (
              <div className="animate-rise">
                <p className="serif mb-1 text-sm text-muted italic">{line}</p>
                <h3 className="display text-2xl leading-tight sm:text-3xl">{shown.title}</h3>
                {shown.author && <p className="serif mt-1 text-base text-ink-soft">{shown.author}</p>}
                {shown.total_pages > 0 && <p className="mt-1 text-xs text-faint">{pluralise(shown.total_pages, 'page')}</p>}
              </div>
            )}
          </div>
          <div className="mt-5 flex w-full flex-col gap-2 sm:flex-row sm:justify-center">
            <Link
              to={shown ? `/read/${shown.id}` : '#'}
              className={`btn btn-primary h-11 px-6 ${!shown || spinning ? 'pointer-events-none opacity-50' : ''}`}
              aria-disabled={!shown || spinning}
              onClick={onClose}
            >
              <BookOpen size={15} /> Start reading
            </Link>
            <button className="btn btn-ghost h-11 px-5" onClick={shuffle} disabled={spinning || list.length < 2}>
              <Shuffle size={15} /> Pick again
            </button>
          </div>
          {shown && !spinning && (
            <Link to={`/books/${shown.id}`} onClick={onClose} className="mt-4 text-xs tracking-wide text-muted underline-offset-4 hover:text-ink hover:underline">
              See details
            </Link>
          )}
        </div>
      )}
    </Modal>
  );
}

/** A small button that opens the picker. */
export function SurpriseButton({ className = 'btn btn-ghost' }: { className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className={className} onClick={() => setOpen(true)}>
        <Sparkles size={15} /> Surprise me
      </button>
      <SurpriseDialog open={open} onClose={() => setOpen(false)} />
    </>
  );
}
