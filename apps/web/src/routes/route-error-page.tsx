import { isRouteErrorResponse, Link, useRouteError } from "react-router-dom";
import { TriangleAlert } from "lucide-react";

import { SiteHeader } from "@/components/app/site-header";
import { Button } from "@/components/ui/button";

export function RouteErrorPage() {
  const error = useRouteError();
  const message = isRouteErrorResponse(error)
    ? `${error.status} ${error.statusText}`
    : error instanceof Error
      ? error.message
      : "未知错误";

  return (
    <div className="min-h-dvh">
      <SiteHeader />
      <main className="mx-auto flex max-w-lg flex-col items-center px-4 py-24 text-center">
        <span className="bg-destructive/10 text-destructive flex size-14 items-center justify-center rounded-full">
          <TriangleAlert className="size-6" />
        </span>
        <h1 className="mt-5 text-2xl font-semibold">页面加载失败</h1>
        <p className="text-muted-foreground mt-2 break-all text-sm leading-relaxed">
          {message}
        </p>
        <div className="mt-6 flex gap-2">
          <Button asChild variant="outline">
            <Link to="/">回到首页</Link>
          </Button>
          <Button onClick={() => window.location.reload()}>刷新重试</Button>
        </div>
      </main>
    </div>
  );
}
