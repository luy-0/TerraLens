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

describe("LocationIntro 文本级格式（斜体 / mark / 换行）", () => {
  it("_斜体_ 与 *斜体* 都渲染为 em", () => {
    const { container } = render(
      <LocationIntro source={"独立_斜体_与*斜体*为 em"} />,
    );
    const emphasized = [...container.querySelectorAll("em")].map(
      (node) => node.textContent,
    );
    expect(emphasized).toEqual(["斜体", "斜体"]);
    expect(container.textContent).not.toContain("_");
    expect(container.textContent).not.toContain("*");
  });

  it("中文紧邻下划线“这里是_斜体_说明”正常渲染", () => {
    const { container, getByText } = render(
      <LocationIntro source={"这里是_斜体_说明"} />,
    );
    expect(getByText("斜体").tagName).toBe("EM");
    expect(container.textContent).toBe("这里是斜体说明");
  });

  it("==高亮== 渲染为 mark", () => {
    const { container, getByText } = render(
      <LocationIntro source={"重点==高亮==内容"} />,
    );
    expect(getByText("高亮").tagName).toBe("MARK");
    expect(container.textContent).toBe("重点高亮内容");
  });

  it("正文中的单个换行渲染为 br", () => {
    const { container } = render(
      <LocationIntro source={"第一行\n第二行"} />,
    );
    expect(container.querySelectorAll("br")).toHaveLength(1);
    // hast 会在 <br> 后追加一个换行文本节点，比较时忽略空白。
    expect(container.querySelector("p")?.textContent?.replace(/\s+/g, "")).toBe(
      "第一行第二行",
    );
  });

  it("中文斜体、高亮与换行三项组合", () => {
    const { container } = render(
      <LocationIntro source={"这里是_斜体_说明，==高亮==在此\n第二行继续"} />,
    );
    expect(container.querySelector("em")?.textContent).toBe("斜体");
    expect(container.querySelector("mark")?.textContent).toBe("高亮");
    expect(container.querySelectorAll("br")).toHaveLength(1);
    expect(container.textContent?.replace(/\s+/g, "")).toBe(
      "这里是斜体说明，高亮在此第二行继续",
    );
  });

  it("snake_case 与代码片段中的 _ / == 保持字面量", () => {
    const { container, getByText } = render(
      <LocationIntro
        source={[
          "字段 snake_case_value 保持原样，行内 `_a_` 与 `==b==` 也保持原样。",
          "",
          "```",
          "code_block _c_ ==d==",
          "```",
        ].join("\n")}
      />,
    );

    expect(container.querySelector("em")).toBeNull();
    expect(container.querySelector("mark")).toBeNull();
    expect(getByText("snake_case_value", { exact: false })).not.toBeNull();
    expect(container.textContent).toContain("snake_case_value");
    expect(container.querySelector("code")?.textContent).toBe("_a_");
    expect(container.textContent).toContain("==b==");
    expect(container.querySelector("pre")?.textContent).toContain(
      "code_block _c_ ==d==",
    );
  });

  it("链接 URL 字段与裸 URL 中的 _ / == 不被改写", () => {
    const { container } = render(
      <LocationIntro
        source={"见 [链接](https://example.com/a_b_c?q=1_2) 与 https://example.com/snake_case_value?a==b 和 _斜体_ 说明"}
      />,
    );

    expect(container.querySelector("a")?.getAttribute("href")).toBe(
      "https://example.com/a_b_c?q=1_2",
    );
    // 裸 URL 内的 `_` / `==` 保持字面量，只有 URL 之外的 `_斜体_` 变 em。
    expect(container.textContent).toContain(
      "https://example.com/snake_case_value?a==b",
    );
    expect(
      [...container.querySelectorAll("em")].map((node) => node.textContent),
    ).toEqual(["斜体"]);
    expect(container.querySelector("mark")).toBeNull();
  });
});
