/**
 * 地点简介的安全 Markdown AST 增强（在 remark-rehype 之前运行）。
 *
 * 1. `_文字_` 与 `*文字*` 渲染为斜体。下划线允许中文/标点紧邻（例如
 *    “这里是_斜体_说明”），但 ASCII 字母数字紧邻的下划线保留原样，
 *    因此 `snake_case` 不会被拆成强调。
 * 2. `==文字==` 渲染为 `<mark>`：节点是 emphasis + `data.hName = "mark"`，
 *    不涉及 raw HTML，也不依赖自定义 unknown 节点。
 * 3. 正文中的单个换行输出 `<br>`（等价 remark-breaks），只处理 text 节点。
 *
 * 安全边界：
 * - 只扫描 phrasing 子序列中的 text 节点，`code` / `inlineCode` 的 value、
 *   link / image 的 url 字段都不进入扫描；
 * - text 节点内的裸 URL 区间被显式跳过，不会被标记配对误伤；
 * - 不启用 raw HTML，也不改 URL / 协议白名单逻辑。
 */

/** 结构化最小 mdast 形状；本模块只读写下面这些字段。 */
type MdNode = {
  type: string;
  value?: unknown;
  children?: MdNode[];
  data?: Record<string, unknown>;
};

/** 这些节点的 children（如果存在）不是需要做标记扩展的行内内容。 */
const SKIP_CHILDREN = new Set(["code", "inlineCode", "html", "yaml", "toml"]);

