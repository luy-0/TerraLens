#!/usr/bin/env node
/**
 * 生成 apps/web/src/data/city-search-places.json（城市搜索离线清单）。
 *
 * 数据来源：阿里云 DataV 行政区划公开数据（areas_v3）
 *   - 省级列表：https://geo.datav.aliyun.com/areas_v3/bound/100000_full.json
 *   - 省级下辖：https://geo.datav.aliyun.com/areas_v3/bound/<adcode>_full.json
 *
 * 口径（详见 docs/data/city-search-places.md）：
 *   - 只取 properties.level === "city" 的条目作为地级行政区；
 *   - 过滤省直辖县级单位（六位码形如 4190xx / 4290xx / 4690xx / 6590xx），
 *     它们不是地级市，不能用 name 里带“市”冒充；
 *   - 北京/天津/上海/重庆 4 个直辖市在 DataV 下钻后只剩 district，
 *     因此用省级点位单条表示，kind = "municipality"；
 *   - 香港/澳门 DataV 下钻只有 district，台湾 DataV 无 v3 市级下钻
 *     （areas_v3/.../710000_full.json 返回 404）：这三地仍会被采集并在审计中
 *     以 kind = "special-administrative-region" / "province" 统计，但**不写入交付文件**，
 *     因为产品范围只收地级市与直辖市。
 *
 * 交付范围（硬约束）：最终 JSON 只含 OUTPUT_KINDS = prefecture-city + municipality，
 *   即 293 个地级市 + 4 个直辖市 = 297 条。自治州 / 地区 / 盟 / 港澳 / 台湾
 *   一律过滤，不进入主 JSON；过滤数量仍在审计输出中留痕。
 *   这样重跑脚本不会把自治州、地区、盟、港澳、台湾“复活”进交付文件。
 *
 * 坐标基准：DataV 的 center 为 GCJ-02（火星坐标）。
 *   本脚本用标准 GCJ-02 正变换做不动点迭代反算得到 WGS-84，
 *   并对结果做一次正变换往返校验（打印最大误差）。
 *   迭代反算的数学误差约 1e-9 度；但 GCJ-02 偏移模型本身对中国境内
 *   约 1~2 米量级，故本清单坐标仅用于“城市级聚焦”，不是精确行政中心。
 *
 * 用法：
 *   node scripts/generate-city-search-places.mjs            # 生成 + 审计
 *   node scripts/generate-city-search-places.mjs --offline   # 只用本地缓存
 *   node scripts/generate-city-search-places.mjs --audit-only
 *   node scripts/generate-city-search-places.mjs --check     # 与现有文件比对
 *   node scripts/generate-city-search-places.mjs --strict    # 数量基准不符即失败
 *
 * 仅使用 Node 标准库，无第三方依赖。原始 GeoJSON 只落在临时缓存目录，不入库。
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const DEFAULT_OUT = path.join(REPO_ROOT, 'apps/web/src/data/city-search-places.json');
const DEFAULT_CACHE_DIR = path.join(tmpdir(), 'terralens-city-catalog-raw');

const PROVINCE_URL = 'https://geo.datav.aliyun.com/areas_v3/bound/100000_full.json';
const PROVINCE_FULL_URL = (code) =>
  `https://geo.datav.aliyun.com/areas_v3/bound/${code}_full.json`;

const DATA_SOURCE_NOTE =
  '阿里云 DataV 行政区划公开数据 areas_v3（含 GCJ-02 center，已反算为 WGS-84）';

/** 直辖市（DataV 省级 feature，无 level=city 下钻） */
const MUNICIPALITIES = new Set(['110000', '120000', '310000', '500000']);
/** 特别行政区（DataV 下钻只有 district） */
const SAR = new Set(['810000', '820000']);
/** 台湾省：DataV 无 v3 市级下钻，只保留省级点位 */
const TAIWAN = '710000';
/** 省直辖县级单位前缀：不是地级行政区，必须过滤 */
const PROVINCE_DIRECT_COUNTY_PREFIXES = ['4190', '4290', '4690', '6590'];

