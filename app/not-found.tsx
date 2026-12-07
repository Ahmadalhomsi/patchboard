import Link from "next/link";
import { LogoMark } from "@/components/logo";

export default function NotFound() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center px-4 py-24 text-center">
      <LogoMark size={44} />
      <h1 className="mt-6 text-2xl font-bold tracking-tight">Page not found</h1>
      <p className="mt-2 max-w-md text-fg-muted">
        This page doesn&apos;t exist, or the repository isn&apos;t one Patchboard&apos;s GitHub App can see.
      </p>
      <Link href="/" className="pb-btn pb-btn-primary mt-8">
        Back to the board
      </Link>
    </main>
  );
}
