# 7.77 크로노 — 자체 배포 가이드

정확히 7.77초에 스톱워치를 멈추는 정밀 타이밍 게임 앱입니다. Node.js(22+)와 Express 서버가 Vite 빌드 결과(`dist/`)와 `/api/*` 백엔드를 함께 제공합니다.

## 1. 사전 준비 (Supabase)
1. Supabase 프로젝트의 **SQL Editor**에서 `supabase/schema.sql` 전체 내용을 실행해 `players`, `attempts` 테이블과 RLS 정책을 생성합니다.
2. 아래 두 환경 변수를 준비합니다.
   - `SUPABASE_URL`: Project Settings → Data API의 **Project URL** (`https://xxxxx.supabase.co`)
   - `SUPABASE_ANON_KEY`: Project Settings → API Keys의 **Publishable / anon key**

## 2. Node.js 서버로 직접 실행 (VPS / Render / Railway 등)
- **요구 버전**: Node.js 22 이상
- **빌드 명령어**:
  ```bash
  npm install
  npm run build
  ```
- **실행 명령어**:
  ```bash
  NODE_ENV=production PORT=3000 SUPABASE_URL=... SUPABASE_ANON_KEY=... npm start
  ```
- 헬스체크 경로: `GET /api/health`

## 3. Docker로 배포 (Cloud Run / Fly.io / 개인 서버)
포함된 `Dockerfile`을 사용해 바로 컨테이너로 빌드·실행할 수 있습니다.
```bash
docker build -t chrono-777 .
docker run -d -p 3000:3000 \
  -e SUPABASE_URL="https://xxxxx.supabase.co" \
  -e SUPABASE_ANON_KEY="your-publishable-or-anon-key" \
  --name chrono-777 chrono-777
```

## 4. Google Cloud Run 빠른 배포 예시
```bash
gcloud run deploy chrono-777 \
  --source . \
  --allow-unauthenticated \
  --port 3000 \
  --set-env-vars SUPABASE_URL="https://xxxxx.supabase.co",SUPABASE_ANON_KEY="your-publishable-or-anon-key"
```
