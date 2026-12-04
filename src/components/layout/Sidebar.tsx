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
        `nav-item group relative flex h-9 items-center gap-3.5 pr-3 pl-5 text-[13px] tracking-[0.01em] transition-colors duration-300 ${
          isActive ? 'text-ink' : 'text-muted hover:text-ink'
        }`
      }
    >
      {({ isActive }) => (
        <>
          <span
            className={`nav-indicator absolute top-1/2 left-0 h-4 w-[2px] -translate-y-1/2 bg-wine-ink transition-all duration-500 ease-[var(--ease-editorial)] ${
              isActive ? 'scale-y-100 opacity-100' : 'scale-y-0 opacity-0'
            }`}
          />
          <Icon size={17} strokeWidth={isActive ? 1.8 : 1.4} className="shrink-0" />
          <span className={`flex-1 transition-transform duration-300 ${isActive ? '' : 'group-hover:translate-x-0.5'}`}>
            {isActive ? <span className="serif text-[15px] italic">{item.label}</span> : item.label}
          </span>
          {item.count !== undefined && item.count > 0 && <span className="numeral text-[12.5px] text-faint">{item.count}</span>}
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
    { to: '/statistics', label: 'Statistics', icon: BarChart3 },
  ];
  const account: Item[] = [
    { to: '/settings', label: 'Settings', icon: Settings },
    { to: '/profile', label: profile?.username ? `Profile · ${profile.username}` : 'Profile', icon: UserRound },
  ];

  return (
    <nav className="flex h-full flex-col overflow-y-auto overscroll-contain" aria-label="Main">
      <div className="sidebar-head sidebar-brand px-5 pt-8 pb-7">
        <NavLink to="/" onClick={onNavigate} aria-label="The Reading Room — home" className="sidebar-brand">
          <BookOpen size={40} strokeWidth={1} className="sidebar-brand-icon only-blue mb-2" aria-hidden />
          <Wordmark />
        </NavLink>
        <p className="sidebar-tagline not-blue mt-3 text-[11.5px] tracking-[0.2em] text-faint uppercase">A private library</p>
        <span className="only-blue block-blue mt-6 h-px w-full bg-line" />
      </div>

      <div className="sidebar-add px-5 pb-6">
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

      <div className="sidebar-nav pb-6">
        <p className="sidebar-label not-blue eyebrow mb-2 px-5 !text-[11.5px] !text-faint">Read</p>
        <div className="sidebar-group mb-7 [[data-theme=blue]_&]:mb-1">{read.map((i) => <NavItem key={i.to} item={i} onNavigate={onNavigate} />)}</div>
        <p className="sidebar-label not-blue eyebrow mb-2 px-5 !text-[11.5px] !text-faint">Curate</p>
        <div>{curate.map((i) => <NavItem key={i.to} item={i} onNavigate={onNavigate} />)}</div>
      </div>

      <div className="sidebar-foot relative border-t border-line pt-3 pb-5 safe-bottom [[data-theme=blue]_&]:pb-24">
        <Landscape />
        {!online && (
          <p className="mb-2 flex items-center gap-2 px-5 text-[12.5px] text-rust-ink">
            <WifiOff size={12} /> Offline — reading from this device
          </p>
        )}
        {account.map((i) => <NavItem key={i.to} item={i} onNavigate={onNavigate} />)}
        <button
          onClick={async () => {
            await signOut();
            navigate('/login', { replace: true });
          }}
          className="nav-item group relative flex h-9 w-full items-center gap-3.5 pl-5 text-[13px] text-muted transition-colors hover:text-ink"
        >
          <LogOut size={17} strokeWidth={1.4} />
          <span className="transition-transform duration-300 group-hover:translate-x-0.5">Log out</span>
        </button>
      </div>
    </nav>
  );
}

/** Line drawing of hills and pines at the foot of the Blue sidebar. */
function Landscape() {
  const pines = [
    [22, 100, 26],
    [34, 102, 20],
    [46, 101, 32],
    [58, 103, 18],
    [212, 70, 16],
    [222, 69, 12],
  ];
  return (
    <svg
      className="sidebar-landscape only-blue pointer-events-none absolute right-0 bottom-0 left-0 w-full opacity-40"
      viewBox="0 0 264 120"
      fill="none"
      stroke="currentColor"
      strokeWidth="0.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M0 96 C30 88 52 78 80 82 S130 96 160 86 S214 60 240 66 S258 74 264 72" />
      <path d="M120 92 C150 80 170 62 196 54 C214 48 232 50 264 58" opacity=".7" />
      <path d="M0 108 C40 100 80 104 120 100 S200 92 264 98" opacity=".8" />
      <path d="M0 116 C60 112 140 114 264 110" opacity=".6" />
      {pines.map(([x, base, h], i) => (
        <g key={i}>
          <path d={`M${x} ${base} V${base - h}`} />
          {Array.from({ length: Math.round(h / 4) }, (_, j) => {
            const y = base - h + 3 + j * 4;
            const w = 1.5 + j * 1.1;
            return <path key={j} d={`M${x - w} ${y + 2} L${x} ${y} L${x + w} ${y + 2}`} />;
          })}
        </g>
      ))}
      <path d="M96 36 c2 -2 4 -2 6 0 c2 -2 4 -2 6 0" opacity=".6" />
      <path d="M116 28 c1.5 -1.5 3 -1.5 4.5 0 c1.5 -1.5 3 -1.5 4.5 0" opacity=".5" />
    </svg>
  );
}
