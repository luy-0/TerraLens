import { describe, expect, it } from "vitest";

import { normalizePhotonPlaces } from "./photon-search";

function feature(
  name: string,
  coordinates: unknown,
  properties: Record<string, unknown> = {},
) {
  return {
    geometry: { coordinates },
    properties: { name, ...properties },
  };
}

describe("normalizePhotonPlaces", () => {
  it("映射名称与简短行政区地址，输出 WGS84 lon/lat", () => {
    const places = normalizePhotonPlaces({
      features: [
        feature("西湖", [120.14, 30.24], {
          osm_type: "N",
          osm_id: 123,
          district: "西湖区",
          city: "杭州市",
          state: "浙江省",
          country: "中国",
        }),
      ],
    });
    expect(places).toHaveLength(1);
    expect(places[0]).toMatchObject({
      id: "N-123-120.14000,30.24000",
      name: "西湖",
      detail: "西湖区 · 杭州市 · 浙江省 · 中国",
      lon: 120.14,
      lat: 30.24,
    });
  });

  it("丢弃非法 / 越界坐标与非数组输入", () => {
    const places = normalizePhotonPlaces({
      features: [
        feature("缺坐标", undefined),
        feature("字符串坐标", ["120", "30"]),
        feature("经度越界", [181, 30]),
        feature("纬度越界", [120, -91]),
        feature("非有限", [Number.NaN, 30]),
        feature("有效", [121.5, 31.2]),
      ],
    });
    expect(places.map((place) => place.name)).toEqual(["有效"]);
    expect(normalizePhotonPlaces(null)).toEqual([]);
    expect(normalizePhotonPlaces({ features: "no" })).toEqual([]);
    expect(normalizePhotonPlaces([feature("有效", [121.5, 31.2])])).toEqual([]);
  });

  it("同一坐标只保留一条，最多 8 条", () => {
    const features = [
      feature("甲", [120, 30]),
      feature("乙", [120, 30]),
      ...Array.from({ length: 10 }, (_, index) =>
        feature(`地点${index}`, [100 + index, 20 + index]),
      ),
    ];
    const places = normalizePhotonPlaces({ features });
    expect(places).toHaveLength(8);
    expect(places.filter((place) => place.name === "甲")).toHaveLength(1);
    expect(places.some((place) => place.name === "乙")).toBe(false);
  });

  it("名称缺失时退回街道 / 城市，仍无则标记未命名", () => {
    const places = normalizePhotonPlaces({
      features: [
        {
          geometry: { coordinates: [120, 30] },
          properties: { street: "文三路", housenumber: "90" },
        },
        {
          geometry: { coordinates: [121, 31] },
          properties: { city: "杭州市" },
        },
        { geometry: { coordinates: [122, 32] }, properties: {} },
      ],
    });
    expect(places.map((place) => place.name)).toEqual([
      "文三路 90",
      "杭州市",
      "未命名地点",
    ]);
  });
});
