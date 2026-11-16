import { describe, expect, it } from "vitest";

import {
  normalizeCitySearchPlaces,
  searchCities,
  shouldEnableCitySearch,
  shouldEnablePreciseSearch,
  type CitySearchPlace,
} from "./city-search";

const places: CitySearchPlace[] = [
  {
    id: "hz",
    code: "330100",
    name: "杭州市",
    province: "浙江",
    provinceCode: "330000",
    kind: "prefecture-city",
    lon: 120.15,
    lat: 30.28,
    aliases: ["杭州", "浙江杭州"],
  },
  {
    id: "hu",
    code: "330500",
    name: "湖州市",
    province: "浙江",
    provinceCode: "330000",
    kind: "prefecture-city",
    lon: 120.09,
    lat: 30.89,
    aliases: ["湖州"],
  },
  {
    id: "cd",
    code: "510100",
    name: "成都市",
    province: "四川",
    provinceCode: "510000",
    kind: "prefecture-city",
    lon: 104.07,
    lat: 30.67,
    aliases: ["成都", "蓉城", "HANGZHOU-TEST"],
  },
  {
    id: "bj",
    code: "110000",
    name: "北京市",
    province: "北京",
    provinceCode: "110000",
    kind: "municipality",
    lon: 116.4,
    lat: 39.9,
    aliases: ["北京"],
  },
];

describe("searchCities", () => {
  it("空查询与纯空白返回空结果，由 UI 显示输入提示", () => {
    expect(searchCities(places, "")).toEqual([]);
    expect(searchCities(places, "   ")).toEqual([]);
  });

  it("按城市名精确 / 前缀 / 包含匹配，并只返回一次同一城市", () => {
    const exact = searchCities(places, "杭州市");
    expect(exact).toHaveLength(1);
    expect(exact[0]).toMatchObject({ match: "name", rank: 0 });
    expect(exact[0]?.place.id).toBe("hz");

    const partial = searchCities(places, "州");
    expect(partial.map((result) => result.place.id)).toEqual(["hz", "hu"]);
    expect(partial.every((result) => result.match === "name")).toBe(true);
  });

  it("按省份匹配并展示该省城市", () => {
    const sichuan = searchCities(places, "四川");
    expect(sichuan.map((result) => result.place.id)).toEqual(["cd"]);
    expect(sichuan[0]?.match).toBe("province");

    // 真实清单的别名常带省份（如“浙江杭州”），因此浙江查询会先命中别名，
    // 但仍应返回省内城市，不因匹配类别不同而漏结果。
    const zhejiang = searchCities(places, "浙江");
    expect(zhejiang.map((result) => result.place.id)).toEqual(["hz", "hu"]);
  });

  it("按 aliases 匹配（含大小写与空白规范化）", () => {
    expect(searchCities(places, "蓉城")[0]?.place.id).toBe("cd");
    expect(searchCities(places, "  hangzhou-test ")[0]?.place.id).toBe("cd");
  });

  it("无结果返回空数组，limit 生效", () => {
    expect(searchCities(places, "不存在的地名")).toEqual([]);
    const limited = searchCities(places, "州", 1);
    expect(limited.map((result) => result.place.id)).toEqual(["hz"]);
    expect(searchCities(places, "州", 0)).toEqual([]);
  });
});

describe("normalizeCitySearchPlaces", () => {
  it("丢弃结构不完整记录、按 id 去重并过滤非法别名", () => {
    const normalized = normalizeCitySearchPlaces([
      null,
      { id: "ok", name: "测试市", province: "测试省", lon: 100, lat: 30 },
      { id: "ok", name: "重复市", province: "测试省", lon: 100, lat: 30 },
      { id: "bad-lon", name: "坏市", province: "测试省", lon: 200, lat: 30 },
      { id: "no-name", province: "测试省", lon: 100, lat: 30 },
      {
        id: "aliases",
        code: "123",
        name: "别名市",
        province: "测试省",
        provinceCode: "120",
        kind: "city",
        lon: 101,
        lat: 31,
        aliases: ["有效", "  ", 3],
      },
    ]);
    expect(normalized).toHaveLength(2);
    expect(normalized[0]).toMatchObject({
      id: "ok",
      code: "ok",
      provinceCode: "",
      kind: "city",
      aliases: [],
    });
    expect(normalized[1]).toMatchObject({
      id: "aliases",
      code: "123",
      aliases: ["有效"],
    });
  });

  it("非数组输入返回空数组", () => {
    expect(normalizeCitySearchPlaces(null)).toEqual([]);
    expect(normalizeCitySearchPlaces({})).toEqual([]);
  });
});

describe("shouldEnableCitySearch", () => {
  it("只有赛次开启且允许作答时为 true", () => {
    expect(shouldEnableCitySearch(true, true)).toBe(true);
    // 准备期 / 倒计时结束 / 本题结果：canAnswer=false。
    expect(shouldEnableCitySearch(true, false)).toBe(false);
    // 房主未开启。
    expect(shouldEnableCitySearch(false, true)).toBe(false);
    expect(shouldEnableCitySearch(false, false)).toBe(false);
  });
});

describe("shouldEnablePreciseSearch", () => {
  it("必须同时满足城市搜索、精确搜索与可作答", () => {
    expect(shouldEnablePreciseSearch(true, true, true)).toBe(true);
    expect(shouldEnablePreciseSearch(true, true, false)).toBe(false);
    // 精确搜索必定包含城市搜索：city=false 时不生效。
    expect(shouldEnablePreciseSearch(false, true, true)).toBe(false);
    expect(shouldEnablePreciseSearch(true, false, true)).toBe(false);
    expect(shouldEnablePreciseSearch(false, false, false)).toBe(false);
  });
});
