import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { cn } from "@/lib/utils";

export function FormError({
  message,
  className,
}: {
  message?: string | null;
  className?: string;
}) {
  if (!message) return null;
  return (
    <Alert variant="destructive" className={cn("py-2.5", className)}>
      <AlertTriangle />
      <AlertDescription className="text-destructive">{message}</AlertDescription>
    </Alert>
  );
}

export function InlineNotice({
  children,
  tone = "info",
  className,
}: {
  children: ReactNode;
  tone?: "info" | "warning" | "success" | "default";
  className?: string;
}) {
  return (
    <Alert variant={tone} className={cn("py-2.5", className)}>
      {children}
    </Alert>
  );
}
