# 공유본 보안 점검 결과

## 제외한 항목

- 기존 Git 저장소 이력 및 원격 저장소 정보
- 기존 ChatGPT Sites 프로젝트 식별정보
- `.env` 등 로컬 환경변수 파일
- `node_modules`와 실행 캐시

## 인증정보 처리

- 실제 API 키와 비밀번호는 소스에서 발견되지 않음
- 코드에는 `DATA_GO_KR_SERVICE_KEY` 환경변수 이름만 존재
- `.env.example`에는 빈 값만 제공
- `.gitignore`에서 `.env`와 기존 배포 식별파일 제외

## 공유 전 확인

이 ZIP을 압축 해제한 뒤 `.env.example`의 값이 비어 있는지 확인하고 GitHub에 업로드하세요. 실제 인증키는 GitHub Secrets 또는 배포 서비스 환경변수에만 저장하세요.

