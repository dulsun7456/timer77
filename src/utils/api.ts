import { AttemptRecord, GameMode, PlayerProfile } from '../types/game';

export interface RemoteStateResponse {
  configured: boolean;
  schemaReady: boolean;
  configIssue?: 'invalid-key' | 'unreachable-url' | 'db-error';
  error?: string;
  players: PlayerProfile[];
  history: AttemptRecord[];
}

export async function fetchRemoteState(): Promise<RemoteStateResponse> {
  const res = await fetch('/api/state', { cache: 'no-store' });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || '서버 상태를 불러오지 못했습니다.');
  }
  return data as RemoteStateResponse;
}

export async function createRemotePlayer(name: string): Promise<PlayerProfile> {
  const res = await fetch('/api/players', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || '플레이어 등록에 실패했습니다.');
  }
  return data.player as PlayerProfile;
}

export async function deleteRemotePlayer(playerId: string): Promise<void> {
  const res = await fetch(`/api/players/${encodeURIComponent(playerId)}`, {
    method: 'DELETE',
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || '플레이어 삭제에 실패했습니다.');
  }
}

export async function saveRemoteAttempt(payload: {
  playerId: string | null;
  mode: GameMode;
  elapsedMs: number;
  stoppedCs: number;
  rushTotalErrorCs: number | null;
}): Promise<{ attempt: AttemptRecord; player: PlayerProfile | null }> {
  const res = await fetch('/api/attempts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || '기록 저장에 실패했습니다.');
  }
  return data as { attempt: AttemptRecord; player: PlayerProfile | null };
}

export async function resetRemoteRecords(): Promise<void> {
  const res = await fetch('/api/reset', { method: 'POST' });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || '기록 초기화에 실패했습니다.');
  }
}
