import { NavLink } from "@/app/_components/nav-link";
import { Button } from "@/components/ui/button";
import { repository } from "@/server/finance";
import type { ReactNode } from "react";

const tabs = [
  { href: "/uitgaven", label: "Per maand" },
  { href: "/uitgaven/losse-inkomsten", label: "Losse inkomsten" },
  { href: "/uitgaven/uitjes", label: "Uitjes", prefix: true },
  { href: "/uitgaven/tegenrekeningen", label: "Tegenrekeningen" },
  { href: "/uitgaven/categorieen", label: "Categorieën" },
];

export const dynamic = "force-dynamic";

export default function SpendingLayout({ children }: { children: ReactNode }) {
  const { bankExportUrl } = repository.getSettings();
  return (
    <>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold">Uitgaven</h1>
          {bankExportUrl && (
            <Button asChild variant="outline" size="sm">
              <a href={bankExportUrl} target="_blank" rel="noreferrer">
                Afschriften downloaden ↗
              </a>
            </Button>
          )}
        </div>
        <nav className="flex flex-wrap gap-1 border-b text-sm">
          {tabs.map((tab) => (
            <NavLink
              key={tab.href}
              href={tab.href}
              prefix={"prefix" in tab}
              className="text-muted-foreground hover:text-foreground -mb-px border-b-2 border-transparent px-3 py-2"
              activeClassName="text-foreground border-foreground font-medium"
            >
              {tab.label}
            </NavLink>
          ))}
        </nav>
      </div>
      {children}
    </>
  );
}
