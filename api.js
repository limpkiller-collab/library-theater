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

  // 대시홈 로그인으로 토큰을 받는다. 결과: "ok" 새로 받음, "moved" 로그인 화면으로 이동 중, "same" 이미 가진 값과 같음, "fail" 받지 못함
  var AUTH_URL = String(cfg.authUrl || "");
  function signIn() {
    if (!AUTH_URL) return Promise.resolve("fail");
    // 로그인 쿠키는 대시홈 주소에서만 읽힌다. 다른 주소로 열었으면 대시홈 주소의 서재로 옮겨 간다
    function move() { location.replace(AUTH_URL + "/go/library"); return "moved"; }
    if (location.origin !== AUTH_URL) {
      return Promise.resolve(/\.github\.io$/.test(location.hostname) ? move() : "fail");
    }
    return fetch("/api/library-key", { credentials: "same-origin", cache: "no-store" })
      .then(function (res) {
        if (res.status === 401) return move();
        if (!res.ok) return "fail";
        return res.json().then(function (d) {
          if (!d || !d.token) return "fail";
          if (d.token === getToken()) return "same";
          return setToken(d.token) ? "ok" : "fail";
        });
      })
      .catch(function () { return "fail"; });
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
            // 기다리는 사이에 새 토큰을 받았으면 그 토큰으로 다시 부른다
            if (err.code === "BAD_TOKEN" && getToken() && getToken() !== token) return call.apply(null, [action].concat(args));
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
    signIn: signIn,
    readCache: readCache,
    writeCache: writeCache,
    clearCache: clearCache,
    call: call,
  };
})(window);
