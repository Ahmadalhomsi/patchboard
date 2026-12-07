import Link from "next/link";
import { signOut } from "@/auth";
import { GridIcon, ListIcon, RepoIcon, SettingsIcon } from "./icons";
import { Wordmark } from "./logo";
import { NavLink } from "./nav-link";
import { ThemeToggle } from "./theme-toggle";

async function signOutAction() {
  "use server";
  await signOut({ redirectTo: "/signin" });
}

export function AppHeader({ email }: { email: string }) {
  return (
    <header className="sticky top-0 z-20 border-b border-border bg-surface">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-30 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-3 px-4 sm:gap-6 sm:px-6">
        <Link href="/" className="rounded-md" aria-label="Patchboard home">
          <Wordmark size={24} collapse />
        </Link>
        <nav aria-label="Main" className="flex items-center gap-0.5">
          <NavLink href="/" icon={<GridIcon size={16} />}>
            Board
          </NavLink>
          <NavLink href="/repositories" icon={<RepoIcon size={16} />}>
            Repositories
          </NavLink>
          <NavLink href="/activity" icon={<ListIcon size={16} />}>
            Activity
          </NavLink>
          <NavLink href="/setup" icon={<SettingsIcon size={16} />}>
            Setup
          </NavLink>
        </nav>
        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <span className="hidden max-w-[16rem] truncate text-xs text-fg-subtle md:inline" title={email}>
            {email}
          </span>
          <ThemeToggle />
          <form action={signOutAction}>
            <button type="submit" className="pb-btn pb-btn-ghost">
              Sign out
            </button>
          </form>
        </div>
      </div>
    </header>
  );
}