/** 原始来源可能出现的全部 kind（用于审计原始采集结果） */
const KINDS = new Set([
  'prefecture-city', // 地级市
  'autonomous-prefecture', // 自治州
  'prefecture', // 地区
  'league', // 盟
  'municipality', // 直辖市
  'special-administrative-region', // 特别行政区
  'province', // 省级点位（台湾，粒度更粗）
]);

/** 交付范围：产品只要地级市与直辖市，其他地级行政区不进主 JSON */
const OUTPUT_KINDS = new Set(['prefecture-city', 'municipality']);

/**
 * 基准：
 *   - 原始来源口径：293 地级市 + 7 地区 + 30 自治州 + 3 盟 = 333 地级行政区；
 *   - 交付口径：293 地级市 + 4 直辖市 = 297 条。
 */
const BASELINE = {
  rawPrefectureLevelTotal: 333,
  prefectureCities: 293,
  municipalities: 4,
  outputTotal: 297,
};

/**
 * 自治州中文短名（去掉民族名）。显式列出，避免正则误伤
 * （例如“克孜勒苏柯尔克孜自治州”截民族名会得到错误的“克孜勒苏”之外的串）。
 */
const SHORT_NAME_OVERRIDES = {
  延边朝鲜族自治州: '延边',
  恩施土家族苗族自治州: '恩施',
  湘西土家族苗族自治州: '湘西',
  阿坝藏族羌族自治州: '阿坝',
  甘孜藏族自治州: '甘孜',
  凉山彝族自治州: '凉山',
  黔西南布依族苗族自治州: '黔西南',
  黔东南苗族侗族自治州: '黔东南',
  黔南布依族苗族自治州: '黔南',
  楚雄彝族自治州: '楚雄',
  红河哈尼族彝族自治州: '红河',
  文山壮族苗族自治州: '文山',
  西双版纳傣族自治州: '西双版纳',
  大理白族自治州: '大理',
  德宏傣族景颇族自治州: '德宏',
  怒江傈僳族自治州: '怒江',
  迪庆藏族自治州: '迪庆',
  临夏回族自治州: '临夏',
  甘南藏族自治州: '甘南',
  海北藏族自治州: '海北',
  黄南藏族自治州: '黄南',
  海南藏族自治州: '海南',
  果洛藏族自治州: '果洛',
  玉树藏族自治州: '玉树',
  海西蒙古族藏族自治州: '海西',
  昌吉回族自治州: '昌吉',
  博尔塔拉蒙古自治州: '博尔塔拉',
  巴音郭楞蒙古自治州: '巴音郭楞',
  克孜勒苏柯尔克孜自治州: '克孜勒苏',
  伊犁哈萨克自治州: '伊犁',
};

/** 常见口语简称，仅补少量确定项（港澳台条目已被交付过滤，故不再补别名） */
const EXTRA_ALIASES = {
  'cn-150100': ['呼市'],
  'cn-650100': ['乌市'],
};

const PROVINCE_SUFFIXES = ['壮族自治区', '回族自治区', '维吾尔自治区', '特别行政区', '自治区', '省', '市'];

// ---------------------------------------------------------------------------
// GCJ-02 <-> WGS-84
// ---------------------------------------------------------------------------
const GCJ_A = 6378245.0;
const GCJ_EE = 0.00669342162296594323;
const DEG = Math.PI / 180;

function gcjOutOfChina(lon, lat) {
  return !(lon > 73.66 && lon < 135.05 && lat > 3.86 && lat < 53.55);
}

