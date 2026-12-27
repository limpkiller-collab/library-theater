// Apps Script JSON API 클라이언트 (Content-Type: text/plain 단순 요청으로 CORS 프리플라이트 회피)
(function (global) {
  "use strict";

  var cfg = global.LIBRARY_THEATER_CONFIG || {};
  var API_URL = String(cfg.apiUrl || "").trim();
  var TOKEN_KEY = String(cfg.tokenStorageKey || "library-theater-token");

  function getToken() {
    try {
      return localStorage.getItem(TOKEN_KEY) || "";
    } catch (e) {
      return "";
    }
  }

  // 지난번에 받은 목록. 다음에 열 때 서버를 기다리지 않고 먼저 그린다
  var CACHE_KEY = "library-theater-cache";
  function readCache() {
    try { return JSON.parse(localStorage.getItem(CACHE_KEY)) || null; } catch (e) { return null; }
  }
  function writeCache(data) {
    if (!getToken()) return;
    // 노션에 올린 그림 주소는 한 시간 뒤 끊기므로 저장하지 않는다
    var text = JSON.stringify(data, function (k, v) {
      return k === "cover" && /amazonaws|notion/.test(v) ? "" : v;
    });
    try { localStorage.setItem(CACHE_KEY, text); } catch (e) { clearCache(); }
  }
  function clearCache() {
    try { localStorage.removeItem(CACHE_KEY); } catch (e) {}
  }

  function setToken(token) {
    try {
      var clean = String(token || "").trim();
      if (clean !== getToken()) clearCache();
      if (clean) localStorage.setItem(TOKEN_KEY, clean);
      else localStorage.removeItem(TOKEN_KEY);
      return true;
    } catch (e) {
      return false;
    }
  }

  function clearToken() {
    setToken("");
  }

  function hasConfig() {
    return !!API_URL;
  }

  function call(action) {
    var args = Array.prototype.slice.call(arguments, 1);
    if (!API_URL) {
      return Promise.reject(new Error("API 주소가 설정되지 않았습니다."));
    }
    var token = getToken();
    if (!token) {
      var noTok = new Error("접속 토큰을 입력해 주세요.");
      noTok.code = "NO_TOKEN";
      return Promise.reject(noTok);
    }

    var body = JSON.stringify({
      token: token,
      action: action,
      args: args,
    });

    return fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: body,
      redirect: "follow",
    })
      .then(function (res) {
        return res.text().then(function (text) {
          var json;
          try {
            json = JSON.parse(text || "{}");
          } catch (e) {
            if (!res.ok) throw new Error("서버 응답 오류 (" + res.status + ")");
            throw new Error("서버 응답을 해석하지 못했습니다. 배포 접근 권한을 확인해 주세요.");
          }
          if (!json || json.ok !== true) {
            var msg = (json && json.error) ? String(json.error) : "요청을 처리하지 못했습니다.";
            var err = new Error(msg);
            if (/토큰/.test(msg)) err.code = "BAD_TOKEN";
            throw err;
          }
          return json.data;
        });
      });
  }

  global.LT_API = {
    getUrl: function () { return API_URL; },
    hasConfig: hasConfig,
    getToken: getToken,
    setToken: setToken,
    clearToken: clearToken,
    readCache: readCache,
    writeCache: writeCache,
    clearCache: clearCache,
    call: call,
  };
})(window);