/** 裸 URL 保护区：避免把 `https://x/_a_` 这类字面量当成强调。 */
const BARE_URL_PATTERN = /(?:[a-z][a-z0-9+.-]*:\/\/|mailto:|www\.)[^\s<>"'`]+/gi;

/** 非 text 节点在扁平串中的占位符：不可作为标记，且不算空白。 */
const ATOM = "\uFFFC";

type Marker = { token: string; kind: "emphasis" | "mark"; underscore: boolean };

/** `==` 必须排在单字符标记之前，避免把 `==x==` 读成两个 `=` 起始。 */
const MARKERS: Marker[] = [
  { token: "==", kind: "mark", underscore: false },
  { token: "_", kind: "emphasis", underscore: true },
  { token: "*", kind: "emphasis", underscore: false },
];

type Match = {
  marker: Marker;
  opener: number;
  closer: number;
};

type Flat = {
  value: string;
  /** 扁平下标 → (child 下标, 文本内字符下标)；atom 的 char 为 null。 */
  map: Array<{ child: number; char: number | null }>;
  /** 位于裸 URL 内的字符为 true，不参与标记匹配。 */
  blocked: boolean[];
};

function isAsciiWord(char: string | null | undefined): boolean {
  return char != null && /[A-Za-z0-9]/.test(char);
}

function isBlank(char: string | null | undefined): boolean {
  return char == null || /[\s\uFFFC]/.test(char);
}

function flatten(children: MdNode[]): Flat {
  let value = "";
  const map: Flat["map"] = [];
  const blocked: boolean[] = [];

  children.forEach((child, childIndex) => {
    if (child.type === "text" && typeof child.value === "string") {
      const text = child.value;
      const inUrl: boolean[] = new Array(text.length).fill(false);
      for (const match of text.matchAll(BARE_URL_PATTERN)) {
        const start = match.index ?? 0;
        for (let i = start; i < start + match[0].length; i += 1) inUrl[i] = true;
      }
      for (let i = 0; i < text.length; i += 1) {
        value += text[i];
        map.push({ child: childIndex, char: i });
        blocked.push(inUrl[i]);
      }
      return;
    }

    value += ATOM;
    map.push({ child: childIndex, char: null });
    blocked.push(true);
  });

  return { value, map, blocked };
}

function canOpen(flat: Flat, index: number, marker: Marker): boolean {
  const { value } = flat;
  const next = value[index + marker.token.length];
  if (isBlank(next)) return false;
  // 避免把 `__x__` / `**x**` / `===` 的残余标记当成单标记起始。
  if (next === marker.token[marker.token.length - 1]) return false;
  if (!marker.underscore) return true;
  return !isAsciiWord(index > 0 ? value[index - 1] : undefined);
}

function canClose(flat: Flat, index: number, marker: Marker): boolean {
  const { value } = flat;
  const previous = value[index - 1];
  if (isBlank(previous)) return false;
  if (previous === marker.token[0]) return false;
  if (!marker.underscore) return true;
  return !isAsciiWord(value[index + marker.token.length]);
}

function findMatch(children: MdNode[]): Match | null {
  const flat = flatten(children);
  for (let index = 0; index < flat.value.length; index += 1) {
    if (flat.blocked[index]) continue;
    if (flat.map[index].char === null) continue;
    for (const marker of MARKERS) {
      if (!flat.value.startsWith(marker.token, index)) continue;
      if (flat.map[index + marker.token.length - 1]?.char === null) continue;
      if (!canOpen(flat, index, marker)) continue;
      for (
        let closer = index + marker.token.length + 1;
        closer + marker.token.length <= flat.value.length;
        closer += 1
      ) {
        if (flat.blocked[closer] || flat.map[closer].char === null) continue;
        if (!flat.value.startsWith(marker.token, closer)) continue;
        if (flat.map[closer + marker.token.length - 1]?.char === null) continue;
        if (!canClose(flat, closer, marker)) continue;
        return { marker, opener: index, closer };
      }
    }
  }
  return null;
}

function textNode(value: string): MdNode {
  return { type: "text", value };
}

function splitBreaks(value: string): MdNode[] {
  const nodes: MdNode[] = [];
  const parts = value.split(/\r?\n/);
  parts.forEach((part, index) => {
    if (index > 0) nodes.push({ type: "break" });
    if (part) nodes.push(textNode(part));
  });
  return nodes;
}

function markerNode(marker: Marker, children: MdNode[]): MdNode {
  if (marker.kind === "mark") {
    return { type: "emphasis", data: { hName: "mark" }, children };
  }
  return { type: "emphasis", children };
}

function splitAround(
  children: MdNode[],
  match: Match,
): { before: MdNode[]; inside: MdNode[]; after: MdNode[] } {
  const { marker, opener, closer } = match;
  const flat = flatten(children);
  const openCell = flat.map[opener];
  const closeCell = flat.map[closer];
  // findMatch 只会返回文本字符位置；这里再收敛一次类型，异常时保持原文不变。
  if (openCell?.char == null || closeCell?.char == null) {
    return { before: children, inside: [], after: [] };
  }
  const openChar = openCell.char;
  const closeChar = closeCell.char;
  const openText = String(children[openCell.child]?.value ?? "");
  const closeText = String(children[closeCell.child]?.value ?? "");

  const before = children.slice(0, openCell.child);
  if (openChar > 0) before.push(textNode(openText.slice(0, openChar)));

  const inside: MdNode[] = [];
  if (openCell.child === closeCell.child) {
    // 同一文本节点：内容严格位于两个标记之间，避免重复闭合标记后的文字。
    const content = openText.slice(openChar + marker.token.length, closeChar);
    if (content) inside.push(textNode(content));
  } else {
    const rest = openText.slice(openChar + marker.token.length);
    if (rest) inside.push(textNode(rest));
    inside.push(...children.slice(openCell.child + 1, closeCell.child));
    if (closeChar > 0) inside.push(textNode(closeText.slice(0, closeChar)));
  }

  const after = children.slice(closeCell.child + 1);
  const tail = closeText.slice(closeChar + marker.token.length);
  if (tail) after.unshift(textNode(tail));

  return { before, inside, after };
}

function processChildren(children: MdNode[]): MdNode[] {
  const expanded: MdNode[] = [];
  for (const child of children) {
    if (
      child.type === "text" &&
      typeof child.value === "string" &&
      /[\r\n]/.test(child.value)
    ) {
      expanded.push(...splitBreaks(child.value));
      continue;
    }
    if (Array.isArray(child.children) && !SKIP_CHILDREN.has(child.type)) {
      expanded.push({ ...child, children: processChildren(child.children) });
      continue;
    }
    expanded.push(child);
  }

  const match = findMatch(expanded);
  if (!match) return expanded;

  const { before, inside, after } = splitAround(expanded, match);
  return [
    ...processChildren(before),
    markerNode(match.marker, processChildren(inside)),
    ...processChildren(after),
  ];
}

/**
 * remark 插件：文本级斜体、`==高亮==`、单换行 `<br>`。
 */
export function remarkLocationIntroFormat() {
  return (tree: MdNode) => {
    if (!Array.isArray(tree.children)) return;
    tree.children = processChildren(tree.children);
  };
}
