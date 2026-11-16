import Markdown, {
  defaultUrlTransform,
  type Components,
} from "react-markdown";

import { cn } from "@/lib/utils";

import { remarkLocationIntroFormat } from "./location-intro-format";

/**
 * 地点简介的安全 Markdown 渲染。
 *
 * 只允许常用排版元素；不启用 raw HTML，也不使用 dangerouslySetInnerHTML。
 * 链接仅放行 http/https/mailto 与站内相对地址，危险协议直接降级为纯文本。
 * 文本级扩展（中文紧邻 `_斜体_`、`==高亮==`、单换行 <br>）见
 * `location-intro-format.ts`：只改 mdast，不接触 raw HTML 与 URL 字段。
 */
const ALLOWED_ELEMENTS = [
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "ul",
  "ol",
  "li",
  "strong",
  "em",
  "mark",
  "a",
  "blockquote",
  "hr",
  "code",
  "pre",
  "br",
];

export function safeUrlTransform(url: string): string {
  // 先按 react-markdown 的规范 URL 规则过滤协议（同时拒绝控制字符混淆），
  // 再执行本项目的协议与站内地址白名单。
  const value = defaultUrlTransform(url).trim();
  if (!value) return "";
  if (/[\u0000-\u001f\u007f]/.test(value)) return "";
  if (value.startsWith("#")) return value;
  if (value.startsWith("//")) return "";
  if (
    value.startsWith("/") ||
    value.startsWith("./") ||
    value.startsWith("../")
  ) {
    return value;
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) {
    try {
      const protocol = new URL(value).protocol.toLowerCase();
      if (
        protocol === "http:" ||
        protocol === "https:" ||
        protocol === "mailto:"
      ) {
        return value;
      }
    } catch {
      // 非法 URL 交给下面的空值降级。
    }
    return "";
  }
  return value;
}

const components: Components = {
  a({ href, children }) {
    if (!href) return <span>{children}</span>;
    return (
      <a href={href} target="_blank" rel="noopener noreferrer nofollow">
        {children}
      </a>
    );
  },
};

export function LocationIntro({
  source,
  className,
}: {
  source: string | null | undefined;
  className?: string;
}) {
  const text = source?.trim();
  if (!text) return null;
  return (
    <div className={cn("location-intro", className)}>
      <Markdown
        allowedElements={ALLOWED_ELEMENTS}
        remarkPlugins={[remarkLocationIntroFormat]}
        skipHtml
        urlTransform={safeUrlTransform}
        components={components}
      >
        {text}
      </Markdown>
    </div>
  );
}
