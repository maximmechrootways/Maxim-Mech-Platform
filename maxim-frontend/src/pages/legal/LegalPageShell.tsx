import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { BeamsBackground } from '@/components/ui/beams-background'

export function LegalPageShell({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) {
  return (
    <BeamsBackground className="min-h-screen">
      <div className="relative z-10 mx-auto flex min-h-screen max-w-3xl flex-col px-4 py-10 sm:px-6">
        <header className="mb-8">
          <p className="text-xs font-medium uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
            Maxim Mechanical Group
          </p>
          <h1 className="mt-2 font-display text-3xl font-bold text-neutral-900 dark:text-white">{title}</h1>
          <p className="mt-2 text-sm text-neutral-500 dark:text-neutral-400">
            Last updated: December 7, 2026
          </p>
        </header>

        <article className="flex-1 rounded-2xl border border-neutral-200/80 bg-white/90 p-6 shadow-sm backdrop-blur-sm dark:border-neutral-700 dark:bg-neutral-950/80 sm:p-8">
          <div className="prose-legal space-y-5 text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
            {children}
          </div>
        </article>

        <footer className="mt-8 flex flex-wrap items-center justify-between gap-3 text-sm text-neutral-500 dark:text-neutral-400">
          <nav className="flex flex-wrap gap-4">
            <Link to="/privacy" className="hover:text-brand-600 dark:hover:text-brand-400 hover:underline">
              Privacy Policy
            </Link>
            <Link to="/terms" className="hover:text-brand-600 dark:hover:text-brand-400 hover:underline">
              Terms of Service
            </Link>
            <Link to="/login" className="hover:text-brand-600 dark:hover:text-brand-400 hover:underline">
              Sign in
            </Link>
          </nav>
          <p className="text-[11px] font-mono tracking-wide text-neutral-400 dark:text-neutral-600">
            Internal Platform
          </p>
        </footer>
      </div>
    </BeamsBackground>
  )
}

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 text-base font-semibold text-neutral-900 dark:text-white">{title}</h2>
      <div className="space-y-3">{children}</div>
    </section>
  )
}