function transformLat(x, y) {
  let ret =
    -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(y * Math.PI) + 40.0 * Math.sin((y / 3.0) * Math.PI)) * 2.0) / 3.0;
  ret += ((160.0 * Math.sin((y / 12.0) * Math.PI) + 320 * Math.sin((y * Math.PI) / 30.0)) * 2.0) / 3.0;
  return ret;
}

function transformLon(x, y) {
  let ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(x * Math.PI) + 40.0 * Math.sin((x / 3.0) * Math.PI)) * 2.0) / 3.0;
  ret += ((150.0 * Math.sin((x / 12.0) * Math.PI) + 300.0 * Math.sin((x / 30.0) * Math.PI)) * 2.0) / 3.0;
  return ret;
}

/** WGS-84 -> GCJ-02（标准公开算法） */
export function wgs84ToGcj02(lon, lat) {
  if (gcjOutOfChina(lon, lat)) return [lon, lat];
  let dLat = transformLat(lon - 105.0, lat - 35.0);
  let dLon = transformLon(lon - 105.0, lat - 35.0);
  const radLat = lat * DEG;
  let magic = Math.sin(radLat);
  magic = 1 - GCJ_EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / (((GCJ_A * (1 - GCJ_EE)) / (magic * sqrtMagic)) * Math.PI);
  dLon = (dLon * 180.0) / ((GCJ_A / sqrtMagic) * Math.cos(radLat) * Math.PI);
  return [lon + dLon, lat + dLat];
}

/**
 * GCJ-02 -> WGS-84：对正变换做不动点迭代（无闭式解）。
 * 返回 [lon, lat]（WGS-84）。
 */
export function gcj02ToWgs84(lon, lat) {
  if (gcjOutOfChina(lon, lat)) return [lon, lat];
  let wLon = lon;
  let wLat = lat;
  for (let i = 0; i < 30; i += 1) {
    const [gLon, gLat] = wgs84ToGcj02(wLon, wLat);
    const dLon = gLon - lon;
    const dLat = gLat - lat;
    if (Math.abs(dLon) < 1e-10 && Math.abs(dLat) < 1e-10) break;
    wLon -= dLon;
    wLat -= dLat;
  }
  return [wLon, wLat];
}

// ---------------------------------------------------------------------------
// 抓取（带缓存、有限重试）
// ---------------------------------------------------------------------------
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchJson(url, { cacheFile, offline, attempts = 3 } = {}) {
  if (cacheFile && existsSync(cacheFile)) {
    return JSON.parse(await readFile(cacheFile, 'utf8'));
  }
  if (offline) {
    throw new Error(`离线模式缺少缓存文件：${cacheFile ?? url}`);
  }
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(45_000),
        headers: { accept: 'application/json' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
      const text = await res.text();
      if (!text.trimStart().startsWith('{')) {
        throw new Error(`非 JSON 响应（可能 404/错误页）：${url}`);
      }
      const json = JSON.parse(text);
      if (cacheFile) {
        await mkdir(path.dirname(cacheFile), { recursive: true });
        await writeFile(cacheFile, text);
      }
      return json;
    } catch (error) {
      lastError = error;
      if (attempt < attempts) await sleep(1500 * attempt);
    }
  }
  throw new Error(`抓取失败（已重试 ${attempts} 次）：${url} -> ${lastError?.message}`);
}

// ---------------------------------------------------------------------------
// 名称 / kind 处理
// ---------------------------------------------------------------------------
function shortProvinceName(name) {
  for (const suffix of PROVINCE_SUFFIXES) {
    if (name.endsWith(suffix)) return name.slice(0, -suffix.length);
  }
  return name;
}

function shortPlaceName(name) {
  if (SHORT_NAME_OVERRIDES[name]) return SHORT_NAME_OVERRIDES[name];
  for (const suffix of ['自治州', '地区', '林区', '特别行政区', '盟', '省', '市']) {
    if (name.endsWith(suffix) && name.length > suffix.length) {
      return name.slice(0, -suffix.length);
    }
  }
  return name;
}

