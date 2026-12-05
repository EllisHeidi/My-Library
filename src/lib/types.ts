export interface Profile {
  id: string;
  username: string | null;
  email: string | null;
  avatar_url: string | null;
  preferences: Partial<Preferences>;
  created_at: string;
  updated_at: string;
}

export interface Book {
  id: string;
  user_id: string;
  title: string;
  author: string | null;
  description: string | null;
  /** Storage path inside the private `covers` bucket (never a public URL). */
  cover_url: string | null;
  pdf_storage_path: string;
  file_size: number;
  total_pages: number;
  isbn: string | null;
  published_year: number | null;
  favourite: boolean;
  created_at: string;
  updated_at: string;
}

export interface ReadingProgress {
  id: string;
  user_id: string;
  book_id: string;
  current_page: number;
  progress_percentage: number;
  last_read_at: string;
  completed: boolean;
  completed_at: string | null;
  updated_at: string;
}

export interface Collection {
  id: string;
  user_id: string;
  name: string;
  description: string | null;
  created_at: string;
  updated_at: string;
}

export interface BookCollection {
  id: string;
  user_id: string;
  book_id: string;
  collection_id: string;
  created_at: string;
}

export interface Bookmark {
  id: string;
  user_id: string;
  book_id: string;
  page_number: number;
  note: string | null;
  created_at: string;
}

export type NoteKind = 'note' | 'quote' | 'idea' | 'reflection' | 'highlight';

export interface HighlightRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Note {
  id: string;
  user_id: string;
  book_id: string | null;
  page_number: number | null;
  kind: NoteKind;
  content: string;
  quote: string | null;
  color: string | null;
  rects: HighlightRect[] | null;
  created_at: string;
  updated_at: string;
}

export interface ReadingActivity {
  id: string;
  user_id: string;
  book_id: string;
  activity_date: string;
  pages_read: number;
  seconds_read: number;
  updated_at: string;
}

export type ReadingStatus = 'want' | 'reading' | 'finished';

export interface LibraryBook extends Book {
  progress: ReadingProgress | null;
  status: ReadingStatus;
  collectionIds: string[];
}

export type ThemePreference = 'blue' | 'dark' | 'light' | 'system';
/** 'auto' = Night pages in Dark mode, original pages otherwise. */
export type ReaderTint = 'auto' | 'original' | 'sepia' | 'dim';
export type ReadingMode = 'single' | 'continuous';
export type ZoomPreference = 'fit-width' | 'fit-page' | '100' | '125' | '150';
export type LibraryLayout = 'grid' | 'list' | 'shelf';
export type LibrarySort = 'added' | 'title' | 'author' | 'recent' | 'colour';

export interface Preferences {
  theme: ThemePreference;
  readerTint: ReaderTint;
  /** 'auto' = the reader's controls follow the app theme. */
  readerChrome: 'auto' | 'dark' | 'light';
  readingMode: ReadingMode;
  /** Show two facing pages in page-by-page mode on wide, landscape screens. */
  spread?: boolean;
  defaultZoom: ZoomPreference;
  rememberPosition: boolean;
  libraryLayout: LibraryLayout;
  librarySort: LibrarySort;
  showEmptyCollections: boolean;
  defaultCollectionId: string | null;
  /** Preferences format version (2 = Blue became the default theme, 3 = reader follows the theme). */
  v?: number;
}
