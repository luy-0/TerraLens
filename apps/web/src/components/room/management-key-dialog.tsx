import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Check, Copy, Eye, EyeOff, KeyRound, Loader2, RotateCw } from "lucide-react";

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
import { errorMessage } from "@/lib/api/errors";
import { copyText } from "@/lib/format";

interface ManagementKeyDialogProps {
  open: boolean;
  code: string;
  onOpenChange: (open: boolean) => void;
  loadKey: (code: string) => Promise<string | null>;
  verifyKey: (code: string, managementKey: string) => Promise<void>;
}

/**
 * 房间管理 Key 弹窗。
 *
 * 新房间的管理 Key 按原值保存，打开即可查看 / 复制；旧房间只有摘要时返回
 * null，需要在当前房间用已保存的 Key 验证一次，服务端补录后即可查看。
 * 明文只在组件 state 中短暂存在，关闭弹窗或切换房间时立即清空。
 */
export function ManagementKeyDialog({
  open,
  code,
  onOpenChange,
  loadKey,
  verifyKey,
}: ManagementKeyDialogProps) {
  const [managementKey, setManagementKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [revealed, setRevealed] = useState(true);
  const [copied, setCopied] = useState(false);
  const [legacyKey, setLegacyKey] = useState("");
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  // 当前弹窗 / 房间 / 加载代次：关闭、换房、重试或卸载都会让旧回包失效。
  const generationRef = useRef(0);
  // 验证请求代次：重新加载或再次提交后，只接受最新一次验证的结果。
  const submitRef = useRef(0);
  const copyTimerRef = useRef<number | null>(null);

  const clearCopyTimer = useCallback(() => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const generation = ++generationRef.current;
    submitRef.current += 1;
    let active = true;
    clearCopyTimer();
    setLoading(true);
    setManagementKey(null);
    setLoadError(null);
    setVerifyError(null);
    setLegacyKey("");
    setVerifying(false);
    setCopied(false);
    setRevealed(true);
    void loadKey(code)
      .then((value) => {
        if (active && generation === generationRef.current) {
          setManagementKey(value);
        }
      })
      .catch((error) => {
        if (active && generation === generationRef.current) {
          setLoadError(errorMessage(error));
        }
      })
      .finally(() => {
        if (active && generation === generationRef.current) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
      clearCopyTimer();
      if (generation === generationRef.current) {
        generationRef.current += 1;
        submitRef.current += 1;
      }
    };
  }, [open, code, loadKey, reloadToken, clearCopyTimer]);

  useEffect(() => {
    if (open) return;
    // 关闭 / 卸载后让所有在途结果失效，且不保留任何明文或旧房间状态。
    generationRef.current += 1;
    submitRef.current += 1;
    clearCopyTimer();
    setManagementKey(null);
    setLoading(false);
    setLoadError(null);
    setLegacyKey("");
    setVerifyError(null);
    setVerifying(false);
    setCopied(false);
  }, [open, clearCopyTimer]);

  const copyKey = async () => {
    if (!managementKey) return;
    if (!(await copyText(managementKey))) {
      setVerifyError("复制失败，请手动选择文本复制。");
      return;
    }
    setVerifyError(null);
    clearCopyTimer();
    setCopied(true);
    copyTimerRef.current = window.setTimeout(() => {
      copyTimerRef.current = null;
      setCopied(false);
    }, 1600);
  };

  const submitLegacyKey = async (event: FormEvent) => {
    event.preventDefault();
    const value = legacyKey.trim();
    if (!value) {
      setVerifyError("请输入管理 Key。");
      return;
    }
    const generation = generationRef.current;
    const request = ++submitRef.current;
    const isCurrent = () =>
      generation === generationRef.current && request === submitRef.current;
    setVerifying(true);
    setVerifyError(null);
    try {
      await verifyKey(code, value);
      if (!isCurrent()) return;
      const loaded = await loadKey(code);
      if (!isCurrent()) return;
      setManagementKey(loaded);
      setLegacyKey("");
      setRevealed(true);
      if (loaded === null) {
        setLoadError("验证成功，但暂时无法读取管理 Key，请重试。");
      }
    } catch (error) {
      if (!isCurrent()) return;
      setVerifyError(errorMessage(error));
    } finally {
      if (isCurrent()) setVerifying(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="size-4" />
            房间管理 Key
          </DialogTitle>
          <DialogDescription>
            房间 {code} 的管理 Key，可在这里查看和复制。
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <p className="text-muted-foreground flex items-center gap-2 text-sm">
            <Loader2 className="size-4 animate-spin" />
            正在读取管理 Key…
          </p>
        ) : loadError ? (
          <div className="space-y-3">
            <p className="text-destructive text-sm">{loadError}</p>
            <Button
              type="button"
              variant="outline"
              onClick={() => setReloadToken((value) => value + 1)}
              className="gap-1.5"
            >
              <RotateCw />
              重试
            </Button>
          </div>
        ) : managementKey ? (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="management-key-value">管理 Key</Label>
              <div className="flex gap-2">
                <Input
                  id="management-key-value"
                  readOnly
                  type={revealed ? "text" : "password"}
                  value={managementKey}
                  onFocus={(event) => event.currentTarget.select()}
                  className="font-mono text-xs"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() => setRevealed((value) => !value)}
                  aria-label={revealed ? "隐藏管理 Key" : "显示管理 Key"}
                >
                  {revealed ? <EyeOff /> : <Eye />}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() => void copyKey()}
                  aria-label="复制管理 Key"
                >
                  {copied ? <Check /> : <Copy />}
                </Button>
              </div>
            </div>
            {verifyError && <p className="text-destructive text-xs">{verifyError}</p>}
            <p className="text-muted-foreground text-xs leading-relaxed">
              持有此 Key 的人可以进入主持人视角。请只保存在主持人自己的设备或离线记录中。
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-muted-foreground text-sm leading-relaxed">
              此房间创建较早，请输入已保存的管理 Key 验证一次，之后可在这里查看。
            </p>
            <form className="space-y-3" onSubmit={(event) => void submitLegacyKey(event)}>
              <div className="space-y-1.5">
                <Label htmlFor="legacy-management-key">管理 Key</Label>
                <Input
                  id="legacy-management-key"
                  type="password"
                  value={legacyKey}
                  onChange={(event) => {
                    setLegacyKey(event.target.value);
                    setVerifyError(null);
                  }}
                  autoComplete="off"
                  placeholder="粘贴创建房间时保存的 Key"
                  autoFocus
                />
              </div>
              {verifyError && <p className="text-destructive text-xs">{verifyError}</p>}
              <Button type="submit" className="w-full" disabled={verifying}>
                {verifying && <Loader2 className="animate-spin" />}
                验证并查看
              </Button>
            </form>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