function classifyKind(name) {
  if (name.endsWith('自治州')) return 'autonomous-prefecture';
  if (name.endsWith('地区') || name.endsWith('林区')) return 'prefecture';
  if (name.endsWith('盟')) return 'league';
  if (name.endsWith('市')) return 'prefecture-city';
  throw new Error(`无法判定的地级行政区名称：${name}`);
}

function isProvinceDirectCounty(code, name = '') {
  if (name.includes('直辖县级')) return true;
  return PROVINCE_DIRECT_COUNTY_PREFIXES.some((prefix) => String(code).startsWith(prefix));
}

function buildAliases({ name, short, provinceShort }) {
  const aliases = new Set([short]);
  if (provinceShort && provinceShort !== short) aliases.add(`${provinceShort}${short}`);
  if (provinceShort && short.length >= 2 && name.includes(short)) aliases.add(short);
  aliases.delete(name);
  return [...aliases].filter((alias) => typeof alias === 'string' && alias.length > 0);
}

function round6(value) {
  return Math.round(value * 1e6) / 1e6;
}

function pickCenter(props, label) {
  const point = Array.isArray(props.center) && props.center.length === 2 ? props.center : props.centroid;
  if (!Array.isArray(point) || point.length !== 2) {
    throw new Error(`缺少 center/centroid：${label}`);
  }
  const [lon, lat] = point.map(Number);
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
    throw new Error(`坐标非法：${label} -> ${JSON.stringify(point)}`);
  }
  return [lon, lat];
}

// ---------------------------------------------------------------------------
// 主流程
// ---------------------------------------------------------------------------
function parseArgs(argv) {
  const options = { out: DEFAULT_OUT, cacheDir: DEFAULT_CACHE_DIR, offline: false, auditOnly: false, check: false, strict: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--offline') options.offline = true;
    else if (arg === '--audit-only') options.auditOnly = true;
    else if (arg === '--check') options.check = true;
    else if (arg === '--strict') options.strict = true;
    else if (arg === '--out') options.out = path.resolve(argv[++i]);
    else if (arg === '--cache') options.cacheDir = path.resolve(argv[++i]);
    else if (arg === '--help' || arg === '-h') {
      console.log(
        'usage: node scripts/generate-city-search-places.mjs [--offline] [--audit-only] [--check] [--strict] [--out <file>] [--cache <dir>]',
      );
      process.exit(0);
    } else {
      throw new Error(`未知参数：${arg}`);
    }
  }
  return options;
}

