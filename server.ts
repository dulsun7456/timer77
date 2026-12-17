import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AccuracyTier, AttemptRecord, GameMode, PlayerProfile } from './src/types/game.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const TARGET_CS = 777;
const CLOSE_STREAK_THRESHOLD_CS = 10;
const MAX_PLAYER_NAME_LENGTH = 16;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_MODES: ReadonlySet<string> = new Set(['classic', 'blind', 'rush']);

interface PlayerRow {
  id: string;
  name: string;
  created_at: string;
  total_attempts: number;
  perfect_count: number;
  best_abs_delta_cs: number | null;
  best_time_cs: number | null;
  current_close_streak: number;
  best_close_streak: number;
  best_rush_total_error_cs: number | null;
}

interface AttemptRow {
  id: string;
  player_id: string | null;
  player_name: string;
  mode: GameMode;
  elapsed_ms: number;
  stopped_cs: number;
  delta_cs: number;
  tier: AccuracyTier;
  created_at: string;
}

function getSupabaseClient(): SupabaseClient | null {
  const url =
    process.env.SUPABASE_URL?.trim() ||
    process.env.VITE_SUPABASE_URL?.trim();
  const key =
    process.env.SUPABASE_ANON_KEY?.trim() ||
    process.env.SUPABASE_PUBLISHABLE_KEY?.trim() ||
    process.env.VITE_SUPABASE_ANON_KEY?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!url || !key) return null;
  let normalizedUrl = url;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    if (parsed.hostname.endsWith('.supabase.co')) {
      normalizedUrl = parsed.origin;
    }
  } catch {
    return null;
  }

  return createClient(normalizedUrl, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

function computeTier(deltaCs: number): AccuracyTier {
  const abs = Math.abs(deltaCs);
  if (abs === 0) return 'PERFECT';
  if (abs <= 3) return 'ALMOST';
  if (abs <= 10) return 'GREAT';
  if (abs <= 30) return 'GOOD';
  return 'MISS';
}

function mapPlayerRow(row: PlayerRow): PlayerProfile {
  return {
    id: row.id,
    name: row.name,
    createdAt: new Date(row.created_at).getTime(),
    stats: {
      totalAttempts: row.total_attempts,
      perfectCount: row.perfect_count,
      bestAbsDeltaCs: row.best_abs_delta_cs,
      bestTimeCs: row.best_time_cs,
      currentCloseStreak: row.current_close_streak,
      bestCloseStreak: row.best_close_streak,
      bestRushTotalErrorCs: row.best_rush_total_error_cs,
    },
  };
}

function mapAttemptRow(row: AttemptRow): AttemptRecord {
  return {
    id: row.id,
    playerId: row.player_id,
    playerName: row.player_name,
    mode: row.mode,
    elapsedMs: row.elapsed_ms,
    stoppedCs: row.stopped_cs,
    deltaCs: row.delta_cs,
    tier: row.tier,
    timestamp: new Date(row.created_at).getTime(),
  };
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '32kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/state', async (_req, res) => {
    const rawUrl =
      process.env.SUPABASE_URL?.trim() ||
      process.env.VITE_SUPABASE_URL?.trim();
    if (rawUrl) {
      try {
        const parsed = new URL(rawUrl);
        if (parsed.hostname === 'supabase.com' || parsed.hostname.endsWith('.supabase.com')) {
          res.status(200).json({
            configured: true,
            schemaReady: false,
            configIssue: 'unreachable-url',
            error:
              'SUPABASE_URL에 대시보드 주소가 입력되었습니다. Project Settings → Data API의 Project URL(https://xxxxx.supabase.co)을 입력해 주세요.',
            players: [],
            history: [],
          });
          return;
        }
      } catch {
        res.status(200).json({
          configured: true,
          schemaReady: false,
          configIssue: 'unreachable-url',
          error:
            'SUPABASE_URL 형식이 올바르지 않습니다. https://xxxxx.supabase.co 형태로 입력해 주세요.',
          players: [],
          history: [],
        });
        return;
      }
    }

    const supabase = getSupabaseClient();
    if (!supabase) {
      res.json({ configured: false, schemaReady: false, players: [], history: [] });
      return;
    }

    try {
      const [playersRes, attemptsRes] = await Promise.all([
        supabase
          .from('players')
          .select(
            'id, name, created_at, total_attempts, perfect_count, best_abs_delta_cs, best_time_cs, current_close_streak, best_close_streak, best_rush_total_error_cs'
          )
          .order('created_at', { ascending: true })
          .limit(200),
        supabase
          .from('attempts')
          .select(
            'id, player_id, player_name, mode, elapsed_ms, stopped_cs, delta_cs, tier, created_at'
          )
          .order('created_at', { ascending: false })
          .limit(100),
      ]);

      if (playersRes.error || attemptsRes.error) {
        const err = playersRes.error || attemptsRes.error;
        const status = playersRes.error ? playersRes.status : attemptsRes.status;
        const errCode = err?.code || '';
        const errMsg = err?.message || '';

        // 42P01 / PGRST205: table missing; 42501: RLS policy missing for anon key
        if (errCode === '42P01' || errCode === 'PGRST205' || errCode === '42501') {
          res.json({ configured: true, schemaReady: false, players: [], history: [] });
          return;
        }

        if (
          status === 401 ||
          /invalid api key|jwt|no api key|unauthorized/i.test(errMsg)
        ) {
          res.status(200).json({
            configured: true,
            schemaReady: false,
            configIssue: 'invalid-key',
            error:
              'Supabase API 키(SUPABASE_ANON_KEY)가 올바르지 않습니다. Project Settings → API Keys의 Publishable/anon 키를 확인해 주세요.',
            players: [],
            history: [],
          });
          return;
        }

        if (
          status === 404 ||
          /fetch failed|enotfound|econnrefused|unexpected token/i.test(errMsg)
        ) {
          const safeHint =
            status === 404
              ? 'HTTP 404 (경로 확인 필요)'
              : errMsg.slice(0, 80).replace(/https?:\/\/\S+/gi, '[URL]');
          res.status(200).json({
            configured: true,
            schemaReady: false,
            configIssue: 'unreachable-url',
            error: `Supabase Project URL에 연결할 수 없습니다(${safeHint}). SUPABASE_URL(https://xxxxx.supabase.co)을 확인해 주세요.`,
            players: [],
            history: [],
          });
          return;
        }

        res.status(200).json({
          configured: true,
          schemaReady: false,
          configIssue: 'db-error',
          error: `데이터베이스 조회 중 오류가 발생했습니다.${errCode ? ` (코드: ${errCode})` : ''}`,
          players: [],
          history: [],
        });
        return;
      }

      const players = (playersRes.data as PlayerRow[]).map(mapPlayerRow);
      const history = (attemptsRes.data as AttemptRow[]).map(mapAttemptRow);

      res.json({
        configured: true,
        schemaReady: true,
        players,
        history,
      });
    } catch (err) {
      console.error('Unexpected /api/state error:', err);
      res.status(500).json({ error: '서버 오류가 발생했습니다.' });
    }
  });

  app.post('/api/players', async (req, res) => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      res.status(503).json({ error: 'Supabase가 아직 설정되지 않았습니다.' });
      return;
    }

    const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!rawName || rawName.length > MAX_PLAYER_NAME_LENGTH) {
      res.status(400).json({ error: '플레이어 이름은 1~16자로 입력해 주세요.' });
      return;
    }

    try {
      const escapedForIlike = rawName.replace(/[\\%_]/g, '\\$&');
      const existing = await supabase
        .from('players')
        .select('id, name')
        .ilike('name', escapedForIlike)
        .limit(1);

      if (existing.error) {
        console.error('Supabase player check error:', existing.error.message);
        res.status(500).json({ error: '플레이어 확인 중 오류가 발생했습니다.' });
        return;
      }

      if (existing.data && existing.data.length > 0) {
        res.status(409).json({ error: '이미 등록된 플레이어 이름입니다.' });
        return;
      }

      const inserted = await supabase
        .from('players')
        .insert({ name: rawName })
        .select(
          'id, name, created_at, total_attempts, perfect_count, best_abs_delta_cs, best_time_cs, current_close_streak, best_close_streak, best_rush_total_error_cs'
        )
        .single();

      if (inserted.error || !inserted.data) {
        if (inserted.error?.code === '23505') {
          res.status(409).json({ error: '이미 등록된 플레이어 이름입니다.' });
          return;
        }
        console.error('Supabase player insert error:', inserted.error?.message);
        res.status(500).json({ error: '플레이어 등록에 실패했습니다.' });
        return;
      }

      res.status(201).json({ player: mapPlayerRow(inserted.data as PlayerRow) });
    } catch (err) {
      console.error('Unexpected /api/players error:', err);
      res.status(500).json({ error: '서버 오류가 발생했습니다.' });
    }
  });

  app.delete('/api/players/:id', async (req, res) => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      res.status(503).json({ error: 'Supabase가 아직 설정되지 않았습니다.' });
      return;
    }

    const playerId = req.params.id;
    if (!UUID_REGEX.test(playerId)) {
      res.status(400).json({ error: '올바르지 않은 플레이어 ID입니다.' });
      return;
    }

    try {
      const deleted = await supabase
        .from('players')
        .delete()
        .eq('id', playerId);

      if (deleted.error) {
        console.error('Supabase player delete error:', deleted.error.message);
        res.status(500).json({ error: '플레이어 삭제에 실패했습니다.' });
        return;
      }

      res.json({ ok: true });
    } catch (err) {
      console.error('Unexpected DELETE /api/players error:', err);
      res.status(500).json({ error: '서버 오류가 발생했습니다.' });
    }
  });

  app.post('/api/attempts', async (req, res) => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      res.status(503).json({ error: 'Supabase가 아직 설정되지 않았습니다.' });
      return;
    }

    const rawPlayerId = req.body?.playerId;
    const playerId =
      typeof rawPlayerId === 'string' && rawPlayerId.length > 0 ? rawPlayerId : null;
    if (playerId !== null && !UUID_REGEX.test(playerId)) {
      res.status(400).json({ error: '올바르지 않은 플레이어 ID입니다.' });
      return;
    }

    const mode = req.body?.mode;
    if (typeof mode !== 'string' || !VALID_MODES.has(mode)) {
      res.status(400).json({ error: '올바르지 않은 게임 모드입니다.' });
      return;
    }

    const elapsedMs = Number(req.body?.elapsedMs);
    const stoppedCs = Number(req.body?.stoppedCs);
    if (
      !Number.isFinite(elapsedMs) ||
      elapsedMs < 0 ||
      elapsedMs > 15000 ||
      !Number.isInteger(stoppedCs) ||
      stoppedCs < 0 ||
      stoppedCs > 1500
    ) {
      res.status(400).json({ error: '유효하지 않은 기록 값입니다.' });
      return;
    }

    const rawRushErr = req.body?.rushTotalErrorCs;
    const rushTotalErrorCs =
      rawRushErr === null || rawRushErr === undefined ? null : Number(rawRushErr);
    if (
      rushTotalErrorCs !== null &&
      (!Number.isInteger(rushTotalErrorCs) ||
        rushTotalErrorCs < 0 ||
        rushTotalErrorCs > 4500)
    ) {
      res.status(400).json({ error: '유효하지 않은 러시 오차 값입니다.' });
      return;
    }

    // Recompute delta and tier authoritatively on server
    const deltaCs = stoppedCs - TARGET_CS;
    const absDelta = Math.abs(deltaCs);
    const tier = computeTier(deltaCs);

    try {
      let playerName = '게스트';
      let updatedPlayer: PlayerProfile | null = null;

      if (playerId !== null) {
        const playerRes = await supabase
          .from('players')
          .select(
            'id, name, created_at, total_attempts, perfect_count, best_abs_delta_cs, best_time_cs, current_close_streak, best_close_streak, best_rush_total_error_cs'
          )
          .eq('id', playerId)
          .single();

        if (playerRes.error || !playerRes.data) {
          res.status(404).json({ error: '등록된 플레이어를 찾을 수 없습니다.' });
          return;
        }

        const row = playerRes.data as PlayerRow;
        playerName = row.name;

        const isBetter =
          row.best_abs_delta_cs === null || absDelta < row.best_abs_delta_cs;
        const isClose = absDelta <= CLOSE_STREAK_THRESHOLD_CS;
        const nextStreak = isClose ? row.current_close_streak + 1 : 0;
        const nextBestRush =
          rushTotalErrorCs !== null &&
          (row.best_rush_total_error_cs === null ||
            rushTotalErrorCs < row.best_rush_total_error_cs)
            ? rushTotalErrorCs
            : row.best_rush_total_error_cs;

        const updateRes = await supabase
          .from('players')
          .update({
            total_attempts: row.total_attempts + 1,
            perfect_count: row.perfect_count + (tier === 'PERFECT' ? 1 : 0),
            best_abs_delta_cs: isBetter ? absDelta : row.best_abs_delta_cs,
            best_time_cs: isBetter ? stoppedCs : row.best_time_cs,
            current_close_streak: nextStreak,
            best_close_streak: Math.max(row.best_close_streak, nextStreak),
            best_rush_total_error_cs: nextBestRush,
          })
          .eq('id', playerId)
          .select(
            'id, name, created_at, total_attempts, perfect_count, best_abs_delta_cs, best_time_cs, current_close_streak, best_close_streak, best_rush_total_error_cs'
          )
          .single();

        if (updateRes.error || !updateRes.data) {
          console.error('Supabase player stats update error:', updateRes.error?.message);
          res.status(500).json({ error: '플레이어 통계 저장에 실패했습니다.' });
          return;
        }

        updatedPlayer = mapPlayerRow(updateRes.data as PlayerRow);
      }

      const attemptInsert = await supabase
        .from('attempts')
        .insert({
          player_id: playerId,
          player_name: playerName,
          mode,
          elapsed_ms: Math.round(elapsedMs),
          stopped_cs: stoppedCs,
          delta_cs: deltaCs,
          tier,
        })
        .select(
          'id, player_id, player_name, mode, elapsed_ms, stopped_cs, delta_cs, tier, created_at'
        )
        .single();

      if (attemptInsert.error || !attemptInsert.data) {
        console.error('Supabase attempt insert error:', attemptInsert.error?.message);
        res.status(500).json({ error: '시도 기록 저장에 실패했습니다.' });
        return;
      }

      res.status(201).json({
        attempt: mapAttemptRow(attemptInsert.data as AttemptRow),
        player: updatedPlayer,
      });
    } catch (err) {
      console.error('Unexpected /api/attempts error:', err);
      res.status(500).json({ error: '서버 오류가 발생했습니다.' });
    }
  });

  app.post('/api/reset', async (_req, res) => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      res.status(503).json({ error: 'Supabase가 아직 설정되지 않았습니다.' });
      return;
    }

    try {
      const delAttempts = await supabase
        .from('attempts')
        .delete()
        .neq('id', '00000000-0000-0000-0000-000000000000');

      if (delAttempts.error) {
        console.error('Supabase reset attempts error:', delAttempts.error.message);
        res.status(500).json({ error: '기록 초기화에 실패했습니다.' });
        return;
      }

      const delPlayers = await supabase
        .from('players')
        .delete()
        .neq('id', '00000000-0000-0000-0000-000000000000');

      if (delPlayers.error) {
        console.error('Supabase reset players error:', delPlayers.error.message);
        res.status(500).json({ error: '플레이어 초기화에 실패했습니다.' });
        return;
      }

      res.json({ ok: true });
    } catch (err) {
      console.error('Unexpected /api/reset error:', err);
      res.status(500).json({ error: '서버 오류가 발생했습니다.' });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`7.77 Chrono server listening on http://0.0.0.0:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
