import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";

import { Brand } from "@/components/app/brand";
import { ThemeToggle } from "@/components/app/theme-toggle";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function SiteHeader({
  backTo,
  backLabel = "返回",
  children,
  className,
  compactBrand = false,
}: {
  backTo?: string;
  backLabel?: string;
  children?: ReactNode;
  className?: string;
  compactBrand?: boolean;
}) {
  return (
    <header
      className={cn(
        "bg-background/85 sticky top-0 z-30 border-b backdrop-blur-md",
        className,
      )}
    >
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-2 px-4 sm:px-6">
        {backTo ? (
          <Button
            asChild
            variant="ghost"
            size="icon-sm"
            className="-ml-1.5"
            aria-label={backLabel}
          >
            <Link to={backTo}>
              <ArrowLeft />
            </Link>
          </Button>
        ) : null}
        <Brand compact={compactBrand || Boolean(backTo)} />
        <div className="ml-auto flex items-center gap-1.5">
          {children}
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
