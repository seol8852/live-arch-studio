# Live Arch Studio

AI 에이전트(Antigravity, Codex 등)와 함께 작업할 때 **코드 구조의 변화와 실행 흐름을 실시간으로 시각화**하는 포터블 플러그인 & 웹 대시보드입니다.  
외부 npm 의존성 없이 **순수 Node.js (v18+) 내장 모듈**로 동작하며, 시각화 실행 중 AI 토큰을 사용하지 않습니다.

---

## 주요 기능

- **3가지 아키텍처 뷰**: 레이어 스윔레인(`Layered`), 실시간 물리 스프링(`Force`), 결합도·변경 열기(`Heatmap`) + 노드 드래그 및 미니맵
- **양방향 연쇄 영향권(Blast Radius)**: 모듈 클릭 시 상위 호출자(`Upstream`, Cyan)와 하위 의존성(`Downstream`, Violet)을 분리 하이라이트하고 데이터 패킷 애니메이션 표시
- **딥 코드 인텔리전스**: `export` 함수·클래스·상수 심볼 추출, 순환 참조(Circular Dependency) 탐지, 핫스팟 진단
- **5단계 에이전트 하네스 파이프라인**: `01 컨텍스트 → 02 스킬·계획 → 03 코드 실행 → 04 하네스 검증 ↺ 05 자동 복구` 상태 표시 및 최근 작업 동선(Breadcrumb)
- **하이브리드 지원**: 안티그래비티 사이드 패널(MCP App) + 브라우저 웹 대시보드(SSE)

---

## 1줄 설치 (안티그래비티 사이드 패널)

> 사전 준비: **Node.js v18 이상** (`npm install` 불필요)

### Windows (PowerShell)
```powershell
git clone <YOUR_REPO_URL> "$env:USERPROFILE\.gemini\config\plugins\live-arch"
```

### macOS / Linux
```bash
git clone <YOUR_REPO_URL> ~/.gemini/config/plugins/live-arch
```

설치 후 안티그래비티 우측 보조 패널 상단 **`+` 버튼 → `Live Arch`**를 클릭하면 바로 열립니다.  
업데이트할 때는 해당 폴더에서 `git pull`만 실행하면 됩니다.

---

## 외부 브라우저 / 코덱스(Codex)와 함께 사용

```powershell
# 기본 데모 프로젝트 실행 (http://127.0.0.1:4321)
npm start

# 원하는 프로젝트 폴더 실시간 감시
node server/web-server.mjs --workspace "C:\path\to\your-project" --port 4321
```

---

## (선택) 안티그래비티 훅으로 도구 호출까지 정밀 추적

추적할 프로젝트의 `.agents/hooks.json`에 아래를 추가하면 파일 변경뿐 아니라 `read_file`, `edit_file`, `run_command` 등 에이전트 작업 단계까지 실시간 타임라인에 기록됩니다.

```json
{
  "live-arch-tracker": {
    "PostToolUse": [
      {
        "matcher": "write_file|edit_file|read_file|run_command",
        "hooks": [
          {
            "type": "command",
            "command": "node ~/.gemini/config/plugins/live-arch/hooks/track-hook.mjs",
            "timeout": 5
          }
        ]
      }
    ]
  }
}
```
