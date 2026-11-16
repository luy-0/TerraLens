import {
  createHash,
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';

export function newEntityId(): string {
  return randomUUID();
}

/** 高熵不透明会话 token；数据库中只保存其 SHA-256 摘要。 */
export function newSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

/** 房间管理 Key；原值保存在房间表，主持人可在管理页再次查看。 */
export function newManagementKey(): string {
  return randomBytes(32).toString('base64url');
}

/** 六位数字房间号，保留前导零。 */
export function newJoinCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export function hashSecret(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function constantTimeEqualHex(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  const a = Buffer.from(left, 'hex');
  const b = Buffer.from(right, 'hex');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function constantTimeEqualText(left: string, right: string): boolean {
  const a = Buffer.from(left, 'utf8');
  const b = Buffer.from(right, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function newDefaultNickname(): string {
  return `玩家-${randomBytes(2).toString('hex').toUpperCase()}`;
}
