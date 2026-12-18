'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Icon } from './ui-icon';
import { NotificationBell } from './notification-bell';
import { BrandLogo } from './brand-logo';
export function AppHeader({
  authenticated = false,
}: {
  authenticated?: boolean;
}) {
  const path = usePathname();
  const organizer =
    path === '/organizations' ||
    path.startsWith('/organizations/') ||
    path === '/platform' ||
    path.startsWith('/platform/');
  return (
    <header className="app-header">
      <div className="header-inner">
        <Link className="wordmark" href="/" aria-label="Lumio, home">
          <BrandLogo />
        </Link>
        <nav aria-label="Navigazione principale">
          {!organizer && (
            <>
              <Link
                href="/editions"
                aria-current={
                  path === '/' || path.startsWith('/editions')
                    ? 'page'
                    : undefined
                }
              >
                Esplora
              </Link>
              <Link
                href="/registrations"
                aria-label="Le mie iscrizioni"
                aria-current={
                  path.startsWith('/registrations') ? 'page' : undefined
                }
              >
                <span>Le mie </span>iscrizioni
              </Link>
            </>
          )}
          {authenticated && <NotificationBell />}
          <Link
            className="header-account"
            aria-label="Account"
            href="/account"
            aria-current={path.startsWith('/account') ? 'page' : undefined}
          >
            <span className="avatar">
              <Icon name="user" size={17} />
            </span>
            <span>Account</span>
          </Link>
        </nav>
      </div>
    </header>
  );
}
