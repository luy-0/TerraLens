# ADR 2026-11-14：图片上传、EXIF 与图片访问授权

- **状态：已接受并实现。**
- **日期：2026-11-14。**
- **关联：`docs/adr/2026-11-14-integration-boundaries.md`；独立图片权限审计 `apps/server/test/pm-image-access.test.ts`。**

## 决策

1. 上传使用原始二进制请求体（`POST /api/rooms/:joinCode/images`），不采用 multipart；前端直接 `fetch` 图片文件并设置 `Content-Type`。
2. 仅接受 `image/jpeg`、`image/png`、`image/webp`；最大 15 MiB；解码像素默认上限 40,000,000（`MAX_IMAGE_PIXELS` 可调）。超限、伪格式、空内容、损坏图片分别返回明确错误。
3. 先读取原图元数据，再用 exifr 提取 EXIF GPS；用 sharp 按 EXIF Orientation 自动旋转，最长边缩到 2048，输出 WebP（quality 82），不保留 EXIF/GPS/XMP。只保存展示图，不保存原图到公开目录。
4. 展示图文件名使用资源 UUID（`<id>.webp`），保存到 `STORAGE_DIR`；数据库记录相对路径、媒体类型、字节数、宽高。`/api/images/:id` 由服务端读取，不使用静态目录。
5. 图片访问必须授权，资源 ID 不可猜只是辅助：
   - 房间管理员：本房间上传的 asset，或本房间任一题目引用的 asset（复制房间共享同一文件）；
   - 已加入玩家：`finished` 赛次全部题目；`answering` / `question_result` 仅当前题及此前已结算题；未来题不可读；
   - waiting、未加入、无关房间：拒绝，返回 404 `image_not_found` 以避免确认资源存在。
6. 复制房间共享 `image_assets`，不复制文件；题目归属新房间，因此新房间房主可读共享 asset，源房间房主重新登录后仍可读；无关房主不可读。
7. 图片不属于“玩家 DTO”之外的泄露面：上传响应可含 EXIF 提取坐标（仅管理端），玩家只拿展示图 URL。

## 偏离 / 澄清

- 初始技术方案只写“展示图移除 EXIF、文件存持久化目录”，未明确图片读取授权。独立图片权限审计要求按房间与赛次进度授权，本 ADR 将该要求落为强制边界；这是更严格的安全实现，不改变产品功能。
- 图片处理尺寸上限 2048、WebP quality 82、40MP 为技术默认值，未在 PM 决策中固定；均记录在 contracts 常量 / 环境配置。
- 未实现图片清理 / 孤儿资源回收；上传后未建题的图片会保留。MVP 接受，列入剩余事项。

## 验证

- `apps/server/test/images.test.ts`：GPS 提取、Orientation/缩放、WebP、EXIF 移除、格式、大小、像素上限。
- `apps/server/test/pm-image-access.test.ts`：准备图、跨房间、未加入、waiting、未来题、历史赛次、复制共享 asset。
