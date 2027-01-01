// 서재와 극장 프런트 설정
// 토큰은 절대 이 파일이나 저장소에 적지 않는다.
// 대시홈 로그인 서버(authUrl)가 로그인된 기기에만 건네주고, 브라우저 저장소(localStorage)에 보관한다.
// 로그인 서버를 쓸 수 없을 때는 화면에서 직접 입력할 수 있다.
window.LIBRARY_THEATER_CONFIG = {
  apiUrl: "https://script.google.com/macros/s/AKfycbx0Bz9qXllX2G7P66oHbWNVHa9fylgsBG0WEMmgrGoEvYH7XSpAlC0MlBTEAP9jQlUB/exec",
  tokenStorageKey: "library-theater-token",
  authUrl: "https://dashhome-auth.limpkiller.workers.dev",
};
