import Link from 'next/link';
import { BrandLogo } from './brand-logo';

export function AppFooter() {
  return (
    <footer className="app-footer">
      <div className="footer-inner">
        <div className="footer-brand">
          <BrandLogo size="footer" />
          <p>La tua fotografia, nuove possibilit&agrave;.</p>
        </div>
        <nav aria-label="Collegamenti a fondo pagina">
          <Link href="/editions">Catalogo concorsi</Link>
          <Link href="/registrations">Gestisci iscrizioni</Link>
          <Link href="/account">Area personale</Link>
        </nav>
        <small>&copy; {new Date().getFullYear()} Lumio</small>
      </div>
    </footer>
  );
}
