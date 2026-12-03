import { NavLink, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  BookMarked,
  BookOpen,
  CheckCheck,
  Heart,
  Home,
  Library,
  LogOut,
  NotebookPen,
  Plus,
  Settings,
  Bookmark,
  UserRound,
  WifiOff,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useLibrary } from '@/contexts/LibraryContext';
import { useUploads } from '@/contexts/UploadContext';
import { useOnline } from '@/hooks/useOnline';
import { Wordmark } from './Wordmark';

interface Item {
  to: string;
  label: string;
  icon: LucideIcon;
  count?: number;
  end?: boolean;
}

function NavItem({ item, onNavigate }: { item: Item; onNavigate?: () => void }) {
  const Icon = item.icon;
  return (
    <NavLink
      to={item.to}
      end={item.end}
      onClick={onNavigate}
      className={({ isActive }) =>
        `group relative flex h-9 items-center gap-3.5 pr-2 pl-5 text-[13px] tracking-[0.01em] transition-colors duration-300 ${
          isActive ? 'text-ink' : 'text-muted hover:text-ink'
        }`
      }
    >
      {({ isActive }) => (
        <>
          <span
            className={`absolute top-1/2 left-0 h-4 w-[2px] -translate-y-1/2 bg-wine-ink transition-all duration-500 ease-[var(--ease-editorial)] ${
              isActive ? 'scale-y-100 opacity-100' : 'scale-y-0 opacity-0'
            }`}
          />
          <Icon size={15} strokeWidth={isActive ? 1.8 : 1.4} className="shrink-0" />
          <span className={`flex-1 transition-transform duration-300 ${isActive ? '' : 'group-hover:translate-x-0.5'}`}>
            {isActive ? <span className="serif text-[15px] italic">{item.label}</span> : item.label}
          </span>
          {item.count !== undefined && item.count > 0 && <span className="numeral text-[11px] text-faint">{item.count}</span>}
        </>
      )}
    </NavLink>
  );
}

export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { books, collections } = useLibrary();
  const { signOut, profile } = useAuth();
  const { openDialog, activeCount } = useUploads();
  const online = useOnline();
  const navigate = useNavigate();

  const count = (s: string) => books.filter((b) => b.status === s).length;
  const read: Item[] = [
    { to: '/', label: 'Home', icon: Home, end: true },
    { to: '/library', label: 'My Library', icon: Library, count: books.length },
    { to: '/reading', label: 'Currently Reading', icon: BookOpen, count: count('reading') },
    { to: '/want-to-read', label: 'Want to Read', icon: Bookmark, count: count('want') },
    { to: '/finished', label: 'Finished', icon: CheckCheck, count: count('finished') },
    { to: '/favourites', label: 'Favourites', icon: Heart, count: books.filter((b) => b.favourite).length },
  ];
  const curate: Item[] = [
    { to: '/collections', label: 'Collections', icon: BookMarked, count: collections.length },
    { to: '/journal', label: 'Reading Journal', icon: NotebookPen },
    { to: '/statistics', label: 'Statistics', icon: BarChart3 },
  ];
  const account: Item[] = [
    { to: '/settings', label: 'Settings', icon: Settings },
    { to: '/profile', label: profile?.username ? `Profile · ${profile.username}` : 'Profile', icon: UserRound },
  ];

  return (
    <nav className="flex h-full flex-col" aria-label="Main">
      <div className="px-5 pt-8 pb-8">
        <NavLink to="/" onClick={onNavigate} aria-label="The Reading Room — home">
          <Wordmark />
        </NavLink>
        <p className="mt-3 text-[10px] tracking-[0.2em] text-faint uppercase">A private library</p>
      </div>

      <div className="px-5 pb-6">
        <button
          className="btn btn-ghost w-full justify-between"
          onClick={() => {
            openDialog();
            onNavigate?.();
          }}
        >
          <span>{activeCount ? `Uploading ${activeCount}…` : 'Add books'}</span>
          <Plus size={15} strokeWidth={1.5} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto pb-6">
        <p className="eyebrow mb-2 px-5 !text-[10px] !text-faint">Read</p>
        <div className="mb-7">{read.map((i) => <NavItem key={i.to} item={i} onNavigate={onNavigate} />)}</div>
        <p className="eyebrow mb-2 px-5 !text-[10px] !text-faint">Curate</p>
        <div>{curate.map((i) => <NavItem key={i.to} item={i} onNavigate={onNavigate} />)}</div>
      </div>

      <div className="border-t border-line pt-3 pb-5 safe-bottom">
        {!online && (
          <p className="mb-2 flex items-center gap-2 px-5 text-[11px] text-rust-ink">
            <WifiOff size={12} /> Offline — reading from this device
          </p>
        )}
        {account.map((i) => <NavItem key={i.to} item={i} onNavigate={onNavigate} />)}
        <button
          onClick={async () => {
            await signOut();
            navigate('/login', { replace: true });
          }}
          className="group flex h-9 w-full items-center gap-3.5 pl-5 text-[13px] text-muted transition-colors hover:text-ink"
        >
          <LogOut size={15} strokeWidth={1.4} />
          <span className="transition-transform duration-300 group-hover:translate-x-0.5">Log out</span>
        </button>
      </div>
    </nav>
  );
}
