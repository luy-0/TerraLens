// @vitest-environment jsdom
/**
 * 地点简介渲染边界：常用 Markdown 可用；raw HTML 不生效；危险 URL 降级；
 * 空简介不产生空容器。
 */
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { LocationIntro, safeUrlTransform } from "./location-intro";

afterEach(cleanup);

describe("LocationIntro", () => {
  it("渲染标题、段落、列表、强调与安全链接", () => {
    const { container, getByRole, getByText } = render(
      <LocationIntro
        source={[
          "## 西湖断桥",
          "",
          "##### 五级标题",
          "",
          "###### 六级标题",
          "",
          "位于**白堤**东端，以*雪景*闻名。",
          "",
          "- 始建于唐代",
          "- 现桥为 1921 年重建",
          "",
          "[更多资料](https://example.com/bridge)",
        ].join("\n")}
      />,
    );

    expect(getByRole("heading", { name: "西湖断桥" }).tagName).toBe("H2");
    expect(getByRole("heading", { name: "五级标题" }).tagName).toBe("H5");
    expect(getByRole("heading", { name: "六级标题" }).tagName).toBe("H6");
    expect(getByText("白堤").tagName).toBe("STRONG");
    expect(getByText("雪景").tagName).toBe("EM");
    expect(container.querySelectorAll("li")).toHaveLength(2);
    const link = getByText("更多资料").closest("a");
    expect(link?.getAttribute("href")).toBe("https://example.com/bridge");
    expect(link?.getAttribute("rel")).toContain("noopener");
    expect(link?.getAttribute("target")).toBe("_blank");
  });

  it("不渲染 raw HTML 或 Markdown 图片", () => {
    const { container, queryByText } = render(
      <LocationIntro
        source={
          '<script>alert("raw-html")</script>\n\n<img src="https://example.com/x.png" onerror="alert(1)" />\n\n![追踪图片](https://example.com/track.png)\n\n正常段落'
        }
      />,
    );

    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(queryByText("正常段落")).not.toBeNull();
    expect(container.textContent).not.toContain("raw-html");
  });

  it("过滤 javascript/data 等危险链接，保留文字", () => {
    const { container, getByText } = render(
      <LocationIntro
        source={
          "[脚本](javascript:alert(1)) [数据](data:text/html,<script>alert(1)</script>) [文件](file:///etc/passwd)"
        }
      />,
    );

    const hrefs = [...container.querySelectorAll("a")].map((link) =>
      link.getAttribute("href") ?? "",
    );
    expect(hrefs).toHaveLength(0);
    expect(getByText("脚本").tagName).toBe("SPAN");
    expect(getByText("数据").tagName).toBe("SPAN");
    expect(getByText("文件").tagName).toBe("SPAN");
    // 控制字符混淆的协议同样必须被拒绝。
    expect(safeUrlTransform("java\nscript:alert(1)")).toBe("");
    expect(safeUrlTransform("java\tscript:alert(1)")).toBe("");
    expect(safeUrlTransform("\u0000javascript:alert(1)")).toBe("");
    expect(safeUrlTransform("java\u007fscript:alert(1)")).toBe("");
  });

  it("空简介不产生任何 DOM", () => {
    const { container } = render(<LocationIntro source={"  \n  "} />);
    expect(container.childElementCount).toBe(0);
  });
});
