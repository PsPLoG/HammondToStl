# PEDALFORM — Hammond-style pedal enclosure studio

브라우저에서 기타 이펙터용 **3D 프린팅 하몬드 유사 규격 케이스**를 설계하고, **본체·하판(+ 시험용 출력 나사) STL을 한 번에 ZIP으로 다운로드**하는 React / Three.js 웹 앱입니다.

> **상태: 기능형 프로토타입 / 치수 검증 필요.** 실제 Hammond 다이캐스트 케이스를 정확히 재현하거나, 특정 부품·프린터에서의 기계적 호환성을 보증하지 않습니다. 제품 제작 전 측정과 테스트 출력이 필요합니다.

## v0.4.5: 하판 기준 홀·도면 가이드 동기화 + 배포 테스트 안정화

- 1590B 4노브는 드릴링 스튜디오 저장 도면의 2×2 배열과 가로 34 mm·세로 27 mm 간격을 우선 적용합니다. 현재 부품과 PCB에 맞춰 배치를 검증합니다.

- **상판 가공 / 하판 가공**에서 평면 부품의 홀과 이미지 양각을 만들 판을 선택합니다. 위치는 선택한 판의 바깥쪽에서 본 도면을 기준으로 유지합니다. 측면 홀과 PCB는 기존 조립 위치를 유지합니다. STL에는 선택한 판의 홀을, 3MF에는 선택한 판의 홀과 별도 색상의 이미지 양각을 반영합니다.
- 홀끼리 실제로 겹치는 영역은 2D와 3D에서 빨간색으로 표시합니다. 부품 간섭이나 간격 위반도 홀 테두리에서 확인할 수 있습니다.
- 기본 잭은 흰색 DC-022 2.1 mm와 PJ-612A 계열 6.35 mm 참고 모델로 표시됩니다. 예전 기본 IN/OUT 모델을 사용한 프로젝트를 열면 참고 모델을 교체하며 저장한 드릴 지름과 위치는 계속 사용합니다. [DC-022 치수 도면](https://www.taydaelectronics.com/datasheets/A-2237.pdf) · [PJ-612A 모델 출처](https://wwwcmnip.3dcontentcentral.com/download-model.aspx?catalogid=171&id=3045911)
- 측면 편집에 **하판 접합면 기준 홀 중심 높이 (mm)** 입력을 추가했습니다. 하판이 본체에 닿는 면을 높이 0으로 사용하며, 실제 가공 좌표와 STL/3MF 출력은 변경하지 않습니다.
- 코너 메쉬 검증의 레이캐스트 측정점을 얇은 메시 경계에서 충분히 안쪽으로 이동해 GitHub Actions 환경에서의 불안정성을 줄였습니다.

## v0.4.4: GitHub Pages 배포 테스트 복구 + 3D 하판 위로 뒤집기

- v0.4.3의 GitHub Actions 테스트 실패는 가상 포텐셔미터의 돌출 길이를 실제 RV16 기준보다 0.5 mm 작게 만든 테스트 고정값 때문에 발생했습니다. 실제 장착축에서 바깥으로 15 mm인 원래 CAD 범위를 테스트에도 사용합니다.
- 뒤집은 상태에서 **분해도**를 켜면 하판이 케이스 위쪽으로 떨어져 보입니다. **하판**으로 하판 표시를 전환하고 **원위치**로 복귀할 수 있습니다.
- 뒤집기는 미리보기 전용이며 편집 좌표·원본 CAD·STL·3MF의 출력 방향을 바꾸지 않습니다.
- 향후 배포 실패를 막기 위해 PR 단계에서도 테스트와 빌드를 실행하도록 별도 GitHub Actions 검사 워크플로를 추가했습니다.

## v0.4.3 수정: 잭 3D 모델 표시와 포텐셔미터 회전

- 기본 박스잭 Amphenol ACJS-MHOM은 프로젝트에 포함된 실제 STEP을 로드합니다. STEP 변환 엔진의 첫 번째 CDN 접속이 실패하면 두 번째 CDN으로 재시도합니다.
- 기본 거북잭 HOOYA PJ-609BA는 원본 VRML을 함께 보관하고, 원본 삼각면 그대로 변환한 정적 메시를 로컬에서 표시해 원격 다운로드와 VRML 런타임 파서 의존성을 없앴습니다. 모델 저작권·라이선스 정보는 `public/cad/hooya/`를 참고하세요.
- 기본 Alpha RV16AF-41-15R1 포텐셔미터 CAD는 샤프트의 홀 중심을 유지한 채 장착축을 기준으로 180° 회전합니다. 선택한 부품의 속성에서 회전 각도를 조정할 수도 있습니다.
- **실제 부품 주의:** 이 Amphenol과 HOOYA 참조 모델은 각각 PJ-612A와 RPJ-303이 아닙니다. 정확한 실물 모델이 필요한 경우 별도 CAD 파일을 연결하세요.

## v0.4.2 확인 기능: 3D 코너 보강부 강조 및 로딩 오류 표시

- **실제 CSG 메쉬 테스트:** 1590A·1590B·125B·1590BB의 네 코너마다 원기둥 바로 밖과 벽 사이 점을 수직 레이캐스트하여, 본체 메쉬가 하판면(Y=0)까지 채워져 있는지 확인합니다. 기존 좌표 기반 테스트에 추가한 실제 형상 검사입니다.
- **3D 코너 보강부 강조:** 3D 미리보기 우측 위 **세 번째 아이콘(겹친 층 모양)**으로 보강부를 연두색 반투명 볼륨으로 강조/해제합니다. 이 강조 메쉬는 STL과 동일한 코너 웹 형상 생성 함수를 사용하지만 **화면 표시용 보조 레이어**이고 STL에 중복 포함되지 않습니다.
- **버전 표시:** 상단에 v0.4.2를 표시해 이전 캐시 버전과 구별합니다.
- **오류 안내:** JavaScript 화면 렌더 예외가 발생한 경우 오류 내용을 표시하고, 앱 스크립트가 아예 로드되지 않으면 기본 로딩 문구가 남습니다.

## v0.4.1 수정: 나사 기둥과 벽 사이 공간 완전 충전

- 기존 보강 직사각형이 내벽에서 0.35mm 안쪽에 멈추던 문제를 해결했습니다.
- 기둥과 벽 사이를 메우는 보강부는 **라운드 외곽선을 따라가는 단단한 코너 폴리곤**으로 모델링하며, 두 내벽 **안쪽으로 깊이 겹치도록** 연장합니다.
- 보강부는 하판 접합면에서 상판 내부 천장까지 연속됩니다. 외곽 형상보다 0.65mm 안쪽으로만 형성되어 외부 모서리는 튀어나오지 않습니다.
- 3D 프린팅에 앞서 CSG 출력 결과가 기밀한지(워터타이트), 나사 체결 강도가 충분한지 슬라이서 및 시제품으로 확인하세요.

## v0.4 화면 구성: 상단 메뉴 내비게이션

- 기존 왼쪽 세로 메뉴를 제거하고 **상단의 케이스 / 체결 방식 / 부품 추가 / 노브 프리셋 / PCB** 메뉴로 이동했습니다.
- 클릭 시 각 메뉴의 기존 컨트롤이 드롭다운으로 열립니다. 메뉴 밖 클릭 또는 Escape로 닫습니다.
- 편집 영역은 기존 왼쪽 메뉴가 차지하던 폭만큼 넓어졌고 오른쪽 부품 속성 패널은 유지됩니다.
- 작은 화면에서는 상단 5개 메뉴를 균등하게 배치하고, 드롭다운은 화면 너비에 맞춰 표시합니다.

## v0.3 추가 기능: PCB 배치, 1~6노브 프리셋, 벽 결합형 기둥

- **PCB 공간 검토:** 원하는 너비·길이·두께·높이·위치로 PCB를 추가하고 삭제합니다. 상판 2D에서 드래그하고, 3D 내부 보기에서 녹색 기판을 확인합니다. 최대 10장, JSON 저장/불러오기에도 포함됩니다. 기판은 **공간 검토용 가상 모델**이므로 케이스 STL에 포함되지 않고 전자기판 제조용 데이터도 아닙니다.
- **노브 프리셋 1~6개:** 상판 포텐셔미터만 규칙적으로 자동 배치합니다. 풋스위치·LED·잭 등 기존 부품은 보존하고 케이스 크기/간격이 충족되는 경우만 적용합니다. 작은 케이스에서 배치가 불가능하면 원래 배치를 유지하며 이유를 표시합니다.
- **전고(全高) 코너 보강:** 기존 Ø6mm M3 나사 보스와 두 인접 벽 사이를 꽉 채운 직사각형 코너 웹으로 연결하고, 보스/웹을 **하판 접합면 Y=0부터 상판 안쪽 천장까지** 늘렸습니다. 천장과 0.45mm 겹쳐 연결하고 하판 체결홀 위치는 유지합니다. 자석 모드 역시 일체형 코너를 사용합니다.
- **기본 PCB 간섭 검사:** 라운드 내벽, 기둥, 다른 기판, 내부 높이를 확인합니다. 배치 경고가 있어도 현재 설계 그대로 STL과 3MF를 내보낼 수 있습니다. 출력 전에 실제 부품 치수, 배선, 기판 고정용 스탠드오프의 여유 공간을 확인하세요.
- **출력 검증 주의:** 강화된 코너 웹과 관통홀의 CSG 결과가 워터타이트인지, 실물 나사가 얼마나 버티는지는 실제 슬라이서·3D 프린터에서 시험해야 합니다.

## 이전 개선: 하몬드형 슬림 나사 기둥

- 기존 **Ø12.4 mm 기둥 + 시험용 M4 나사** 대신 **Ø6.0 mm 기둥 + 시험용 M3×0.5 나사**를 사용합니다. 나사 중심은 1590A의 28.5 × 82.6 mm, 1590B의 50.5 × 102.1 mm 중심 간격을 기준으로 하며 하판 홀에도 동일 좌표를 적용합니다.
- 둥근 바깥 윤곽으로부터 기둥까지 최소 1.2 mm를 확보하도록, 모서리가 큰 규격에서는 중심을 안쪽으로 소폭 이동합니다. **기둥이 외곽으로 돌출되지 않도록 계산**합니다.
- 기본 벽 두께를 2.4 mm로 조정했습니다. 편집기의 케이스 설정에서 **중앙 평면 내경**과 **코너 기둥 사이 유효 공간**을 실시간 확인하고, 공식 내부 평면 치수에 못 미치면 내보내기를 막습니다(비교 규격: 1590A / 1590B / 1590BB). 상판 2D 뷰에는 체결부 발자국을 점선으로 표시합니다.
- **1590B 비교:** 기존 기둥 사이 최소 폭 34.1 mm → 새 설계 44.5 mm. 제조사 도면의 코너 사이 44.5 mm와 일치합니다. 1590A 역시 22.5 mm 수준입니다.
- **주의:** 3D 프린터로 출력하는 M3 나사는 M4보다 취약합니다. 체결 강도/공차는 검증되지 않았습니다. 금속 M3나사+적절한 인서트를 사용한다면 인서트 외경에 맞게 보스를 다시 설계해야 합니다. **도면 기반 평면 비교만 수행**하며, 실제 Hammond 제품의 내부 높이, 경사벽, 방수 실링, 바닥 결합까지 완전 재현하지는 않습니다.

## 기능

- **케이스 선택:** 1590A, 1590B, 125B(1590N1 유사 외형, 동일 규격 아님), 1590BB. mm 단위 외형 치수 제공
- **하판 방식:** 3D 프린팅 M3 계열 시험용 나사 4개 + 보스/관통홀, 또는 자석 4쌍용 본체·하판 포켓
- **5면 홀 배치:** 상판, 전면, 후면, 좌측, 우측에 포텐셔미터, 6.35 mm 오디오 잭, LED, 풋스위치, 토글, DC 잭 배치. 홀 지름과 간섭 지름 개별 수정
- **배치 편집:** SVG 드래그, 방향키 0.5 mm / Shift+방향키 5 mm 이동, Delete 삭제, 중심/이웃 정렬 스냅(Shift로 잠시 해제), 벽까지의 거리, 가장 가까운 부품 거리, 가로·세로 자동 균등 분배
- **간섭 점검:** 최소 벽 여유와 부품 간 간격을 검사합니다. 상단의 배치 경고를 누르면 전체 목록을 볼 수 있습니다.
- **3D 미리보기:** Three.js orbit/zoom, 본체·하판 분해도, 3D 클릭으로 편집할 면 선택, 선택 부품 강조
- **실제 홀 가공:** Manifold 솔리드에서 내부 캐비티와 5면 관통홀, 자석 포켓, 나사 파일럿 홀을 빼서 생성
- **STL 내보내기:** 본체 및 하판 STL, 나사 모드에는 테스트용 출력 나사 4개 STL까지 ZIP으로 다운로드. 단위는 mm로 해석하도록 설계
- **프로젝트:** 브라우저 로컬 자동 저장 + JSON 저장/불러오기 (서버로 업로드하지 않음)

## 실행

Node.js 22.12 이상 권장. 인터넷 연결된 환경에서:

```bash
npm install
npm run dev
```

Vite가 출력한 로컬 주소를 브라우저에서 여세요. 테스트 및 빌드:

```bash
npm test
npm run build
npm run preview
```

`dist/`가 정적 배포 파일입니다.

## GitHub Pages에 배포

1. GitHub에서 새로운 빈 저장소를 만들고 이 프로젝트의 **폴더 안 파일들**을 업로드하세요.
2. 저장소 기본 브랜치를 `main`으로 사용합니다. `.github/workflows/deploy.yml`이 `main`에 푸시되면 빌드/배포합니다.
3. 저장소 **Settings → Pages → Build and deployment → Source: GitHub Actions**를 선택합니다.
4. Actions의 `Deploy Vite site to GitHub Pages` 실행이 성공하면 Pages URL이 제공됩니다.

Vite의 `base: './'` 설정으로 일반 루트 URL과 GitHub Pages 저장소 하위 경로를 모두 지원합니다.

## STL 구성

STL 내보내기는 검증 오류가 0개일 때만 가능합니다. 브라우저에서 아래 2개 또는 3개를 포함한 ZIP을 다운로드합니다.

| 파일 | 출력 대상 |
| --- | --- |
| `pedalform_<size>_body.stl` | 상판 + 4측면, 내부 캐비티, 체결 보스/자석 포켓, 배치한 관통홀 |
| `pedalform_<size>_bottom_lid.stl` | 아래쪽 탈착 하판, 관통홀/자석 포켓, 끼움 정렬 탭 |
| `pedalform_<size>_M3_printable_screw_x4_TEST.stl` | 나사 방식에서만 추가되는 실험용 4개 출력 나사 |

- STL은 Z축을 높이로 사용합니다. 본체는 상판 외측이, 하판은 평평한 바깥 면이 Z=0에 놓입니다. 시험용 나사 4개는 빌드 플레이트에서 서로 떨어져 있습니다.
- STL에는 단위 정보가 없으므로 슬라이서에서 **mm**를 사용하세요. 부품 홀 주변의 첫 레이어와 브리징은 슬라이스 미리보기에서 확인할 수 있습니다.
- 기본 출력 테스트는 ZIP에서 STL을 다시 열어 본체와 하판의 면 연결, 관통홀, 나사 파일럿 홀을 확인합니다.
- **출력용 나사:** 약 M3×0.5 형상을 본뜬 시험용 스레드, Ø2.45 mm 파일럿 홀, Ø3.45 mm 하판 관통홀, Ø6.0 mm 기둥을 사용합니다. 기둥 가장 얇은 원형 단면은 반지름 방향 약 1.775 mm입니다. 실험용으로 **FDM에서 나사산 뭉개짐/파손 가능성**이 있고 ISO 규격 적합성이나 체결 강도를 보증하지 않습니다. 자주 탈착할 경우 검증된 금속 고정구/인서트 사용을 권장하며 인서트 외경에 맞춘 재설계가 필요할 수 있습니다.
- **자석:** 기본 지름 5 mm × 두께 2 mm 자석을 가정하며, 양쪽 포켓에는 지정한 공차가 반영됩니다. 출력 전에 접착제/자석 극성/간격을 확인하세요. 자석은 STL에 포함되지 않습니다.
- **부품 간섭:** 2D 점검은 각 면의 평면 간섭 지름과 경계 간격만을 계산합니다. 부품의 실제 내부 깊이, PCB, 배선, 코너 사이의 3D 간섭, 나사 체결 공차, 출력을 위한 서포트 가능성 등은 별도로 확인해야 합니다.

## 내부 평면 비교 기준

| 모델 | 공식 도면 평면 내경 폭 × 길이 (mm) | 본 프로젝트 기본(2.4 mm 벽) 평면 내경 (mm) | 나사 기둥 사이 폭 × 길이 (mm) |
| --- | --- | --- | --- |
| 1590A | 33.70 × 87.80 | 33.7 × 87.8 | 22.5 × 76.6 |
| 1590B | 55.45 × 107.05 | 55.7 × 107.6 | 44.5 × 96.1 |
| 1590BB | 87.16 × 112.66 | 89.2 × 114.7 | 약 77.7 × 103.2 |
| 125B | 공식 Hammond 1590N1과 동일 규격이 아님 | 61.6 × 117.2 | 케이스 설정에서 자동 계산 |

표의 *평면 내경*은 `외형 − 2 × 설정 벽 두께`이며 사각형 중앙부 기준입니다. **제조사 단면 도면의 내부 높이 및 구배와 완전 동일하다는 의미는 아닙니다.**

참고 원본: [1590A 공식 도면](https://www.hammfg.com/pdf/1590A.pdf), [1590B 공식 도면](https://www.hammfg.com/files/parts/pdf/1590B.pdf), [1590BB 공식 도면](https://www.hammfg.com/files/parts/pdf/1590BB.pdf).

## 대표 외형 치수 (명목값)

| 규격 | 너비 × 길이 × 높이, mm |
| --- | --- |
| 1590A | 38.5 × 92.6 × 31.0 |
| 1590B | 60.5 × 112.4 × 31.0 |
| 125B / 1590N1 크기 | 66.4 × 122.0 × 39.4 |
| 1590BB | 94.0 × 119.5 × 34.0 |

표는 하판을 포함한 **조립 높이 명목값**입니다. 기본 프로파일에서 본체 높이는 이 값에서 기본 하판 두께 3.2 mm를 뺀 수치이며, 하판 두께를 변경하면 조립 높이도 달라집니다. 제조사의 모델 및 생산 버전에 따라 치수가 다릅니다. 각 케이스 모델의 내벽 경사, 라운드, 나사 위치, 조립 높이, 하판 플랜지 등을 단순화했습니다. 외형 치수 시작점 참고:

- [Hammond 1590B 제품 도면](https://www.hammfg.com/files/parts/pdf/1590BLG.pdf)
- [Hammond 1590 series catalogue](https://bitsavers.org/components/hammondManufacturing/Hammond_Manufacturing_Small_Cases.pdf)
- [125B / 1590N1 치수 참고](https://guitarpedalparts.com/products/125b-enclosure)

## 소스 구조

```text
src/
  presets.js    케이스 규격, 5면, 부품 기본 홀/간섭 지름
  layout.js     mm 좌표계, 배치/스냅/거리/오류 검사/균등 분포
  geometry.js   3D 캐비티, 포스트, 나사/자석 포켓, CSG, STL 및 ZIP 출력
  fasteners.js  하몬드 코너 좌표, 벽 연결형 보강 웹, 전고 기둥 및 내경 비교
  pcb.js        PCB 공간 검토, 배치 및 내벽/기둥/기판 간섭 검사
  knobPresets.js  1~6노브 자동 위치 계산
  App.jsx       React UI, SVG 도면, Three.js 3D 뷰, 저장/불러오기
  styles.css    반응형 UI
  main.jsx      진입점
tests/
  layout.test.mjs     레이아웃 핵심 계산 단위 테스트
  fasteners.test.mjs  나사 피치/코너 웹/전고 기둥/내경 검증
  pcb.test.mjs        기판 크기/높이/코너/다중 PCB 간섭 테스트
  knobPresets.test.mjs  1~6노브 프리셋 테스트
.github/workflows/deploy.yml  GitHub Pages 자동 배포
```

## 라이브러리

- React 19, Vite 8
- Three.js, `@react-three/fiber`, `@react-three/drei`
- [Manifold](https://github.com/elalish/manifold) — 본체, 하판과 관통홀을 닫힌 솔리드로 생성
- Three.js `STLExporter` — 바이너리 STL
- `fflate` — 다중 STL을 하나의 ZIP으로 묶기

## 알려진 제한 / 다음 개선

- 2D 자동 간격은 같은 면의 모든 부품을 **한 축으로** 균등 배치합니다. 선택한 부분집합만 정렬하거나 심도별 3차원 충돌은 아직 지원하지 않습니다.
- 실물 부품 모델 라이브러리(제조사별 스위치/잭), 돌출 부품의 3D 간섭 검증, 홀 카운터보어/카운터싱크, 실제 PCB 고정 스탠드오프/마운팅홀은 후속 작업입니다.
- 자석의 실제 접착·압입 공차와 3D 출력 나사는 출력 테스트가 필요합니다.
- 사용자 지정 프린터 프로필과 가공 공차는 아직 지원하지 않습니다.

이 프로젝트는 Hammond Manufacturing과 제휴·승인된 제품이 아닙니다.


## Bambu Studio 3MF 직접 내보내기

상단 **3MF 다운로드** 버튼으로 Bambu Studio에서 열 수 있는 표준 3MF Core 파일을 직접 생성합니다. 케이스 본체와 하판은 별도 3D 오브젝트이며, 각 오브젝트에는 다른 색상 힌트가 있습니다. Bambu Studio에서 두 오브젝트를 불러온 후 AMS 필라멘트 색상을 직접 지정하고 출력 방향을 정하세요. Bambu 전용 프린터 프로파일과 AMS 슬롯 배정은 포함하지 않습니다.

**이미지 추가**에서 PNG, JPG, WebP 또는 SVG를 올리면 선택한 판에 최대 4색 양각을 배치할 수 있습니다. 원본의 대표색을 자동으로 추출하며, 색상마다 원하는 색을 지정할 수 있습니다. 투명한 영역과 불투명 이미지의 흰색에 가까운 영역은 비워 둡니다. 단색 양각은 **단색** 모드를 선택하세요. 이미지 너비, 중심 좌표, 양각 높이를 조절할 수 있으며 드릴 홀 위의 이미지는 자동으로 잘립니다.

**색 추출 알고리즘**에서 대표색 우선, 미디언 컷, K-평균을 고를 수 있습니다. 대표색 우선은 자주 나오는 색과 기존 대표색에서 먼 색을 선택합니다. 미디언 컷은 RGB 범위를 픽셀 수 기준으로 나눠 평균색을 구합니다. K-평균은 픽셀의 색 거리로 그룹을 다시 나누고 각 그룹의 평균색을 갱신합니다.

이미지 해상도는 긴 변 기준 96, 192, 384, 768px 중에서 선택할 수 있습니다. 기본값은 384px입니다. 복잡한 이미지는 해상도를 낮춰 윤곽을 단순화할 수 있습니다. 단색 모드에서 지원되는 SVG는 원본 벡터 경로를 사용합니다. 프로젝트를 다시 열고 색 추출 설정을 바꾸려면 **이미지 교체**로 원본을 다시 올리세요.

선택한 판의 2D 도면에서 이미지 위쪽 이동 핸들이나 점선 테두리 안을 드래그하면 이미지가 이동합니다. 오른쪽 아래 핸들은 비율을 유지하며 크기를 조절합니다. 너비와 중심 X/Z도 입력할 수 있습니다. 드래그 중에는 2D에서 배치를 즉시 표시하며, 드래그를 마치면 드릴 홀과 노즐 지름을 반영한 이미지 양각을 백그라운드에서 갱신합니다.

**노즐 지름**을 선택하면 해당 지름보다 좁아 출력이 어려운 영역을 2D와 3D에서 빨간색으로 표시합니다. **가는 선 처리**에서는 빨간색 표시, 미리보기와 3MF에서 제외, **선택한 노즐에 맞게 굵게**를 선택할 수 있습니다. 자동 보정은 가까운 선 사이의 틈과 작은 빈 공간, 상판 경계와 드릴 홀의 여유를 보호합니다. 이 조건에서 넓힐 수 있는 부분만 미리보기와 3MF에서 넓히며, 보정 후에도 가는 부분은 빨간색으로 표시합니다. 이 검사는 노즐 지름으로 판단하며 실제 선폭은 슬라이서 설정에 따라 달라질 수 있습니다.

**3MF 다운로드**는 가공할 판과 색상별 `Artwork` 파트를 같은 오브젝트로 묶습니다. Bambu Studio의 오브젝트 목록에서 각 파트의 필라멘트를 지정할 수 있습니다. 이미지의 윤곽과 색상은 프로젝트 JSON에 저장되며, STL은 홀을 포함한 케이스 형상을 내보냅니다.

자동 굵기 보정 중에는 2D에서 빨간 경고를 확인하고 3D에서 출력 형상을 그대로 볼 수 있습니다. **3D에도 가는 영역 표시**를 켜면 양각 표면에 같은 경고가 표시됩니다.

굵기 보정은 원래 윤곽을 따라 필요한 선폭을 계산하고, 보정량이 이웃 구간으로 부드럽게 이어지도록 적용합니다. 원래 선과 구멍을 유지하면서 독립된 획마다 보정량을 정합니다.


### Public CAD reference models and collision warnings
- The 5 mm LED preview uses the **actual indexed mesh** converted from KiCad's `LED_D5.0mm.wrl` (not a box/cylinder placeholder), bundled at `public/cad/kicad/` and converted to `src/cad/kicadLed5mm.json`.
- Original author: **Jan Krieger** (see `public/cad/kicad/CREDITS.md`). License: **CC-BY-SA 4.0 with KiCad library exception** (see `public/cad/kicad/LICENSE.md`). Original: https://github.com/KiCad/kicad-packages3D/blob/master/LED_THT.3dshapes/LED_D5.0mm.wrl .
- KiCad VRML units are converted to millimetres using **2.54 mm per VRML unit**. The LED is oriented to the case panel along the local mounting axis.
- The LED, DC-022 and PJ-612A jacks have built-in reference models. Other hardware appears in 3D when a CAD model is linked. The drilled holes and placement guides remain visible while a model is unavailable.
- 16mm potentiometers now automatically fetch an actual **Alpha RV16AF-41-15R1 STEP** created by the open source YGN Effects library (source STEP and FreeCAD project): https://github.com/ygn-effects/library-eda-3d-models/tree/main/electromechanicals/potentiometers/th-potentiometer-rv16af-41-15r1 . YGN Effects publishes the 3D model library under CC0 1.0.
- 3PDT footswitches automatically load an external **Alpha SF17020F-0302-21R-L STEP** via a public repository. This is a specific third-party model, not certified for other 3PDT switches.
- The original **Amphenol ACJS-MHOM STEP** is bundled unmodified at `public/cad/amphenol/ACJS-MHOM.stp` to avoid cross-origin downloads (source: https://github.com/whbeers/noise_floor/tree/master/hardware/noise_floor.pretty ; source repository CC0-1.0, see bundled license). The part is **not** PJ-612A.
- The actual **HOOYA PJ-609BA 6-pin VRML** from https://github.com/dvhx/perfect-pedal-layout/blob/master/kicad/footprints/wrl/jack_6.35mm_female.wrl is bundled with its original GPL-3.0 source at `public/cad/hooya/` and displayed from the original indexed triangles in `src/cad/hooyaPj609ba.json` (no remote fetch or primitive placeholders); it is **not** RPJ-303.
- The original **PJ-612A** closed jack has a CAD listing at https://wwwcmnip.3dcontentcentral.com/download-model.aspx?catalogid=171&id=3045911 (login required). **RPJ-303** exact downloadable CAD remains unverified. These two slots do **not** silently switch to the Amphenol/HOOYA sources.
- Mount points for the Alpha RV16 and Amphenol jack use their **actual shaft/bushing axes**, not asymmetric whole-model bounding box centres. The Alpha RV16 preview is rotated 180° about that shaft axis by default, with an adjustable panel-axis orientation control. The preview has an x-ray button for viewing hardware inside the enclosure. Older locally saved generic jack projects require an explicit switch to a CAD-backed named variant. Download/convert failures are visible in the inspector with a retry button.
- Only the physical model a user selects is shown; 3D preview hardware is never included in enclosure STL/3MF exports.
- The 3D model icon toggles hardware visibility. PCB/hardware bounding-box intersection warnings are **conservative preflight warnings**, not exact solid-on-solid CAD interference analysis.
- KiCad's `Connector_BarrelJack` CAD is a **PCB-mount** jack, not a substitute for the default **panel-mount** pedal jack; it is intentionally not mislabeled as such.