async function collectPlaces(options) {
  const provinceCache = path.join(options.cacheDir, '100000_full.json');
  const country = await fetchJson(PROVINCE_URL, { cacheFile: provinceCache, offline: options.offline });
  const provinces = (country.features ?? [])
    .map((feature) => feature.properties)
    .filter((props) => props && props.level === 'province' && typeof props.adcode === 'number');

  if (provinces.length < 30) {
    throw new Error(`省级数量异常：${provinces.length}`);
  }

  const places = [];
  const skipped = [];
  let roundTripMaxDeg = 0;

  const pushPlace = ({ code, name, provinceName, provinceCode, kind, center, extraAliases = [] }) => {
    const [gcjLon, gcjLat] = center;
    const [wgsLon, wgsLat] = gcj02ToWgs84(gcjLon, gcjLat);
    const [checkLon, checkLat] = wgs84ToGcj02(wgsLon, wgsLat);
    roundTripMaxDeg = Math.max(roundTripMaxDeg, Math.abs(checkLon - gcjLon), Math.abs(checkLat - gcjLat));

    const short = shortPlaceName(name);
    const provinceShort = shortProvinceName(provinceName);
    const aliases = buildAliases({ name, short, provinceShort });
    for (const alias of extraAliases) if (alias !== name) aliases.push(alias);

    places.push({
      id: `cn-${code}`,
      code: String(code),
      name,
      province: provinceShort,
      provinceCode: String(provinceCode),
      kind,
      lon: round6(wgsLon),
      lat: round6(wgsLat),
      aliases: [...new Set(aliases)],
    });
  };

  for (const province of provinces) {
    const provinceCode = String(province.adcode);
    const provinceName = province.name;

    if (MUNICIPALITIES.has(provinceCode) || SAR.has(provinceCode) || provinceCode === TAIWAN) {
      const kind = MUNICIPALITIES.has(provinceCode)
        ? 'municipality'
        : SAR.has(provinceCode)
          ? 'special-administrative-region'
          : 'province';
      pushPlace({
        code: provinceCode,
        name: provinceName,
        provinceName,
        provinceCode,
        kind,
        center: pickCenter(province, provinceName),
        extraAliases: EXTRA_ALIASES[`cn-${provinceCode}`] ?? [],
      });
      continue;
    }

    const cacheFile = path.join(options.cacheDir, `${provinceCode}_full.json`);
    const detail = await fetchJson(PROVINCE_FULL_URL(provinceCode), {
      cacheFile,
      offline: options.offline,
    });
    const cityFeatures = (detail.features ?? []).filter((f) => f.properties?.level === 'city');
    if (cityFeatures.length === 0) {
      throw new Error(`省级下钻没有 level=city：${provinceCode} ${provinceName}`);
    }

    for (const feature of cityFeatures) {
      const props = feature.properties;
      const code = String(props.adcode);
      if (isProvinceDirectCounty(code, props.name)) {
        skipped.push({ code, name: props.name, province: provinceName, reason: '省直辖县级单位' });
        continue;
      }
      let kind;
      try {
        kind = classifyKind(props.name);
      } catch (error) {
        skipped.push({ code, name: props.name, province: provinceName, reason: '未知 naming' });
        throw error;
      }
      pushPlace({
        code,
        name: props.name,
        provinceName,
        provinceCode,
        kind,
        center: pickCenter(props, `${provinceName}/${props.name}`),
      });
    }
  }

  places.sort((a, b) => (a.code === b.code ? a.name.localeCompare(b.name, 'zh') : a.code.localeCompare(b.code)));
  return { allPlaces: places, skipped, roundTripMaxDeg, provinceCount: provinces.length };
}

/** 交付过滤：只保留地级市与直辖市，其余地级行政区不进主 JSON */
function filterDeliverable(allPlaces) {
  const kept = allPlaces.filter((place) => OUTPUT_KINDS.has(place.kind));
  const dropped = allPlaces.filter((place) => !OUTPUT_KINDS.has(place.kind));
  return { kept, dropped };
}

