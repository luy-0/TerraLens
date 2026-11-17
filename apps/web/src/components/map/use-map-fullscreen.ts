import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

/**
 * 页面内全屏地图（in-page fullscreen）。
 *
 * 为什么不用原生 Fullscreen API：移动端浏览器对任意元素的原生全屏支持情况
 * 各不相同（iOS Safari 长期不支持对普通元素请求全屏，部分版本与内置浏览器还会
 * 直接拒绝 Promise），而这里既没有做特性探测，也没有处理拒绝，于是手机上的
 * 全屏按钮点了没反应。这里改成把地图容器变成视口级固定定位元素：
 *
 * - 地图组件不卸载、不重建，MapLibre 实例与选点 / 缩放 / 平移状态全部保留；
 * - 进入前解除祖先链上会创建 fixed 包含块或裁切的属性：`transform` 以及
 *   `translate` / `rotate` / `scale` 独立变换属性、`filter`、`perspective`、
 *   `contain`、`will-change`、`overflow`，退出时逐条还原。Tailwind 4 的
 *   `-translate-x-1/2` 等居中工具类写的是独立 `translate` 属性（不是
 *   `transform`），只处理 `transform` 会漏掉 Radix 弹窗内容，编辑弹窗里的
 *   地图全屏就依赖这一步；
 * - 锁定页面滚动（含 iOS 的 `position: fixed` 兜底），退出时恢复原滚动位置；
 * - Escape 在 window 捕获阶段拦下并只退出全屏，不会冒泡关闭外层弹窗；
 * - 进入 / 退出 / 旋转 / 视口变化时通知调用方 `map.resize()`。
 *
 * 视觉样式（尺寸、安全区域、层级）在 `index.css` 的 `.map-fullscreen` 中。
 */

type SavedStyle = {
  element: HTMLElement;
  property: string;
  value: string;
  priority: string;
};

/*
 * 祖先归一化的属性清单：transform 与 translate / rotate / scale 三个独立变换
 * 属性、filter、perspective 都会成为 fixed 的包含块，contain 同理，
 * will-change 可能提前创建，overflow 会裁切全屏层。第二项是各属性的中性值。
 */
const ANCESTOR_NEUTRAL_PROPERTIES: ReadonlyArray<readonly [string, string]> = [
  ["transform", "none"],
  ["translate", "none"],
  ["rotate", "none"],
  ["scale", "none"],
  ["filter", "none"],
  ["perspective", "none"],
  ["contain", "none"],
  ["will-change", "auto"],
  ["overflow", "visible"],
];

/** 计算值是否已经偏离中性值（空字符串视为未设置，避免误改无关祖先）。 */
function isOverridden(value: string | null | undefined, neutral: string) {
  return Boolean(value) && value !== neutral && value !== "initial";
}

function saveStyle(element: HTMLElement, property: string): SavedStyle {
  return {
    element,
    property,
    value: element.style.getPropertyValue(property),
    priority: element.style.getPropertyPriority(property),
  };
}

function restoreStyle(saved: SavedStyle) {
  if (saved.value) {
    saved.element.style.setProperty(
      saved.property,
      saved.value,
      saved.priority,
    );
  } else {
    saved.element.style.removeProperty(saved.property);
  }
}

function normalizeAncestors(element: HTMLElement): SavedStyle[] {
  const saved: SavedStyle[] = [];
  let node = element.parentElement;
  while (node && node !== document.body) {
    const ancestor = node as HTMLElement;
    const computed = window.getComputedStyle(ancestor);
    for (const [property, neutral] of ANCESTOR_NEUTRAL_PROPERTIES) {
      if (!isOverridden(computed.getPropertyValue(property), neutral)) continue;
      saved.push(saveStyle(ancestor, property));
      ancestor.style.setProperty(property, neutral);
    }
    node = node.parentElement;
  }
  return saved;
}

function lockPageScroll() {
  const body = document.body;
  const html = document.documentElement;
  const scrollY = window.scrollY;
  const saved: SavedStyle[] = [
    saveStyle(html, "overflow"),
    saveStyle(body, "position"),
    saveStyle(body, "top"),
    saveStyle(body, "left"),
    saveStyle(body, "right"),
    saveStyle(body, "width"),
    saveStyle(body, "overflow"),
  ];
  // iOS Safari 对 body `overflow: hidden` 支持不可靠，固定 body 才能真锁住滚动。
  body.style.setProperty("position", "fixed");
  body.style.setProperty("top", scrollY ? `-${scrollY}px` : "0px");
  body.style.setProperty("left", "0");
  body.style.setProperty("right", "0");
  body.style.setProperty("width", "100%");
  body.style.setProperty("overflow", "hidden");
  html.style.setProperty("overflow", "hidden");
  body.classList.add("map-fullscreen-active");
  return { saved, scrollY };
}

export type MapFullscreenController = {
  /** 是否处于页面内全屏。 */
  active: boolean;
  enter: () => void;
  exit: () => void;
  toggle: () => void;
  /** 需要挂在包裹地图（`Map` 组件）的外层容器上。 */
  rootRef: RefObject<HTMLDivElement | null>;
};

export function useMapFullscreen(onResize?: () => void): MapFullscreenController {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [active, setActive] = useState(false);
  const onResizeRef = useRef(onResize);
  onResizeRef.current = onResize;

  const enter = useCallback(() => setActive(true), []);
  const exit = useCallback(() => setActive(false), []);
  const toggle = useCallback(() => setActive((current) => !current), []);

  useEffect(() => {
    if (!active) return;
    const element = rootRef.current;
    if (!element) {
      setActive(false);
      return;
    }

    const savedAncestors = normalizeAncestors(element);
    const scrollLock = lockPageScroll();

    let debounce: number | undefined;
    const notify = () => onResizeRef.current?.();
    const schedule = () => {
      if (debounce !== undefined) return;
      debounce = window.setTimeout(() => {
        debounce = undefined;
        notify();
      }, 50);
    };
    // 进入后立即 resize，并在布局稳定后补两次（移动端地址栏 / 0.3s 过渡）。
    notify();
    const timers = [0, 120, 320].map((delay) =>
      window.setTimeout(notify, delay),
    );

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // 捕获阶段吞掉 Escape：外层 Radix 弹窗不会因“退出全屏”被一起关闭。
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      setActive(false);
    };
    const viewport = window.visualViewport;

    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("resize", schedule);
    window.addEventListener("orientationchange", schedule);
    viewport?.addEventListener("resize", schedule);

    return () => {
      for (const timer of timers) window.clearTimeout(timer);
      if (debounce !== undefined) window.clearTimeout(debounce);
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("orientationchange", schedule);
      viewport?.removeEventListener("resize", schedule);

      document.body.classList.remove("map-fullscreen-active");
      for (const saved of [...scrollLock.saved, ...savedAncestors]) {
        restoreStyle(saved);
      }
      if (scrollLock.scrollY) window.scrollTo(0, scrollLock.scrollY);
      // 退出后布局已还原，立即让地图按原尺寸重排。
      notify();
    };
  }, [active]);

  return { active, enter, exit, toggle, rootRef };
}
