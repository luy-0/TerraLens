import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ImagePlus,
  Loader2,
  MapPin,
  RotateCcw,
  Upload,
} from "lucide-react";

import { LocationPicker } from "@/components/map/location-picker";
import { InlineNotice } from "@/components/app/form-error";
import { ImagePanel } from "@/components/room/image-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/api/errors";
import type {
  Coordinates,
  Question,
  QuestionStatus,
} from "@/lib/api/types";
import {
  IMAGE_ACCEPTED_MEDIA_TYPES,
  MAX_IMAGE_BYTES,
  MAX_IMAGE_LABEL,
} from "@/lib/api/types";
import { formatCoordinates, statusLabel } from "@/lib/format";
import { cn } from "@/lib/utils";

type Props = {
  roomCode: string;
  question: Question | null;
  open: boolean;
  locked?: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: (question: Question) => void;
};

type GpsState = "idle" | "reading" | "found" | "missing";

export function QuestionEditorDialog({
  roomCode,
  question,
  open,
  locked = false,
  onOpenChange,
  onSaved,
}: Props) {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [imageId, setImageId] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [gpsState, setGpsState] = useState<GpsState>("idle");

  const [name, setName] = useState("");
  const [answer, setAnswer] = useState<Coordinates | null>(null);
  const [latText, setLatText] = useState("");
  const [lonText, setLonText] = useState("");
  const [focus, setFocus] = useState<Coordinates | null>(null);

  const [description, setDescription] = useState("");
  const [note, setNote] = useState("");
  const [tagsText, setTagsText] = useState("");

  const [saving, setSaving] = useState<QuestionStatus | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !question) return;
    setImageId(question.imageId);
    setImageUrl(question.imageUrl);
    setPreviewUrl(null);
    setUploadError(null);
    setGpsState("idle");
    setName(question.locationName ?? "");
    setAnswer(question.answer);
    setLatText(question.answer ? String(question.answer.lat) : "");
    setLonText(question.answer ? String(question.answer.lon) : "");
    setFocus(question.answer);
    setDescription(question.description);
    setNote(question.note);
    setTagsText(question.tags.join(", "));
    setFormError(null);
    setSaving(null);
  }, [open, question?.id, question]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const replacePreview = (file: File) => {
    const url = URL.createObjectURL(file);
    setPreviewUrl((previous) => {
      if (previous) URL.revokeObjectURL(previous);
      return url;
    });
  };

  const handleFile = async (file: File) => {
    setUploadError(null);
    setFormError(null);
    if (!(IMAGE_ACCEPTED_MEDIA_TYPES as readonly string[]).includes(file.type)) {
      setUploadError("仅支持 JPEG、PNG 或 WebP 图片。");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setUploadError(`图片不能超过 ${MAX_IMAGE_LABEL}。`);
      return;
    }

    replacePreview(file);
    setUploading(true);
    setGpsState("reading");

    try {
      // The server is the only EXIF GPS authority. The browser does not parse
      // or pre-fill from the file independently.
      const uploaded = await api.uploadImage(roomCode, file);
      setImageId(uploaded.id);
      setImageUrl(uploaded.url);
      if (uploaded.exifLocation) {
        setGpsState("found");
        setFocus(uploaded.exifLocation);
        setAnswer(uploaded.exifLocation);
        setLatText(String(uploaded.exifLocation.lat));
        setLonText(String(uploaded.exifLocation.lon));
      } else {
        setGpsState("missing");
      }
    } catch (error) {
      setGpsState("idle");
      setPreviewUrl((previous) => {
        if (previous) URL.revokeObjectURL(previous);
        return null;
      });
      const message = errorMessage(error);
      setUploadError(message);
      toast({ title: "图片上传失败", description: message, variant: "destructive" });
    } finally {
      setUploading(false);
    }
  };

  const setCoordinates = (coordinates: Coordinates) => {
    setAnswer(coordinates);
    setLatText(String(coordinates.lat));
    setLonText(String(coordinates.lon));
    setFormError(null);
  };

  const updateLat = (value: string) => {
    setLatText(value);
    const lat = Number(value);
    if (!value.trim() || !Number.isFinite(lat) || lat < -90 || lat > 90) return;
    const lon = answer?.lon ?? (lonText.trim() ? Number(lonText) : Number.NaN);
    if (!Number.isFinite(lon)) return;
    setAnswer({ lon, lat });
  };

  const updateLon = (value: string) => {
    setLonText(value);
    const lon = Number(value);
    if (!value.trim() || !Number.isFinite(lon) || lon < -180 || lon > 180) return;
    const lat = answer?.lat ?? (latText.trim() ? Number(latText) : Number.NaN);
    if (!Number.isFinite(lat)) return;
    setAnswer({ lon, lat });
  };

  const parsedTags = tagsText
    .split(/[,，]/)
    .map((tag) => tag.trim())
    .filter(Boolean)
    .slice(0, 20);

  const readyCandidate = Boolean(
    imageUrl &&
      name.trim() &&
      answer &&
      Number.isFinite(answer.lat) &&
      Number.isFinite(answer.lon),
  );

  const save = async (status: QuestionStatus) => {
    if (!question) return;
    setFormError(null);
    if (status === "ready" && !readyCandidate) {
      setFormError(
        "设为就绪需要图片、地点名称和答案坐标。地图选点或读取照片位置后再保存。",
      );
      return;
    }
    if (status === "ready" && answer && !name.trim()) {
      setFormError("请填写地点名称。");
      return;
    }
    setSaving(status);
    try {
      const updated = await api.updateQuestion(roomCode, question.id, {
        imageId: imageId ?? undefined,
        status,
        locationName: name.trim() || null,
        answer: answer ?? null,
        description: description.trim(),
        note: note.trim(),
        tags: parsedTags,
      });
      toast({
        title: status === "ready" ? "题目已就绪" : "草稿已保存",
        variant: "success",
      });
      onSaved(updated);
      onOpenChange(false);
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setSaving(null);
    }
  };

  if (!question) return null;

  const currentStatus = question.status;
  const shownImage = previewUrl ?? imageUrl;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="scroll-thin max-h-[95dvh] max-w-5xl gap-0 overflow-y-auto p-0">
        <div className="bg-background/95 sticky top-0 z-10 border-b px-5 py-4 pr-14 backdrop-blur sm:px-6">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              编辑题目
              <Badge variant={currentStatus === "ready" ? "success" : "muted"}>
                {statusLabel(currentStatus)}
              </Badge>
              {locked && <Badge variant="warning">本场已锁定</Badge>}
            </DialogTitle>
            <DialogDescription>
              一张图片对应一个标准地点。玩家答题时看不到地点名称、地点简介、备注和坐标。
            </DialogDescription>
          </DialogHeader>
        </div>

        <div className="grid gap-5 px-5 py-5 sm:px-6 lg:grid-cols-2">
          <div className="space-y-5">
            <section className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label>景区图片</Label>
                {shownImage && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={locked || uploading}
                    className="h-7 gap-1.5 px-2 text-xs"
                  >
                    <RotateCcw className="size-3.5" />
                    更换
                  </Button>
                )}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                disabled={locked || uploading}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void handleFile(file);
                  event.target.value = "";
                }}
              />
              <div
                role="button"
                tabIndex={0}
                onClick={() => {
                  if (!locked && !uploading) fileInputRef.current?.click();
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    if (!locked && !uploading) fileInputRef.current?.click();
                  }
                }}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  if (locked || uploading) return;
                  const file = event.dataTransfer.files?.[0];
                  if (file) void handleFile(file);
                }}
                className={cn(
                  "group relative block w-full cursor-pointer overflow-hidden rounded-lg border border-dashed outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30",
                  locked && "cursor-not-allowed opacity-80",
                )}
              >
                {shownImage ? (
                  <ImagePanel
                    src={shownImage}
                    alt="题目图片预览"
                    className="aspect-[16/10] rounded-lg border-0"
                  />
                ) : (
                  <div className="bg-muted/30 hover:bg-muted/50 flex aspect-[16/10] flex-col items-center justify-center gap-2 transition-colors">
                    <span className="bg-background text-muted-foreground flex size-10 items-center justify-center rounded-full border shadow-sm">
                      <ImagePlus className="size-5" />
                    </span>
                    <p className="text-sm font-medium">上传一张景区图片</p>
                    <p className="text-muted-foreground text-xs">
                      点击或拖入文件 · 最大 {MAX_IMAGE_LABEL}
                    </p>
                  </div>
                )}
                {uploading && (
                  <div className="bg-background/70 absolute inset-0 flex items-center justify-center gap-2 text-sm backdrop-blur-sm">
                    <Loader2 className="size-4 animate-spin" />
                    正在上传
                  </div>
                )}
              </div>
              {uploadError && (
                <p className="text-destructive text-xs">{uploadError}</p>
              )}
              {gpsState === "reading" && (
                <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
                  <Loader2 className="size-3.5 animate-spin" />
                  正在读取照片位置信息
                </p>
              )}
              {gpsState === "found" && (
                <p className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="size-3.5" />
                  已读取照片位置信息，请核对
                </p>
              )}
              {gpsState === "missing" && (
                <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
                  <MapPin className="size-3.5" />
                  照片未包含位置信息，请手动选点
                </p>
              )}
            </section>

            <div className="space-y-2">
              <Label htmlFor="q-description">地点简介（可选）</Label>
              <Textarea
                id="q-description"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="可选，例如“位于西湖白堤东端，始建于唐代”。仅在公布答案后显示，支持 Markdown。"
                disabled={locked}
                rows={3}
                maxLength={1000}
              />
              <p className="text-muted-foreground text-[11px]">
                答题与准备阶段不显示；公布答案后与地点名称一起展示，支持标题、列表、强调和链接。
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="q-tags">标签</Label>
                <Input
                  id="q-tags"
                  value={tagsText}
                  onChange={(event) => setTagsText(event.target.value)}
                  placeholder="世界遗产, 山地"
                  disabled={locked}
                />
                <div className="flex flex-wrap gap-1">
                  {parsedTags.map((tag) => (
                    <Badge key={tag} variant="secondary">
                      {tag}
                    </Badge>
                  ))}
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="q-note">内部备注</Label>
                <Input
                  id="q-note"
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder="仅房主可见"
                  disabled={locked}
                  maxLength={4000}
                />
              </div>
            </div>
          </div>

          <div className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="q-name">
                地点名称 <span className="text-destructive">*</span>
              </Label>
              <Input
                id="q-name"
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setFormError(null);
                }}
                placeholder="例如：西湖断桥"
                disabled={locked}
                maxLength={80}
              />
              <p className="text-muted-foreground text-[11px]">
                结果页会展示这个名称，请填写准确、可读的地点。
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>
                  答案位置 <span className="text-destructive">*</span>
                </Label>
                {answer && (
                  <span className="text-muted-foreground font-mono text-[11px]">
                    {formatCoordinates(answer.lon, answer.lat)}
                  </span>
                )}
              </div>
              <LocationPicker
                value={answer}
                onChange={locked ? undefined : setCoordinates}
                focus={focus}
                disabled={locked}
                className="h-64 sm:h-72"
                hint={
                  answer
                    ? "拖动标记或点击地图可修正答案位置"
                    : "点击地图放置答案位置，或读取照片位置"
                }
              />
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label htmlFor="q-lat" className="text-[11px]">
                    纬度
                  </Label>
                  <Input
                    id="q-lat"
                    value={latText}
                    onChange={(event) => updateLat(event.target.value)}
                    inputMode="decimal"
                    placeholder="WGS84 纬度"
                    disabled={locked}
                    className="font-mono text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="q-lon" className="text-[11px]">
                    经度
                  </Label>
                  <Input
                    id="q-lon"
                    value={lonText}
                    onChange={(event) => updateLon(event.target.value)}
                    inputMode="decimal"
                    placeholder="WGS84 经度"
                    disabled={locked}
                    className="font-mono text-xs"
                  />
                </div>
              </div>
              <p className="text-muted-foreground text-[11px]">
                答案不会出现在玩家答题视图中。
              </p>
            </div>

            {uploadError || formError ? null : (
              <InlineNotice tone="default">
                <Upload className="mt-0.5 size-4" />
                <span className="col-start-2 text-xs leading-relaxed">
                  保存为就绪后，该题才会进入本场选题。进行中的赛次会锁定题目内容。
                </span>
              </InlineNotice>
            )}
          </div>
        </div>

        {formError && (
          <div className="px-5 sm:px-6">
            <InlineNotice tone="warning">
              <span className="col-start-2">{formError}</span>
            </InlineNotice>
          </div>
        )}

        <div className="bg-background/95 sticky bottom-0 flex flex-col-reverse gap-2 border-t px-5 py-4 backdrop-blur sm:flex-row sm:justify-end sm:px-6">
          <Button
            type="button"
            variant="outline"
            onClick={() => void save("draft")}
            disabled={locked || saving !== null || uploading}
          >
            {saving === "draft" && <Loader2 className="animate-spin" />}
            保存草稿
          </Button>
          <Button
            type="button"
            onClick={() => void save("ready")}
            disabled={locked || saving !== null || uploading || !readyCandidate}
            title={
              readyCandidate
                ? undefined
                : "需要图片、地点名称和答案坐标"
            }
          >
            {saving === "ready" && <Loader2 className="animate-spin" />}
            保存并设为就绪
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
