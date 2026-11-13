import type { Place } from "@/types";

type Seed = {
  name: string;
  detail: string;
  coordinates: [number, number];
  kind: string;
  aliases?: string;
};

const seeds: Seed[] = [
  { name: "北京", detail: "北京市 · 中国", coordinates: [116.4074, 39.9042], kind: "城市", aliases: "beijing" },
  { name: "上海", detail: "上海市 · 中国", coordinates: [121.4737, 31.2304], kind: "城市", aliases: "shanghai" },
  { name: "广州", detail: "广东省 · 中国", coordinates: [113.2644, 23.1291], kind: "城市", aliases: "guangzhou" },
  { name: "深圳", detail: "广东省 · 中国", coordinates: [114.0579, 22.5431], kind: "城市", aliases: "shenzhen" },
  { name: "成都", detail: "四川省 · 中国", coordinates: [104.0665, 30.5728], kind: "城市", aliases: "chengdu" },
  { name: "杭州", detail: "浙江省 · 中国", coordinates: [120.1551, 30.2741], kind: "城市", aliases: "hangzhou" },
  { name: "西安", detail: "陕西省 · 中国", coordinates: [108.9398, 34.3416], kind: "城市", aliases: "xian" },
  { name: "重庆", detail: "重庆市 · 中国", coordinates: [106.5516, 29.563], kind: "城市", aliases: "chongqing" },
  { name: "武汉", detail: "湖北省 · 中国", coordinates: [114.3055, 30.5928], kind: "城市", aliases: "wuhan" },
  { name: "南京", detail: "江苏省 · 中国", coordinates: [118.7969, 32.0603], kind: "城市", aliases: "nanjing" },
  { name: "天津", detail: "天津市 · 中国", coordinates: [117.201, 39.0842], kind: "城市", aliases: "tianjin" },
  { name: "苏州", detail: "江苏省 · 中国", coordinates: [120.5853, 31.2989], kind: "城市", aliases: "suzhou" },
  { name: "长沙", detail: "湖南省 · 中国", coordinates: [112.9388, 28.2282], kind: "城市", aliases: "changsha" },
  { name: "青岛", detail: "山东省 · 中国", coordinates: [120.3826, 36.0671], kind: "城市", aliases: "qingdao" },
  { name: "厦门", detail: "福建省 · 中国", coordinates: [118.0894, 24.4798], kind: "城市", aliases: "xiamen" },
  { name: "昆明", detail: "云南省 · 中国", coordinates: [102.8329, 24.8801], kind: "城市", aliases: "kunming" },
  { name: "哈尔滨", detail: "黑龙江省 · 中国", coordinates: [126.5349, 45.8038], kind: "城市", aliases: "harbin" },
  { name: "沈阳", detail: "辽宁省 · 中国", coordinates: [123.4315, 41.8057], kind: "城市", aliases: "shenyang" },
  { name: "大连", detail: "辽宁省 · 中国", coordinates: [121.6147, 38.914], kind: "城市", aliases: "dalian" },
  { name: "郑州", detail: "河南省 · 中国", coordinates: [113.6254, 34.7466], kind: "城市", aliases: "zhengzhou" },
  { name: "济南", detail: "山东省 · 中国", coordinates: [117.1205, 36.651], kind: "城市", aliases: "jinan" },
  { name: "合肥", detail: "安徽省 · 中国", coordinates: [117.2272, 31.8206], kind: "城市", aliases: "hefei" },
  { name: "福州", detail: "福建省 · 中国", coordinates: [119.2965, 26.0745], kind: "城市", aliases: "fuzhou" },
  { name: "南昌", detail: "江西省 · 中国", coordinates: [115.8582, 28.682], kind: "城市", aliases: "nanchang" },
  { name: "贵阳", detail: "贵州省 · 中国", coordinates: [106.6302, 26.647], kind: "城市", aliases: "guiyang" },
  { name: "南宁", detail: "广西 · 中国", coordinates: [108.3669, 22.817], kind: "城市", aliases: "nanning" },
  { name: "兰州", detail: "甘肃省 · 中国", coordinates: [103.8343, 36.0611], kind: "城市", aliases: "lanzhou" },
  { name: "西宁", detail: "青海省 · 中国", coordinates: [101.7782, 36.6171], kind: "城市", aliases: "xining" },
  { name: "银川", detail: "宁夏 · 中国", coordinates: [106.2309, 38.4872], kind: "城市", aliases: "yinchuan" },
  { name: "乌鲁木齐", detail: "新疆 · 中国", coordinates: [87.6168, 43.8256], kind: "城市", aliases: "urumqi" },
  { name: "拉萨", detail: "西藏 · 中国", coordinates: [91.1409, 29.6456], kind: "城市", aliases: "lhasa" },
  { name: "海口", detail: "海南省 · 中国", coordinates: [110.1999, 20.044], kind: "城市", aliases: "haikou" },
  { name: "三亚", detail: "海南省 · 中国", coordinates: [109.5119, 18.2528], kind: "城市", aliases: "sanya" },
  { name: "呼和浩特", detail: "内蒙古 · 中国", coordinates: [111.7492, 40.8426], kind: "城市", aliases: "hohhot" },
  { name: "太原", detail: "山西省 · 中国", coordinates: [112.5489, 37.8706], kind: "城市", aliases: "taiyuan" },
  { name: "石家庄", detail: "河北省 · 中国", coordinates: [114.5149, 38.0428], kind: "城市", aliases: "shijiazhuang" },
  { name: "香港", detail: "香港特别行政区 · 中国", coordinates: [114.1694, 22.3193], kind: "城市", aliases: "hong kong" },
  { name: "澳门", detail: "澳门特别行政区 · 中国", coordinates: [113.5439, 22.1987], kind: "城市", aliases: "macau" },
  { name: "台北", detail: "台湾 · 中国", coordinates: [121.5654, 25.033], kind: "城市", aliases: "taipei" },
  { name: "天安门", detail: "东城区 · 北京市", coordinates: [116.3975, 39.9087], kind: "景点", aliases: "tiananmen" },
  { name: "故宫博物院", detail: "东城区 · 北京市", coordinates: [116.3972, 39.9163], kind: "景点", aliases: "forbidden city" },
  { name: "上海外滩", detail: "黄浦区 · 上海市", coordinates: [121.49, 31.24], kind: "景点", aliases: "the bund" },
  { name: "东方明珠", detail: "浦东新区 · 上海市", coordinates: [121.4998, 31.2397], kind: "景点", aliases: "oriental pearl" },
  { name: "杭州西湖", detail: "西湖区 · 杭州市", coordinates: [120.1431, 30.246], kind: "水系", aliases: "west lake" },
  { name: "秦始皇兵马俑", detail: "临潼区 · 西安市", coordinates: [109.2785, 34.3841], kind: "景点", aliases: "terracotta army" },
  { name: "布达拉宫", detail: "城关区 · 拉萨市", coordinates: [91.1172, 29.6578], kind: "景点", aliases: "potala palace" },
  { name: "黄鹤楼", detail: "武昌区 · 武汉市", coordinates: [114.3025, 30.545], kind: "景点", aliases: "yellow crane tower" },
  { name: "张家界国家森林公园", detail: "武陵源区 · 张家界市", coordinates: [110.4792, 29.1171], kind: "自然", aliases: "zhangjiajie" },
  { name: "九寨沟", detail: "九寨沟县 · 阿坝州", coordinates: [103.918, 33.26], kind: "自然", aliases: "jiuzhaigou" },
  { name: "黄山", detail: "黄山市 · 安徽省", coordinates: [118.1667, 30.1333], kind: "自然", aliases: "mount huang" },
  { name: "泰山", detail: "泰安市 · 山东省", coordinates: [117.1, 36.25], kind: "自然", aliases: "mount tai" },
  { name: "鼓浪屿", detail: "思明区 · 厦门市", coordinates: [118.067, 24.447], kind: "景点", aliases: "gulangyu" },
  { name: "亚龙湾", detail: "吉阳区 · 三亚市", coordinates: [109.64, 18.22], kind: "自然", aliases: "yalong bay" },
  { name: "洱海", detail: "大理市 · 云南省", coordinates: [100.19, 25.78], kind: "水系", aliases: "erhai" },
  { name: "玉龙雪山", detail: "玉龙县 · 丽江市", coordinates: [100.18, 27.1], kind: "自然", aliases: "jade dragon snow mountain" },
  { name: "敦煌莫高窟", detail: "敦煌市 · 甘肃省", coordinates: [94.809, 40.042], kind: "景点", aliases: "mogao caves" },
  { name: "鸣沙山月牙泉", detail: "敦煌市 · 甘肃省", coordinates: [94.67, 40.087], kind: "自然", aliases: "crescent lake" },
  { name: "广州塔", detail: "海珠区 · 广州市", coordinates: [113.3245, 23.1065], kind: "建筑", aliases: "canton tower" },
  { name: "深圳湾公园", detail: "南山区 · 深圳市", coordinates: [113.945, 22.49], kind: "休闲", aliases: "shenzhen bay" },
  { name: "成都太古里", detail: "锦江区 · 成都市", coordinates: [104.083, 30.652], kind: "商店", aliases: "taikoo li" },
  { name: "宽窄巷子", detail: "青羊区 · 成都市", coordinates: [104.055, 30.669], kind: "景点", aliases: "kuanzhai alley" },
  { name: "洪崖洞", detail: "渝中区 · 重庆市", coordinates: [106.579, 29.562], kind: "景点", aliases: "hongyadong" },
  { name: "西安钟楼", detail: "碑林区 · 西安市", coordinates: [108.943, 34.261], kind: "建筑", aliases: "bell tower" },
  { name: "大唐不夜城", detail: "雁塔区 · 西安市", coordinates: [108.964, 34.22], kind: "景点", aliases: "datang" },
  { name: "平遥古城", detail: "平遥县 · 晋中市", coordinates: [112.176, 37.202], kind: "景点", aliases: "pingyao" },
  { name: "丽江古城", detail: "古城区 · 丽江市", coordinates: [100.234, 26.872], kind: "景点", aliases: "lijiang" },
  { name: "阳朔西街", detail: "阳朔县 · 桂林市", coordinates: [110.496, 24.778], kind: "景点", aliases: "yangshuo" },
  { name: "呼伦贝尔草原", detail: "呼伦贝尔市 · 内蒙古", coordinates: [119.765, 49.212], kind: "自然", aliases: "hulunbuir" },
  { name: "青海湖", detail: "海南州 · 青海省", coordinates: [100.15, 36.89], kind: "水系", aliases: "qinghai lake" },
  { name: "茶卡盐湖", detail: "乌兰县 · 青海省", coordinates: [99.08, 36.7], kind: "自然", aliases: "chaka salt lake" },
  { name: "长白山天池", detail: "长白山保护开发区 · 吉林省", coordinates: [128.06, 42.0], kind: "自然", aliases: "changbai" },
  { name: "漠河北极村", detail: "漠河市 · 黑龙江省", coordinates: [122.538, 52.97], kind: "自然", aliases: "mohe" },
  { name: "维多利亚港", detail: "湾仔区 · 香港", coordinates: [114.169, 22.293], kind: "水系", aliases: "victoria harbour" },
  { name: "大三巴牌坊", detail: "花地玛堂区 · 澳门", coordinates: [113.54, 22.197], kind: "建筑", aliases: "ruins of st paul" },
];

export const LOCAL_PLACES: Place[] = seeds.map((seed, index) => ({
  id: `local-${index}`,
  name: seed.name,
  detail: seed.detail,
  coordinates: seed.coordinates,
  kind: seed.kind,
  source: "local",
  aliases: seed.aliases,
}));

export function searchLocal(query: string): Place[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return LOCAL_PLACES.filter((place) => {
    const haystack = `${place.name} ${place.detail} ${place.aliases ?? ""}`.toLowerCase();
    return haystack.includes(q);
  }).slice(0, 8);
}
