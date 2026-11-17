import { useState } from "react";
import { LocationPicker, type MapPoint } from "@/components/map/location-picker";
import { Button } from "@/components/ui/button";
import { formatCoordinates, formatDistance, formatScore } from "@/lib/format";
import { evaluateGuess, formatScoreFormula, type GeoCoordinates } from "@/lib/scoring";

export function ScoringTestPanel({ decayMeters, valid }: { decayMeters: number; valid: boolean }) {
  const [points, setPoints] = useState<[GeoCoordinates | null, GeoCoordinates | null]>([null, null]);
  const [active, setActive] = useState<0 | 1>(0);
  const result = valid && points[0] && points[1] ? evaluateGuess(points[0], points[1], decayMeters) : null;
  const markers: MapPoint[] = points.flatMap((point, index) => point ? [{
    id: index === active ? "selection" : `point-${index}`,
    coordinates: point,
    label: index === 0 ? "A 点" : "B 点",
    number: index + 1,
    tone: index === 0 ? "correct" as const : "pick" as const,
  }] : []);
  return <div className="space-y-3">
    <p className="text-muted-foreground text-xs leading-relaxed">先选 A 点，再选 B 点；选择下方按钮可重新定位任一点。修改上方 D 值立即更新得分，点击保存设置后才用于正式比赛。</p>
    <div className="flex flex-wrap gap-2">
      {([0, 1] as const).map(index => <Button key={index} size="sm" variant={active === index ? "default" : "outline"} onClick={() => setActive(index)}>选择 {index === 0 ? "A" : "B"} 点</Button>)}
      <Button size="sm" variant="ghost" onClick={() => { setPoints([null, null]); setActive(0); }}>清空两点</Button>
    </div>
    <LocationPicker value={points[active]} markers={markers} onChange={point => {
      setPoints(current => active === 0 ? [point, current[1]] : [current[0], point]);
      if (active === 0 && !points[1]) setActive(1);
    }} className="h-80" citySearchEnabled hint={`点击地图选择 ${active === 0 ? "A" : "B"} 点`} />
    <div className="text-muted-foreground space-y-1 text-xs">
      {points.map((point, index) => <p key={index}>{index === 0 ? "A" : "B"} 点：{point ? formatCoordinates(point.lon, point.lat) : "尚未选择"}</p>)}
    </div>
    <div aria-live="polite" className="rounded-lg border bg-muted/30 p-3">
      {result ? <><p className="flex items-center justify-between text-sm"><span>两点距离 {formatDistance(result.distanceKm)}</span><strong className="text-primary text-xl">{formatScore(result.score)}</strong></p><p className="mt-2 break-words font-mono text-xs">{formatScoreFormula(result.distanceMeters, result.score, decayMeters)}</p></> : <p className="text-muted-foreground text-xs">{valid ? "在地图上选取两点后，实时显示距离和得分。" : "请先输入有效的 D 值。"}</p>}
    </div>
  </div>;
}
