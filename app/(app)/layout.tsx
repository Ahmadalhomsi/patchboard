import { AppHeader } from "@/components/app-header";
import { APP_VERSION, PROJECT_URL } from "@/lib/constants";
import { requireUser } from "@/lib/session";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  return (
    <>
      <AppHeader email={user.email} />
      <main id="main" className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        {children}
      </main>
      <footer className="border-t border-border py-5 text-center text-xs text-fg-subtle">
        Patchboard {APP_VERSION} · open source, self-hosted ·{" "}
        <a className="pb-link" href={PROJECT_URL} target="_blank" rel="noopener noreferrer">
          GitHub
        </a>
      </footer>
    </>
  );
}