function audit({ allPlaces, places, dropped, skipped, roundTripMaxDeg }) {
  const errors = [];
  const seenIds = new Set();
  const seenCodes = new Set();
  const kindCounts = {};
  const provinceCounts = new Map();
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;

  const requiredStringFields = ['id', 'code', 'name', 'province', 'provinceCode', 'kind'];

  for (const place of places) {
    for (const field of requiredStringFields) {
      if (typeof place[field] !== 'string' || place[field].length === 0) {
        errors.push(`字段 ${field} 非法：${JSON.stringify(place)}`);
      }
    }
    if (!/^\d{6}$/.test(place.code)) errors.push(`code 非六位：${place.code}`);
    if (place.id !== `cn-${place.code}`) errors.push(`id 与 code 不一致：${place.id} / ${place.code}`);
    if (!/^\d{6}$/.test(place.provinceCode)) errors.push(`provinceCode 非六位：${place.provinceCode}`);
    if (!KINDS.has(place.kind)) errors.push(`未知 kind：${place.kind}`);
    if (!OUTPUT_KINDS.has(place.kind)) errors.push(`交付文件出现非交付 kind：${place.kind} ${place.id}`);
    if (typeof place.lon !== 'number' || typeof place.lat !== 'number') {
      errors.push(`坐标类型非法：${place.id}`);
    } else {
      if (!(place.lon >= 70 && place.lon <= 140)) errors.push(`lon 越界：${place.id} ${place.lon}`);
      if (!(place.lat >= 0 && place.lat <= 56)) errors.push(`lat 越界：${place.id} ${place.lat}`);
      minLon = Math.min(minLon, place.lon);
      maxLon = Math.max(maxLon, place.lon);
      minLat = Math.min(minLat, place.lat);
      maxLat = Math.max(maxLat, place.lat);
    }
    if (!Array.isArray(place.aliases) || place.aliases.length === 0) {
      errors.push(`aliases 为空：${place.id}`);
    } else {
      for (const alias of place.aliases) {
        if (typeof alias !== 'string' || alias.trim().length === 0) {
          errors.push(`alias 非法：${place.id} ${JSON.stringify(alias)}`);
        }
      }
    }
    if (seenIds.has(place.id)) errors.push(`id 重复：${place.id}`);
    if (seenCodes.has(place.code)) errors.push(`code 重复：${place.code}`);
    seenIds.add(place.id);
    seenCodes.add(place.code);

    kindCounts[place.kind] = (kindCounts[place.kind] ?? 0) + 1;
    const key = `${place.provinceCode} ${place.province}`;
    if (!provinceCounts.has(key)) provinceCounts.set(key, []);
    provinceCounts.get(key).push(place.kind);
  }

  const mainlandKinds = new Set(['prefecture-city', 'autonomous-prefecture', 'prefecture', 'league']);
  const rawKindCounts = {};
  for (const place of allPlaces) rawKindCounts[place.kind] = (rawKindCounts[place.kind] ?? 0) + 1;
  const rawMainlandPrefectureLevel = allPlaces.filter((p) => mainlandKinds.has(p.kind)).length;
  const prefectureCities = places.filter((p) => p.kind === 'prefecture-city').length;
  const municipalities = places.filter((p) => p.kind === 'municipality').length;

  // --- 原始来源审计：反映 DataV 当日真实内容（包含不在交付范围的地级行政区） ---
  if (rawMainlandPrefectureLevel !== BASELINE.rawPrefectureLevelTotal) {
    errors.push(
      `原始来源大陆地级行政区总数 ${rawMainlandPrefectureLevel} != 基准 ${BASELINE.rawPrefectureLevelTotal}`,
    );
  }

  // --- 交付审计：只允许 prefecture-city + municipality ---
  if (places.length !== BASELINE.outputTotal) {
    errors.push(`交付总条数 ${places.length} != 基准 ${BASELINE.outputTotal}`);
  }
  if (prefectureCities !== BASELINE.prefectureCities) {
    errors.push(`交付地级市数量 ${prefectureCities} != 基准 ${BASELINE.prefectureCities}`);
  }
  if (municipalities !== BASELINE.municipalities) {
    errors.push(`交付直辖市数量 ${municipalities} != 基准 ${BASELINE.municipalities}`);
  }
  const strayKinds = Object.keys(kindCounts).filter((kind) => !OUTPUT_KINDS.has(kind));
  if (strayKinds.length > 0) {
    errors.push(`交付文件含非交付 kind：${strayKinds.join(', ')}`);
  }

  const lines = [];
  lines.push(`交付主 JSON 条数：${places.length}（基准 ${BASELINE.outputTotal}）`);
  lines.push(
    `交付 kind 统计：${Object.entries(kindCounts)
      .sort((a, b) => b[1] - a[1])
      .map(([kind, count]) => `${kind}=${count}`)
      .join('  ')}`,
  );
  lines.push(
    `原始来源（过滤前）总条数：${allPlaces.length}；kind 统计：${Object.entries(rawKindCounts)
      .sort((a, b) => b[1] - a[1])
      .map(([kind, count]) => `${kind}=${count}`)
      .join('  ')}`,
  );
  lines.push(
    `原始来源大陆地级行政区（不含直辖市/港澳台）：${rawMainlandPrefectureLevel}（基准 ${BASELINE.rawPrefectureLevelTotal}）`,
  );
  if (dropped.length > 0) {
    const droppedByKind = {};
    for (const place of dropped) droppedByKind[place.kind] = (droppedByKind[place.kind] ?? 0) + 1;
    lines.push(
      `已按交付范围过滤 ${dropped.length} 条（仅保留 prefecture-city + municipality）：${Object.entries(
        droppedByKind,
      )
        .sort((a, b) => b[1] - a[1])
        .map(([kind, count]) => `${kind}=${count}`)
        .join('  ')}`,
    );
    lines.push(
      `  被过滤条目：${dropped
        .map((place) => `${place.name}(${place.code},${place.kind})`)
        .join('、')}`,
    );
  }
  lines.push(
    `坐标范围（WGS-84）：lon ${minLon.toFixed(4)} ~ ${maxLon.toFixed(4)}，lat ${minLat.toFixed(4)} ~ ${maxLat.toFixed(4)}`,
  );
  lines.push(`GCJ-02→WGS-84 往返正变换最大误差：${roundTripMaxDeg.toExponential(2)} 度（约 ${(roundTripMaxDeg * 111_000).toFixed(3)} 米）`);
  lines.push('交付条目逐省覆盖（条数 / 地级市-直辖市）：');
  for (const [key, kinds] of [...provinceCounts.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const count = (kind) => kinds.filter((k) => k === kind).length;
    const detail = `${count('prefecture-city')}-${count('municipality')}`;
    lines.push(`  ${key}：${kinds.length} / ${detail}`);
  }
  if (skipped.length > 0) {
    lines.push(`已过滤省直辖县级单位 ${skipped.length} 个：${skipped.map((s) => `${s.name}(${s.code})`).join('、')}`);
  }
  if (errors.length > 0) {
    lines.push(`校验错误 ${errors.length} 条：`);
    for (const error of errors) lines.push(`  ! ${error}`);
  } else {
    lines.push('校验：全部通过（字段类型、六位 code、唯一 id/code、坐标范围、aliases 非空、交付 kind 仅两类、297/293/4 数量基准、原始来源 333 对齐）');
  }

  return { errors, report: lines.join('\n') };
}

/** 一条一行，diff 友好且体积远小于 indent=2 */
function serialize(places) {
  const rows = places.map((place) => `  ${JSON.stringify(place)}`);
  return `[\n${rows.join(',\n')}\n]\n`;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const { allPlaces, skipped, roundTripMaxDeg } = await collectPlaces(options);
  const { kept: places, dropped } = filterDeliverable(allPlaces);
  const { errors, report } = audit({ allPlaces, places, dropped, skipped, roundTripMaxDeg });
  const text = serialize(places);

  console.log(report);
  console.log(`序列化体积：${(Buffer.byteLength(text) / 1024).toFixed(1)} KB`);

  if (options.auditOnly) {
    if (errors.length > 0) process.exitCode = 1;
    return;
  }

  if (options.check) {
    const current = existsSync(options.out) ? await readFile(options.out, 'utf8') : '';
    if (current !== text) {
      console.error(`不一致：${options.out} 需要重新生成`);
      process.exitCode = 1;
    } else {
      console.log(`一致：${options.out}`);
    }
    if (errors.length > 0) process.exitCode = 1;
    return;
  }

  if (options.strict && errors.length > 0) {
    throw new Error(`审计未通过（${errors.length} 条），未写入文件`);
  }

  await mkdir(path.dirname(options.out), { recursive: true });
  await writeFile(options.out, text);
  console.log(`已写入：${options.out}`);
  if (errors.length > 0) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.stack ?? error.message);
    process.exit(1);
  });
}
