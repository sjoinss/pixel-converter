# 픽셀 변환기

사진이나 그림 한 장을 픽셀아트로 바꾸고, 움직이는 이펙트 · 비즈/십자수 도안 · 번호 색칠 게임까지 이어지는 웹사이트.
이미지는 **브라우저 안에서만** 처리되며 서버로 올라가지 않습니다.

## 단계

1. **올리기·자르기** — PNG/JPG/WEBP, 비율 4:3·1:1·3:4·16:9, 90° 회전, 칸 수 지정 (큰 사진은 긴 변 2048px로 자동 축소)
2. **변환** — 8~256칸, 흑백(그라데이션 맵 1~10색) / 컬러(2~32색 양자화), 밝기·대비, 순서 디더(Bayer 2/4/8), 나란히·슬라이더 비교, 팔레트 모음(저장·수정·삭제), 이펙트 8종(최대 3개), PNG·GIF 저장
3. **칸 고치기** — 펜 / 지우개(원래 색으로) / 스포이드 / 채우기, 되돌리기 30번, 색 수 줄이기
4. **도안** — 네모 / 비즈 / 십자수, 격자·5칸 굵은 선·번호, 범례(필요 개수), DMC 자수실 근사 매칭, PNG·PDF(인쇄용 A4 분할)·CSV
5. **게임** — 번호 색칠, 이어 칠하기(3번), 힌트, 되돌리기, 질감(기본/보석/실), 완성 후 타임랩스 GIF

## 구현 메모

- 외부 라이브러리 없음: HTML/CSS/JS(ES 모듈) + Canvas. GIF 인코더(`js/gif.js`)와 PDF 작성기(`js/pdf.js`)를 직접 구현.
- 정적 호스팅만 있으면 됩니다 (GitHub Pages). 로컬 실행: `python -m http.server` 후 `http://localhost:8000`.
- 설정·팔레트 모음은 `localStorage`(`pixel.*` 키)에 저장.
- DMC 색 데이터: [adrianj/CrossStitchCreator](https://github.com/adrianj/CrossStitchCreator) 기반 정리본([sharlagelfand/dmc](https://github.com/sharlagelfand/dmc))의 근사 RGB 값.
- 지시서: `픽셀변환기_구현지시서.md`
