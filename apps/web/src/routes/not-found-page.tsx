import { Link } from "react-router-dom";
import { Compass } from "lucide-react";

import { SiteHeader } from "@/components/app/site-header";
import { Button } from "@/components/ui/button";
import { usePageTitle } from "@/hooks/use-page-title";

export function NotFoundPage() {
  usePageTitle("页面不存在 · 山河图寻");
  return (
    <div className="min-h-dvh">
      <SiteHeader />
      <main className="mx-auto flex max-w-lg flex-col items-center px-4 py-24 text-center">
        <span className="bg-muted text-muted-foreground flex size-14 items-center justify-center rounded-full">
          <Compass className="size-6" />
        </span>
        <h1 className="mt-5 text-2xl font-semibold">找不到这个页面</h1>
        <p className="text-muted-foreground mt-2 text-sm leading-relaxed">
          链接可能已失效，或者房间号输入有误。回到首页重新加入即可。
        </p>
        <Button asChild className="mt-6">
          <Link to="/">回到首页</Link>
        </Button>
      </main>
    </div>
  );
}
