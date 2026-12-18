# ShoppingLive Frontend

ShoppingLive의 고객·판매자 웹 화면입니다. 서비스 소개와 백엔드 구조는 [Backend](https://github.com/2026-2-rising-sun/Backend)에 있어요.

[Backend](https://github.com/2026-2-rising-sun/Backend) · [Infra](https://github.com/2026-2-rising-sun/Infra)

## 화면

- **고객**: 상품 목록·검색·상세, 장바구니, 쿠폰 받기, 주문·토스 결제, 주문 내역과 환불, 알림함, 품절 옵션 재입고 알림
- **판매자**: 상품 등록·수정, 가격·재고 관리, 쿠폰 발급, 매출 분석

## 기술 스택

![React](https://img.shields.io/badge/React_19-61DAFB?style=flat-square&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white)
![React Router](https://img.shields.io/badge/React_Router-CA4245?style=flat-square&logo=reactrouter&logoColor=white)
![Toss Payments](https://img.shields.io/badge/Toss_Payments-0064FF?style=flat-square&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-2EAD33?style=flat-square&logo=playwright&logoColor=white)
![Vercel](https://img.shields.io/badge/Vercel-000000?style=flat-square&logo=vercel&logoColor=white)

## 시작하기

```sh
npm ci
npm run dev
```

로컬 Backend 서비스에 연결합니다. 포트·환경 변수, 로컬 kind 실행, 결제 설정, E2E 검사는 [개발·검증 안내](docs/development.md)를 참고하세요.
