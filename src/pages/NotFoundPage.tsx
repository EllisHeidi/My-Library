import { Link } from 'react-router-dom';

export function NotFoundPage() {
  return (
    <div className="py-24 text-center">
      <p className="eyebrow mb-6">Page not found</p>
      <h1 className="display mb-6 text-6xl">This shelf is <em className="text-wine-ink">empty</em>.</h1>
      <p className="serif mb-10 text-lg text-muted">The page you were looking for has been moved or never existed.</p>
      <Link to="/" className="btn btn-ghost">Return home</Link>
    </div>
  );
}
