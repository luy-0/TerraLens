import * as React from "react";
import { CheckCircle2, Info, TriangleAlert, XCircle } from "lucide-react";

import { cn } from "@/lib/utils";

type ToastVariant = "default" | "success" | "warning" | "destructive";

type ToastItem = {
  id: number;
  title: string;
  description?: string;
  variant: ToastVariant;
};

type ToastInput = Omit<ToastItem, "id" | "variant"> & {
  variant?: ToastVariant;
};

const ToastContext = React.createContext<{
  toast: (input: ToastInput) => void;
} | null>(null);

const icons = {
  default: Info,
  success: CheckCircle2,
  warning: TriangleAlert,
  destructive: XCircle,
} satisfies Record<ToastVariant, React.ComponentType<{ className?: string }>>;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = React.useState<ToastItem[]>([]);
  const timers = React.useRef(new Map<number, number>());
  const nextId = React.useRef(1);

  const dismiss = React.useCallback((id: number) => {
    setItems((current) => current.filter((item) => item.id !== id));
    const timer = timers.current.get(id);
    if (timer) window.clearTimeout(timer);
    timers.current.delete(id);
  }, []);

  const toast = React.useCallback(
    ({ title, description, variant = "default" }: ToastInput) => {
      const id = nextId.current++;
      setItems((current) => [...current.slice(-3), { id, title, description, variant }]);
      const timer = window.setTimeout(() => dismiss(id), 3200);
      timers.current.set(id, timer);
    },
    [dismiss],
  );

  React.useEffect(() => {
    const timersMap = timers.current;
    return () => {
      for (const timer of timersMap.values()) window.clearTimeout(timer);
      timersMap.clear();
    };
  }, []);

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 top-16 z-[100] flex flex-col items-center gap-2 px-3 sm:top-20 sm:items-end sm:px-6"
      >
        {items.map((item) => {
          const Icon = icons[item.variant];
          return (
            <div
              key={item.id}
              className={cn(
                "toast-in pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-lg border bg-popover px-4 py-3 text-popover-foreground shadow-lg",
                item.variant === "success" && "border-emerald-600/25",
                item.variant === "warning" && "border-amber-500/30",
                item.variant === "destructive" && "border-destructive/30",
              )}
            >
              <Icon
                className={cn(
                  "mt-0.5 size-4 shrink-0",
                  item.variant === "success" && "text-emerald-600 dark:text-emerald-400",
                  item.variant === "warning" && "text-amber-600 dark:text-amber-400",
                  item.variant === "destructive" && "text-destructive",
                  item.variant === "default" && "text-muted-foreground",
                )}
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{item.title}</p>
                {item.description && (
                  <p className="text-muted-foreground mt-0.5 text-xs leading-relaxed">
                    {item.description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismiss(item.id)}
                className="text-muted-foreground hover:text-foreground -mt-1 -mr-1 rounded p-1 text-xs"
                aria-label="关闭提示"
              >
                ✕
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = React.useContext(ToastContext);
  if (!context) throw new Error("useToast must be used within ToastProvider");
  return context;
}
