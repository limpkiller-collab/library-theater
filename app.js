(function () {
  "use strict";

  var API = window.LT_API;
  var DEFAULT_CFG = {
    fields: ["부동산", "투자·재테크", "경제·트렌드", "역사·인문", "소설·문학", "자기계발·에세이", "블로그·부업", "여행·라이프"],
    statuses: ["시작 전", "읽는 중", "잠시 멈춤", "완료", "중단"],
    vStatuses: ["보고 싶은", "보는 중", "잠시 멈춤", "완료", "중단"],
    vTypes: ["영화", "드라마", "다큐", "예능", "애니"],
    platforms: ["넷플릭스", "영화관", "디즈니+", "티빙", "쿠팡플레이", "웨이브", "왓챠", "기타"],
    hasAI: false,
    hasNetflix: true,
    ready: true,
    videoReady: true,
  };

  var CFG = Object.assign({}, DEFAULT_CFG);
  var DATA = { book: null, video: null };
  var LOADING = { book: false, video: false };
  var ERR = { book: "", video: "" };
  var REV = { book: 0, video: 0 }; // 화면에서 고친 횟수. 불러오는 동안 바뀌면 받은 목록이 옛것이므로 다시 받는다

  var state = {
    mode: "book",
    view: "list",
    tab: "now",
    field: "all",
    q: "",
    sort: "order",
    layout: "card",
    recordScope: "year",
    addTab: "title",
    addQuery: "",
    addResults: [],
    addNote: "",
    addThumb: null,
    addBusy: "",
    addDraft: null,
    nfBusy: false,
    nfMsg: "",
    nfRemaining: 0,
  };

  var flashId = null;
  var scrollToId = null;
  var draft = null;
  var draftMode = "edit";
  var touched = false; // 창에서 고치고 아직 저장하지 않은 내용이 있는 상태
  var autoDate = false; // 완료일을 사용자가 고르지 않고 자동으로 채운 상태
  var NOTE_IMGS = [];  // 문장 수집에 올린 사진(data URL). 고른 순서대로 읽는다
  var NOTE_MAX = 8;
  var NOTE_DONE = 0;   // 앞에서부터 글로 옮긴 사진 수
  var NOTE_JOB = 0;    // 사진이 바뀌거나 창이 닫히면 늦게 온 변환 결과를 버린다
  var NOTE_READ = "";  // 방금 사진에서 옮긴 글. 다시 읽을 때 이 부분만 바꾼다
  var SUG = {};
  var LIVE = { q: "", seq: 0, timer: null, cache: {}, remote: [], loading: false, err: "" };

  var META = {
    book: {
      place: "서재",
      noun: "책",
      unit: "권",
      creatorLabel: "저자",
      fieldLabel: "분야",
      doing: "읽는 중",
      want: "시작 전",
      done: "완료",
      paused: ["중단", "잠시 멈춤"],
      labels: {
        reading: "읽고 있는 책",
        want: "읽고 싶은 책",
        rec: "추천 목록",
        done: "다 읽은 책",
        paused: "중단한 책",
      },
    },
    video: {
      place: "극장",
      noun: "작품",
      unit: "편",
      creatorLabel: "감독",
      fieldLabel: "유형",
      doing: "보는 중",
      want: "보고 싶은",
      done: "완료",
      paused: ["중단", "잠시 멈춤"],
      labels: {
        reading: "보는 중",
        want: "보고 싶은 작품",
        rec: "추천 목록",
        done: "다 본 작품",
        paused: "중단한 작품",
      },
    },
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function nrm(s) { return String(s || "").toLowerCase().replace(/\s+/g, ""); }
  function emsg(e) { return e && e.message ? String(e.message) : String(e || "오류가 발생했어요."); }
  function todayIso() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function fmtDate(iso) {
    var m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? m[1] + "년 " + Number(m[2]) + "월 " + Number(m[3]) + "일" : "";
  }
  function ratingText(r) {
    var n = Number(r);
    return n > 0 ? "★ " + n.toFixed(1).replace(/\.0$/, "") : "";
  }
  function M(mode) { return META[mode || state.mode]; }
  function isBook(mode) { return (mode || state.mode) === "book"; }
  function fieldsFor(mode) { return isBook(mode) ? CFG.fields : CFG.vTypes; }
  function statusesFor(mode) { return isBook(mode) ? CFG.statuses : CFG.vStatuses; }
  function itemCreator(item, mode) {
    return isBook(mode) ? (item.author || "") : (item.director || "");
  }
  function itemField(item, mode) {
    return isBook(mode) ? (item.field || "") : (item.type || "");
  }
  function itemDesc(item, mode) {
    return isBook(mode) ? (item.review || item.desc || "") : (item.review || item.overview || "");
  }
  function itemDate(item) { return item.doneDate || ""; }
  function itemAdded(item) { return item.created ? String(item.created).slice(0, 10) : ""; }
  // 노션의 상태 값은 "시작 전" 그대로 두고 화면에만 목록 제목과 같은 이름을 쓴다
  function statusLabel(st) { return st === "시작 전" ? "읽고 싶은 책" : st; }
  function isRec(item) { return item && item.status === "추천"; }
  function isDismissed(item) { return item && item.status === "관심 없음"; }
  function isActiveItem(item) { return !isRec(item) && !isDismissed(item); }
  function listFor(mode) { return DATA[mode || state.mode] || []; }
  function activeListFor(mode) { return listFor(mode).filter(isActiveItem); }

  var toastTimer = null;
  function toast(msg) {
    var t = $("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove("show"); }, 2800);
  }

  function showTokenGate(show, message) {
    document.body.classList.toggle("gate-open", !!show);
    $("tokenGate").classList.toggle("hidden", !show);
    $("appBody").classList.toggle("hidden", show);
    $("dock").classList.toggle("hidden", show);
    if (show) {
      $("summaryLine").textContent = message || "연결을 위해 API 토큰을 입력해 주세요.";
      $("gateTokenInput").value = API.getToken();
    } else {
      window.requestAnimationFrame(function () { syncDockCapsule(); });
    }
  }

  function handleApiError(e, fallbackMsg) {
    var msg = emsg(e) || fallbackMsg || "요청에 실패했어요.";
    toast(msg);
    if (e && (e.code === "NO_TOKEN" || e.code === "BAD_TOKEN")) {
      API.clearCache();
      signInOrGate(msg);
    }
  }

  // 토큰이 없거나 맞지 않으면 대시홈 로그인으로 먼저 받아 오고, 안 될 때만 입력창을 보인다
  var signingIn = false;
  function signInOrGate(msg) {
    if (signingIn) return;
    signingIn = true;
    $("summaryLine").textContent = "대시홈 로그인을 확인하는 중…";
    API.signIn().then(function (r) {
      if (r === "moved") return;
      signingIn = false;
      if (r === "ok") bootstrap();
      else showTokenGate(true, msg);
    });
  }

  function saveCache() {
    API.writeCache({ cfg: CFG, book: DATA.book, video: DATA.video });
  }
  function changed(mode) {
    REV[mode]++;
    saveCache();
  }

  function loadMode(mode, force) {
    if (!force && DATA[mode]) return Promise.resolve(DATA[mode]);
    if (LOADING[mode]) return Promise.resolve(DATA[mode] || []);
    LOADING[mode] = true;
    ERR[mode] = "";
    if (DATA[mode]) renderSummary();
    else if (state.mode === mode && state.view !== "add") renderCurrent();
    var rev = REV[mode];
    return API.call("listItems", mode)
      .then(function (list) {
        LOADING[mode] = false;
        if (rev !== REV[mode]) return loadMode(mode, true);
        list = Array.isArray(list) ? list : [];
        var same = JSON.stringify(list) === JSON.stringify(DATA[mode]);
        DATA[mode] = list;
        saveCache();
        // 추가 화면을 다시 그리면 입력하던 글이 지워진다
        if (same || state.view === "add") renderSummary();
        else renderCurrent();
        return DATA[mode];
      })
      .catch(function (e) {
        LOADING[mode] = false;
        ERR[mode] = emsg(e);
        handleApiError(e, "목록을 불러오지 못했어요.");
        if (DATA[mode]) renderSummary();
        else if (state.mode === mode) renderCurrent();
        return DATA[mode] || [];
      });
  }

  function bootstrap() {
    if (!API.hasConfig()) {
      $("summaryLine").textContent = "config.js에 apiUrl을 설정해 주세요.";
      showTokenGate(false);
      $("listArea").innerHTML = '<div class="empty"><strong>API 주소가 비어 있습니다</strong><p>config.js의 apiUrl에 Apps Script 웹앱 주소를 넣은 뒤 새로고침하세요.</p></div>';
      return;
    }
    if (!API.getToken()) {
      signInOrGate();
      return;
    }
    showTokenGate(false);
    var saved = API.readCache();
    if (saved) {
      CFG = Object.assign({}, DEFAULT_CFG, saved.cfg);
      DATA.book = DATA.book || saved.book;
      DATA.video = DATA.video || saved.video;
      renderCurrent();
    } else {
      $("summaryLine").textContent = "불러오는 중…";
    }
    loadMode("book", true);
    loadMode("video", true);
    API.call("getConfig")
      .then(function (cfg) {
        if (!cfg) return;
        CFG = Object.assign({}, DEFAULT_CFG, cfg);
        saveCache();
        if (state.view === "list") renderFieldSelect();
      })
      .catch(function (e) {
        handleApiError(e, "설정을 불러오지 못했어요.");
      });
  }

  function coverHTML(item, mode) {
    var m = mode || state.mode;
    var url = item.cover || item.image || "";
    var title = item.title || "";
    var creator = itemCreator(item, m);
    if (url) {
      return '<div class="cover"><img src="' + esc(url) + '" alt="' + esc(title) + (isBook(m) ? " 책 표지" : " 포스터") + '" loading="lazy" onerror="this.remove()"></div>';
    }
    return '<div class="cover"><div class="cover-fallback' + (isBook(m) ? "" : " film") + '" aria-hidden="true">'
      + '<div class="cover-kind">' + (isBook(m) ? "BOOK" : "FILM") + '</div>'
      + '<div class="cover-title">' + esc(title) + '</div>'
      + '<div class="cover-creator">' + esc(creator) + '</div></div></div>';
  }

  function statusKeyOf(item, mode) {
    var meta = M(mode);
    if (isRec(item)) return "rec";
    if (isDismissed(item)) return "dismissed";
    if (item.status === meta.doing) return "reading";
    if (item.status === meta.want) return "want";
    if (item.status === meta.done) return "done";
    if (item.status === "중단" || item.status === "잠시 멈춤") return "paused";
    return "want";
  }

  function statusLineHTML(item, mode) {
    var st = item.status || "";
    var done = st === "완료";
    return '<span class="status-line' + (done ? " done" : "") + '">' + esc(statusLabel(st) || "미분류") + '</span>';
  }

  function progressBarHTML(item, mode) {
    if (!isBook(mode) || item.status !== "읽는 중") return "";
    var prog = Number(item.progress) || 0;
    var pages = Number(item.pages) || 0;
    if (!prog && !pages) return "";
    var pct = pages > 0 ? Math.max(0, Math.min(100, Math.round(prog / pages * 100))) : 0;
    var label = pages > 0 ? (prog + " / " + pages + "쪽 (" + pct + "%)") : (prog + "쪽 읽는 중");
    return '<div class="prog-wrap">'
      + (pages > 0 ? '<div class="prog-track"><div class="prog-fill" style="width:' + pct + '%"></div></div>' : "")
      + '<div class="prog-label">' + esc(label) + '</div></div>';
  }

  function cardHTML(item, mode) {
    var m = mode || state.mode;
    var meta = [];
    var d = itemDate(item);
    var a = itemAdded(item);
    if (item.status === "완료" && d) meta.push(fmtDate(d) + " 완료");
    else if (a) meta.push(fmtDate(a) + " 기록");
    if (!isBook(m) && item.platform) meta.push(item.platform);
    if (itemField(item, m)) meta.push(itemField(item, m));
    if (!isBook(m) && item.count) meta.push(item.count + "회 시청");
    var creator = itemCreator(item, m);
    var desc = itemDesc(item, m);
    var r = Number(item.rating) || 0;

    return '<button type="button" class="card" data-open="' + esc(item.id) + '" data-card-id="' + esc(item.id) + '">'
      + coverHTML(item, m)
      + '<span class="card-body">'
      + statusLineHTML(item, m)
      + '<h3>' + esc(item.title) + '</h3>'
      + (creator ? '<p class="creator">' + M(m).creatorLabel + ' · ' + esc(creator) + '</p>' : "")
      + (r > 0 ? '<p class="rating-line"><span class="star">★</span> ' + r.toFixed(1).replace(/\.0$/, "") + '</p>' : "")
      + progressBarHTML(item, m)
      + (!isBook(m) && item.status === "보는 중" && item.progress ? '<p class="prog-label">' + esc(item.progress) + '</p>' : "")
      + (desc ? '<p class="reason">' + esc(desc) + '</p>' : "")
      + '<span class="meta">' + esc(meta.join(" · ")) + '</span>'
      + '</span></button>';
  }

  function rowHTML(item, mode) {
    var m = mode || state.mode;
    var creator = itemCreator(item, m);
    var sub = [];
    if (creator) sub.push(M(m).creatorLabel + " · " + creator);
    if (!isBook(m) && item.platform) sub.push(item.platform);
    else if (itemField(item, m)) sub.push(itemField(item, m));
    if (item.status && item.status !== "완료") sub.push(statusLabel(item.status));
    var date = item.status === "완료" && itemDate(item) ? fmtDate(itemDate(item)) : (itemAdded(item) ? fmtDate(itemAdded(item)) : "");
    var r = Number(item.rating) || 0;

    return '<button type="button" class="row" data-open="' + esc(item.id) + '" data-card-id="' + esc(item.id) + '">'
      + coverHTML(item, m)
      + '<span class="row-main"><span class="row-title">' + esc(item.title) + '</span>'
      + '<span class="row-sub">' + esc(sub.join(" · ")) + '</span></span>'
      + '<span class="row-side">'
      + (date ? '<span class="row-date">' + esc(date) + '</span>' : "")
      + (r > 0 ? '<span class="row-rate">' + esc(ratingText(r)) + '</span>' : "")
      + '</span></button>';
  }

  function sectionItems(statusKey) {
    var q = state.q.trim().toLowerCase();
    var m = state.mode;
    var list = listFor(m).filter(function (i) {
      if (statusKeyOf(i, m) !== statusKey) return false;
      if (state.field !== "all" && itemField(i, m) !== state.field) return false;
      if (q) {
        var hay = isBook(m)
          ? (i.title + " " + (i.author || "") + " " + (i.publisher || ""))
          : (i.title + " " + (i.director || "") + " " + (i.cast || ""));
        if (hay.toLowerCase().indexOf(q) === -1) return false;
      }
      return true;
    });
    if (state.sort === "recent") {
      list.sort(function (a, b) {
        return String(itemDate(b) || itemAdded(b) || "").localeCompare(String(itemDate(a) || itemAdded(a) || ""));
      });
    } else if (state.sort === "rating") {
      list.sort(function (a, b) {
        return ((Number(b.rating) || 0) - (Number(a.rating) || 0))
          || String(itemDate(b) || "").localeCompare(String(itemDate(a) || ""));
      });
    } else if (state.sort === "title") {
      list.sort(function (a, b) { return String(a.title || "").localeCompare(String(b.title || ""), "ko"); });
    }
    return list;
  }

  function renderSummary() {
    var booksList = activeListFor("book");
    var videosList = activeListFor("video");
    var books = booksList.length;
    var videos = videosList.length;
    var year = String(new Date().getFullYear()) + "-";
    var doneYear = booksList.concat(videosList).filter(function (i) {
      return i.status === "완료" && String(itemDate(i)).indexOf(year) === 0;
    }).length;
    var allRecs = listFor("book").filter(isRec).concat(listFor("video").filter(isRec));
    var latestRecDate = "";
    allRecs.forEach(function (i) { if (i.recommendDate && i.recommendDate > latestRecDate) latestRecDate = i.recommendDate; });
    var newRecs = latestRecDate ? allRecs.filter(function (i) { return i.recommendDate === latestRecDate; }).length : 0;
    if (!DATA.book && !DATA.video && (LOADING.book || LOADING.video)) {
      $("summaryLine").textContent = "Notion에서 목록을 불러오는 중이에요";
      return;
    }
    $("summaryLine").innerHTML = "책 <b>" + books + "권</b>과 작품 <b>" + videos + "편</b>이 쌓인 선반 · 올해 완료 <b>" + doneYear + "작품</b>"
      + (newRecs ? " · 새 추천 <b>" + newRecs + "작품</b>" : "")
      + (LOADING.book || LOADING.video ? " · 새로 맞추는 중" : "");
  }

  function renderFieldSelect() {
    var sel = $("fieldSel");
    sel.innerHTML = '<option value="all">' + M().fieldLabel + ' 전체</option>'
      + fieldsFor().map(function (f) {
        return '<option value="' + esc(f) + '"' + (state.field === f ? " selected" : "") + '>' + esc(f) + '</option>';
      }).join("");
    sel.setAttribute("aria-label", M().fieldLabel + " 선택");
  }

  function emptyHTML(statusKey) {
    var book = isBook();
    var msgs = {
      reading: book ? ["읽고 있는 책이 없어요", "하단 가운데 + 버튼으로 책을 추가하거나 상태를 읽는 중으로 바꿔 보세요."]
        : ["보는 중인 작품이 없어요", "하단 가운데 + 버튼으로 작품을 추가하거나 상태를 보는 중으로 바꿔 보세요."],
      want: book ? ["읽고 싶은 책이 비어 있어요", "하단 가운데 + 버튼으로 마음에 드는 책을 담아 보세요."]
        : ["보고 싶은 작품이 비어 있어요", "하단 가운데 + 버튼으로 마음에 드는 작품을 담아 보세요."],
      rec: [book ? "추천 목록이 비어 있어요" : "추천 목록이 비어 있어요", book ? "주간 sam 책 추천이 도착하면 여기에 표시됩니다." : "주간 넷플릭스 영화 추천이 도착하면 여기에 표시됩니다."],
      done: book ? ["다 읽은 책이 아직 없어요", "읽고 있는 책을 완료하면 여기에 기록돼요."]
        : ["다 본 작품이 아직 없어요", "보는 중인 작품을 완료하면 여기에 기록돼요."],
      paused: book ? ["중단한 책이 없어요", "잠시 멈춤 상태의 책도 여기에 함께 모여요."]
        : ["중단한 작품이 없어요", "잠시 멈춤 상태의 작품도 여기에 함께 모여요."],
    };
    var msg = msgs[statusKey];
    return '<div class="empty"><strong>' + esc(msg[0]) + '</strong><p>' + esc(msg[1]) + '</p></div>';
  }

  function recCardHTML(item, mode, latestDate) {
    var m = mode || state.mode;
    var book = isBook(m);
    var creator = itemCreator(item, m);
    var isNew = !!(latestDate && item.recommendDate === latestDate);
    var r = Number(item.rating) || 0;
    var meta = [];
    if (item.recommendDate) meta.push(fmtDate(item.recommendDate) + " 추천");
    if (item.recommendSource) meta.push(item.recommendSource);
    if (itemField(item, m)) meta.push(itemField(item, m));
    var keepLabel = book ? "읽고 싶은 책에 담기" : "보고 싶은 작품에 담기";
    return '<article class="card rec-card" data-card-id="' + esc(item.id) + '">'
      + coverHTML(item, m)
      + '<div class="card-body">'
      + '<span class="status-line">추천' + (isNew ? '<span class="new-badge">새 추천</span>' : "") + '</span>'
      + '<h3>' + esc(item.title) + '</h3>'
      + (creator ? '<p class="creator">' + M(m).creatorLabel + ' · ' + esc(creator) + '</p>' : "")
      + (r > 0 ? '<p class="rating-line"><span class="star">★</span> ' + r.toFixed(1).replace(/\.0$/, "") + ' 평점</p>' : "")
      + (item.recommendReason ? '<p class="reason">' + esc(item.recommendReason) + '</p>' : "")
      + (meta.length ? '<span class="meta">' + esc(meta.join(" · ")) + '</span>' : "")
      + '<div class="rec-actions">'
      + '<button type="button" class="btn primary" data-rec-keep="' + esc(item.id) + '">' + keepLabel + '</button>'
      + '<button type="button" class="btn ghost" data-rec-dismiss="' + esc(item.id) + '">관심 없음</button>'
      + '</div></div></article>';
  }

  function bindRecButtons(root) {
    Array.prototype.forEach.call(root.querySelectorAll("[data-rec-keep]"), function (b) {
      b.addEventListener("click", function () {
        var id = b.getAttribute("data-rec-keep");
        var mode = state.mode;
        b.disabled = true;
        b.textContent = "담는 중…";
        API.call("setRecommendationState", mode, id, "담기")
          .then(function (updated) {
            var L = DATA[mode] || [];
            for (var i = 0; i < L.length; i++) if (L[i].id === id) L[i] = updated;
            changed(mode);
            flashId = id;
            scrollToId = id;
            renderCurrent();
            toast(isBook(mode) ? "읽고 싶은 책에 담았어요." : "보고 싶은 작품에 담았어요.");
          })
          .catch(function (e) {
            b.disabled = false;
            b.textContent = isBook(mode) ? "읽고 싶은 책에 담기" : "보고 싶은 작품에 담기";
            handleApiError(e, "담지 못했어요.");
          });
      });
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-rec-dismiss]"), function (b) {
      b.addEventListener("click", function () {
        var id = b.getAttribute("data-rec-dismiss");
        var mode = state.mode;
        b.disabled = true;
        b.textContent = "처리 중…";
        API.call("setRecommendationState", mode, id, "관심 없음")
          .then(function (updated) {
            var L = DATA[mode] || [];
            for (var i = 0; i < L.length; i++) if (L[i].id === id) L[i] = updated;
            changed(mode);
            renderCurrent();
            toast("추천 목록에서 제외했어요.");
          })
          .catch(function (e) {
            b.disabled = false;
            b.textContent = "관심 없음";
            handleApiError(e, "처리하지 못했어요.");
          });
      });
    });
  }

  function sectionHTML(statusKey, list) {
    var title = M().labels[statusKey];
    var caption = list.length + M().unit;
    var body;
    if (list.length === 0) body = emptyHTML(statusKey);
    else if (statusKey === "rec") {
      var latestDate = "";
      list.forEach(function (i) { if (i.recommendDate && i.recommendDate > latestDate) latestDate = i.recommendDate; });
      var sortedRec = list.slice().sort(function (a, b) {
        return String(b.recommendDate || "").localeCompare(String(a.recommendDate || ""));
      });
      body = '<div class="cards">' + sortedRec.map(function (i) { return recCardHTML(i, state.mode, latestDate); }).join("") + '</div>';
    }
    else if (state.layout === "card") body = '<div class="cards">' + list.map(function (i) { return cardHTML(i, state.mode); }).join("") + '</div>';
    else body = '<div class="rows">' + list.map(function (i) { return rowHTML(i, state.mode); }).join("") + '</div>';
    return '<section class="group" id="section-' + statusKey + '"><div class="group-head"><h2>' + esc(title) + '</h2>'
      + '<span class="caption">' + esc(caption) + '</span></div>' + body + '</section>';
  }

  function renderList() {
    renderSummary();
    renderFieldSelect();
    $("q").placeholder = isBook() ? "제목·저자로 검색" : "제목·감독·출연으로 검색";
    if (!DATA[state.mode] && LOADING[state.mode]) {
      $("listArea").innerHTML = '<div class="loading-box"><span class="spin"></span><span>' + M().place + ' 목록을 불러오는 중…</span></div>';
      return;
    }
    if (!DATA[state.mode] && ERR[state.mode]) {
      $("listArea").innerHTML = '<div class="empty"><strong>목록을 불러오지 못했어요</strong><p>' + esc(ERR[state.mode]) + '</p>'
        + '<div style="margin-top:14px"><button type="button" class="btn primary" id="retryLoad">다시 시도</button></div></div>';
      $("retryLoad").addEventListener("click", function () { loadMode(state.mode, true); });
      return;
    }

    var filtering = !!state.q.trim() || state.field !== "all";
    var keys = state.tab === "record" ? ["done", "paused"] : ["reading", "want", "rec"];
    var html = "";
    var shown = 0;
    keys.forEach(function (k) {
      var list = sectionItems(k);
      if (filtering && list.length === 0) return;
      shown += list.length;
      html += sectionHTML(k, list);
    });
    if (filtering && shown === 0) {
      html = '<div class="empty"><strong>찾는 ' + M().noun + '이 없어요</strong><p>검색어나 ' + M().fieldLabel + ' 선택을 바꿔 보세요.</p></div>';
    }
    $("listArea").innerHTML = html;
    Array.prototype.forEach.call($("listArea").querySelectorAll("[data-open]"), function (b) {
      b.addEventListener("click", function () { openEditById(b.getAttribute("data-open")); });
    });
    bindRecButtons($("listArea"));

    if (flashId) {
      var el = $("listArea").querySelector('[data-card-id="' + flashId + '"]');
      if (el) {
        el.classList.add("flash");
        if (scrollToId === flashId) {
          var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
        }
      }
      flashId = null;
      scrollToId = null;
    }
  }

  /* ========== 상세 / 편집 시트 ========== */
  function optionsHTML(values, current, includeBlank) {
    var html = includeBlank ? '<option value="">선택 안 함</option>' : "";
    return html + values.map(function (v) {
      return '<option value="' + esc(v) + '"' + (v === current ? " selected" : "") + '>' + esc(statusLabel(v)) + '</option>';
    }).join("");
  }

  function starsHTML(rating) {
    var r = Number(rating) || 0;
    return '<div class="stars"><div class="stars-track" id="starsTrack" tabindex="0" role="slider" '
      + 'aria-label="별점" aria-valuemin="0" aria-valuemax="5" aria-valuenow="' + r + '">'
      + '☆☆☆☆☆<span class="stars-fill" id="starsFill" style="width:' + (r / 5 * 100) + '%">★★★★★</span></div>'
      + '<span class="stars-value" id="starsValue">' + (r > 0 ? r.toFixed(1).replace(/\.0$/, "") + "점" : "별점 없음") + '</span>'
      + '<button type="button" class="stars-clear" id="starsClear">지우기</button></div>';
  }

  function setDraftRating(r) {
    touched = true;
    var v = r > 0 ? Math.max(0.5, Math.min(5, Math.round(r * 2) / 2)) : null;
    draft.rating = v;
    var fill = $("starsFill"), val = $("starsValue"), track = $("starsTrack");
    if (fill) fill.style.width = ((v || 0) / 5 * 100) + "%";
    if (val) val.textContent = v ? v.toFixed(1).replace(/\.0$/, "") + "점" : "별점 없음";
    if (track) track.setAttribute("aria-valuenow", v || 0);
  }

  function itemById(id) {
    var list = listFor();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function ownedItem(b) {
    var t = nrm(b.title);
    var list = listFor();
    for (var i = 0; i < list.length; i++) {
      var x = list[i];
      if (!isBook() && b.tmdb && x.tmdb === b.tmdb) return x;
      if (isBook() && b.isbn && x.isbn === b.isbn) return x;
      if (t && nrm(x.title) === t) return x;
    }
    return null;
  }

  function openEditById(id) {
    var it = itemById(id);
    if (!it) return;
    draft = JSON.parse(JSON.stringify(it));
    draftMode = "edit";
    autoDate = false;
    renderSheet();
  }

  function openNew(b) {
    var own = ownedItem(b);
    if (own) {
      toast("이미 " + M().place + "에 있는 " + M().noun + "이어서 상세를 열었어요.");
      openEditById(own.id);
      return;
    }
    draft = JSON.parse(JSON.stringify(b));
    draftMode = "new";
    draft.status = isBook() ? "완료" : "완료";
    draft.rating = null;
    draft.doneDate = todayIso();
    autoDate = true;
    draft.progress = isBook() ? null : "";
    if (!isBook()) draft.platform = draft.platform || "";
    renderSheet();

    var key = isBook() ? draft.isbn : draft.tmdb;
    var capturedMode = state.mode;
    if (!key) { autoField(); return; }
    API.call(isBook() ? "getBookDetail" : "getVideoDetail", key, b)
      .then(function (d) {
        if (!draft || draftMode !== "new" || state.mode !== capturedMode) return;
        if ((isBook() ? draft.isbn : draft.tmdb) !== key) return;
        var keep = {
          status: $("fStatus") ? $("fStatus").value : draft.status,
          rating: draft.rating,
          doneDate: $("fDate") ? $("fDate").value : draft.doneDate,
          field: $("fField") ? $("fField").value : itemField(draft),
          platform: $("fPlatform") ? $("fPlatform").value : (draft.platform || ""),
          progress: $("fProgress") ? $("fProgress").value : (draft.progress || ""),
          review: $("fMemo") ? $("fMemo").value : (draft.review || ""),
        };
        var keys = isBook()
          ? ["title", "author", "publisher", "year", "pages", "cover", "link", "isbn", "desc", "field"]
          : ["title", "type", "year", "director", "cast", "genre", "runtime", "cover", "link", "tmdb", "original", "overview"];
        keys.forEach(function (k) { if (d && d[k]) draft[k] = d[k]; });
        draft.status = keep.status;
        draft.rating = keep.rating;
        draft.doneDate = keep.doneDate;
        draft.progress = keep.progress;
        draft.review = keep.review;
        if (isBook()) draft.field = keep.field || d.field || "";
        else { draft.type = keep.field || d.type || ""; draft.platform = keep.platform; }
        renderSheet();
        if (isBook() && !draft.field) autoField();
      })
      .catch(function () { if (isBook()) autoField(); });
  }

  function autoField() {
    if (!isBook() || !draft || draftMode !== "new" || draft.field || !$("fField") || $("fField").value) return;
    var key = draft.isbn || draft.title;
    if ($("fFieldAuto")) $("fFieldAuto").textContent = "자동 분류 중…";
    API.call("classifyField", {
      title: draft.title, author: draft.author, publisher: draft.publisher, desc: draft.desc, isbn: draft.isbn,
    }).then(function (f) {
      if (!draft || (draft.isbn || draft.title) !== key || !$("fField")) return;
      if ($("fField").value || !f) { if ($("fFieldAuto")) $("fFieldAuto").textContent = ""; return; }
      $("fField").value = f;
      draft.field = f;
      if ($("fFieldAuto")) $("fFieldAuto").textContent = "AI 자동 분류";
    }).catch(function () { if ($("fFieldAuto")) $("fFieldAuto").textContent = ""; });
  }

  function sugKey(d) { return state.mode + ":" + (d.id || d.tmdb || d.isbn || d.title); }

  function drawSug(list, msg) {
    var box = $("aiBox");
    if (!box) return;
    var head = '<div class="ai-box-head"><div class="ai-title">AI 감상 문구 제안 · 누르면 감상평에 추가</div>'
      + '<button type="button" class="text-btn" id="sugMore">다른 문구</button></div>';
    if (msg) {
      box.innerHTML = head + '<div class="ai-msg">' + msg + '</div>';
    } else {
      box.innerHTML = head + list.map(function (t, i) {
        return '<button type="button" class="ai-phrase" data-phrase="' + i + '">' + esc(t) + '<span class="add-hint">추가</span></button>';
      }).join("");
      Array.prototype.forEach.call(box.querySelectorAll("[data-phrase]"), function (b) {
        b.addEventListener("click", function () {
          if (b.classList.contains("used")) return;
          var ta = $("fMemo");
          var phrase = list[Number(b.getAttribute("data-phrase"))];
          ta.value = ta.value.trim() ? ta.value.replace(/\s+$/, "") + " " + phrase : phrase;
          touched = true;
          b.classList.add("used");
          ta.scrollTop = ta.scrollHeight;
        });
      });
    }
    $("sugMore").addEventListener("click", function () { loadSug(true); });
  }

  function loadSug(force) {
    if (!CFG.hasAI || !draft || !$("aiBox")) return;
    var d = draft;
    var k = sugKey(d);
    if (force || !SUG[k]) {
      var item = {};
      ["id", "title", "author", "publisher", "year", "field", "type", "genre", "director", "cast", "rating", "status", "isbn", "tmdb", "desc", "overview"].forEach(function (f) {
        if (d[f] != null && d[f] !== "") item[f] = d[f];
      });
      item.review = $("fMemo") ? $("fMemo").value : (d.review || "");
      SUG[k] = API.call("suggestReview", state.mode, item);
    }
    drawSug([], "문구를 만들고 있어요…");
    if ($("sugMore")) $("sugMore").disabled = true;
    SUG[k].then(function (list) {
      if (!draft || sugKey(draft) !== k) return;
      drawSug(list || [], list && list.length ? "" : "제안할 문구를 찾지 못했어요.");
    }).catch(function (e) {
      delete SUG[k];
      if (!draft || sugKey(draft) !== k) return;
      drawSug([], "문구를 만들지 못했어요: " + esc(emsg(e)));
    });
  }

  function renderSheet() {
    if (!draft) return;
    var book = isBook();
    var m = M();
    var metaLine = book
      ? [draft.author, draft.publisher, draft.year ? draft.year + "년" : "", draft.pages ? draft.pages + "쪽" : ""].filter(Boolean).join(" · ")
      : [draft.type, draft.year ? draft.year + "년" : "", draft.runtime ? draft.runtime + "분" : "", draft.director ? "감독 " + draft.director : ""].filter(Boolean).join(" · ");

    var html = '<div class="sheet-head">' + coverHTML(draft, state.mode)
      + '<div class="sheet-head-main">' + statusLineHTML(draft, state.mode)
      + '<h2>' + esc(draft.title) + '</h2>'
      + (metaLine ? '<p class="creator">' + esc(metaLine) + '</p>' : "")
      + (!book && draft.cast ? '<p class="creator">' + esc(draft.cast) + '</p>' : "")
      + (!book && draft.count ? '<p class="nf-log">넷플릭스 ' + draft.count + '회 시청' + (draft.lastDate ? " · 마지막 " + esc(draft.lastDate) : "") + '</p>' : "")
      + '</div>'
      + '<button type="button" class="btn ghost sheet-close" id="sheetClose" aria-label="상세 닫기">닫기</button></div>'
      + '<div class="form-grid">'
      + '<div><label class="flabel" for="fStatus">상태</label><select class="field-input" id="fStatus">'
      + optionsHTML(statusesFor(), draft.status || m.want, false) + '</select></div>'
      + '<div><label class="flabel" for="fDate">완료일</label><input class="field-input" type="date" id="fDate" value="' + esc(draft.doneDate || "") + '"></div>'
      + '<div><span class="flabel">별점 (반개 단위)</span>' + starsHTML(draft.rating) + '</div>'
      + '<div><label class="flabel" for="fField"><span>' + m.fieldLabel + '</span><span class="auto-tag" id="fFieldAuto"></span></label>'
      + '<select class="field-input" id="fField">' + optionsHTML(fieldsFor(), itemField(draft), true) + '</select></div>'
      + (book
        ? '<div><label class="flabel" for="fProgress">진행 쪽수' + (draft.pages ? " (전체 " + draft.pages + "쪽)" : "") + '</label><input class="field-input" type="number" min="0" inputmode="numeric" id="fProgress" value="' + esc(draft.progress != null ? draft.progress : "") + '" placeholder="예: 120"></div>'
        : '<div><label class="flabel" for="fPlatform">플랫폼</label><select class="field-input" id="fPlatform">' + optionsHTML(CFG.platforms, draft.platform || "", true) + '</select></div>'
          + '<div class="full"><label class="flabel" for="fProgress">진행 메모</label><input class="field-input" type="text" id="fProgress" value="' + esc(draft.progress || "") + '" placeholder="예: 시즌1 4화"></div>')
      + '<div class="full"><label class="flabel" for="fMemo">감상평</label>'
      + '<textarea class="field-input" id="fMemo" placeholder="이 ' + m.noun + '을 어떻게 기억하고 싶은지 적어 보세요">' + esc(draft.review || "") + '</textarea></div>'
      + (CFG.hasAI ? '<div class="full"><div class="ai-box" id="aiBox"></div></div>' : "")
      + '</div>'
      + '<div class="sheet-actions">'
      + (draftMode === "edit" ? '<button type="button" class="btn danger" id="delBtn">삭제</button>' : "")
      + (draft.url ? '<a class="btn ghost" href="' + esc(draft.url) + '" target="_blank" rel="noopener">Notion</a>' : "")
      + '<span class="spacer"></span>'
      + '<button type="button" class="btn" id="cancelBtn">취소</button>'
      + '<button type="button" class="btn primary" id="saveBtn">' + (draftMode === "new" ? m.place + "에 추가" : "저장") + '</button>'
      + '</div><div id="confirmArea"></div>';

    if (book && draftMode === "edit") {
      html += '<div class="notes"><h3>문장 수집</h3>'
        + '<p class="caption">이 책에서 건진 문장을 Notion 페이지에 함께 보관해요.</p>'
        + '<div id="noteList"><div class="loading-box"><span class="spin"></span><span>문장을 불러오는 중…</span></div></div>'
        + '<div class="note-add">'
        + '<label class="flabel" for="noteText">문장 직접 입력</label>'
        + '<textarea class="field-input" id="noteText" placeholder="문장을 적거나 책 사진을 올려 보세요. 여러 장도 한 번에 옮겨 드려요." style="min-height:80px"></textarea>'
        + '<div class="note-prevs hidden" id="notePrev"></div>'
        + '<p class="note-status hidden" id="noteStatus" role="status"></p>'
        + '<label class="note-keep hidden" id="noteKeepRow"><input type="checkbox" id="noteKeep">사진도 함께 저장</label>'
        + '<input class="field-input" id="noteSrc" type="text" placeholder="예: p.123 · 3장" />'
        + '<div class="note-tools">'
        + '<label class="btn ghost">사진 첨부<input type="file" accept="image/*" multiple id="noteFile"></label>'
        + '<button type="button" class="btn ghost hidden" id="noteOcr">다시 읽기</button>'
        + '<span style="flex:1"></span>'
        + '<button type="button" class="btn primary" id="noteAdd">문장 남기기</button>'
        + '</div></div></div>';
    }

    $("sheetPanel").innerHTML = html;
    $("backdrop").classList.add("show");
    $("sheet").classList.add("show");
    $("sheet").scrollTop = 0;

    $("sheetClose").addEventListener("click", closeDetail);
    $("cancelBtn").addEventListener("click", closeDetail);

    var track = $("starsTrack");
    track.addEventListener("click", function (e) {
      var r = track.getBoundingClientRect();
      var ratio = (e.clientX - r.left) / r.width;
      setDraftRating(Math.ceil(ratio * 10) / 2);
    });
    track.addEventListener("keydown", function (e) {
      if (e.key === "ArrowRight" || e.key === "ArrowUp") { setDraftRating((draft.rating || 0) + 0.5); e.preventDefault(); }
      if (e.key === "ArrowLeft" || e.key === "ArrowDown") { setDraftRating((draft.rating || 0) - 0.5); e.preventDefault(); }
    });
    $("starsClear").addEventListener("click", function () { setDraftRating(0); });
    $("fDate").addEventListener("change", function () { autoDate = false; });
    $("fStatus").addEventListener("change", function () {
      var date = $("fDate");
      if (this.value === m.done && !date.value) { date.value = todayIso(); autoDate = true; }
      else if (this.value !== m.done && autoDate) { date.value = ""; autoDate = false; }
    });
    $("fField").addEventListener("change", function () { if ($("fFieldAuto")) $("fFieldAuto").textContent = ""; });

    $("saveBtn").addEventListener("click", saveDraft);
    if ($("delBtn")) $("delBtn").addEventListener("click", confirmDeleteItem);
    if (CFG.hasAI) loadSug(false);
    if (book && draftMode === "edit") bindNotes(draft.id, draft.title, draft.author);
  }

  function saveDraft() {
    if (!draft) return;
    var mode = state.mode;
    var book = isBook(mode);
    var d = draft;
    d.status = $("fStatus").value;
    d.doneDate = $("fDate").value || "";
    if (book) d.field = $("fField").value;
    else { d.type = $("fField").value; d.platform = $("fPlatform").value; }
    d.progress = book ? ($("fProgress").value === "" ? "" : Number($("fProgress").value)) : $("fProgress").value.trim();
    d.review = $("fMemo").value.trim();

    var btn = $("saveBtn");
    btn.disabled = true;
    btn.textContent = "저장 중…";

    var req;
    if (draftMode === "new") {
      req = API.call(book ? "saveBook" : "saveVideo", d);
    } else if (book) {
      req = API.call("updateBook", d.id, {
        status: d.status,
        rating: d.rating == null ? "" : d.rating,
        doneDate: d.doneDate,
        field: d.field,
        progress: d.progress === "" ? "" : d.progress,
        review: d.review,
      });
    } else {
      req = API.call("updateVideo", d.id, {
        status: d.status,
        rating: d.rating == null ? "" : d.rating,
        doneDate: d.doneDate,
        platform: d.platform,
        type: d.type,
        progress: d.progress,
        review: d.review,
      });
    }

    req.then(function (res) {
      var saved = draftMode === "new" ? res.book : res;
      if (!DATA[mode]) DATA[mode] = [];
      var L = DATA[mode];
      var idx = -1;
      for (var i = 0; i < L.length; i++) if (L[i].id === saved.id) idx = i;
      var newlyDone = saved.status === "완료" && (idx < 0 || L[idx].status !== "완료");
      if (idx >= 0) L[idx] = saved;
      else L.unshift(saved);
      changed(mode);

      state.tab = (saved.status === "완료" || saved.status === "중단" || saved.status === "잠시 멈춤") ? "record" : "now";
      flashId = saved.id;
      scrollToId = saved.id;
      closeDetail();
      if (draftMode === "new") {
        state.addDraft = null;
        setView("list");
        toast(res.updated ? "기존 항목을 업데이트했어요." : M(mode).place + "에 추가했어요.");
      } else {
        renderCurrent();
        toast("저장했어요.");
      }
      if (newlyDone) confetti();
    }).catch(function (e) {
      btn.disabled = false;
      btn.textContent = draftMode === "new" ? M(mode).place + "에 추가" : "저장";
      handleApiError(e, "저장하지 못했어요.");
    });
  }

  function confetti() {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var old = $("confetti");
    if (old) old.remove();
    var c = document.createElement("canvas"), g = c.getContext("2d");
    var W = window.innerWidth, H = window.innerHeight, scale = Math.min(window.devicePixelRatio || 1, 2);
    c.id = "confetti";
    c.setAttribute("aria-hidden", "true");
    c.width = W * scale;
    c.height = H * scale;
    g.scale(scale, scale);
    document.body.appendChild(c);
    var colors = ["#e50914", "#ffc83d", "#f4f4f6", "#3ddc97", "#4da3ff", "#ff7ab6"];
    var bits = [];
    for (var i = 0; i < Math.min(220, 100 + W / 8); i++) {
      bits.push({
        x: Math.random() * W, delay: Math.random() * 1.4, speed: H * (0.42 + Math.random() * 0.3),
        w: 6 + Math.random() * 6, h: 9 + Math.random() * 8, sway: 12 + Math.random() * 28,
        phase: Math.random() * 6.28, spin: 3 + Math.random() * 6, color: colors[i % colors.length],
      });
    }
    var start = null;
    window.requestAnimationFrame(function draw(now) {
      if (!c.isConnected) return;
      if (start === null) start = now;
      var t = (now - start) / 1000, falling = false;
      g.clearRect(0, 0, W, H);
      bits.forEach(function (b) {
        var age = t - b.delay, y = age * b.speed - 20;
        if (y < H + 20) falling = true;
        if (age < 0 || y > H + 20) return;
        g.save();
        g.translate(b.x + Math.sin(age * 2.4 + b.phase) * b.sway, y);
        g.rotate(Math.sin(age * 1.7 + b.phase) * 1.2);
        g.scale(1, Math.cos(age * b.spin + b.phase)); // 종이가 뒤집히며 떨어지는 모양
        g.fillStyle = b.color;
        g.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
        g.restore();
      });
      if (falling) window.requestAnimationFrame(draw);
      else c.remove();
    });
  }

  function confirmDeleteItem() {
    if (!draft) return;
    var d = draft;
    var mode = state.mode;
    var important = d.status === "완료" || d.status === M(mode).doing;
    $("confirmArea").innerHTML = '<div class="confirm-box"><strong>이 ' + M(mode).noun + '을 삭제할까요?</strong>'
      + '<p>「' + esc(d.title) + '」 기록이 Notion에서 함께 삭제됩니다.' + (important ? " 완료·진행 중인 기록이며 복구할 수 없습니다." : "") + '</p>'
      + '<div class="row-btns"><button type="button" class="btn danger" id="delYes">삭제하기</button>'
      + '<button type="button" class="btn" id="delNo">그대로 두기</button></div></div>';
    $("delNo").addEventListener("click", function () { $("confirmArea").innerHTML = ""; });
    $("delYes").addEventListener("click", function () {
      var yb = $("delYes");
      yb.disabled = true;
      yb.textContent = "삭제 중…";
      API.call("deleteItem", mode, d.id, d.title)
        .then(function () {
          DATA[mode] = (DATA[mode] || []).filter(function (x) { return x.id !== d.id; });
          changed(mode);
          closeDetail();
          renderCurrent();
          toast("삭제했어요.");
        })
        .catch(function (e) {
          yb.disabled = false;
          yb.textContent = "삭제하기";
          handleApiError(e, "삭제하지 못했어요.");
        });
    });
  }

  function closeDetail() {
    $("backdrop").classList.remove("show");
    $("sheet").classList.remove("show");
    draft = null;
    NOTE_IMGS = [];
    NOTE_JOB++;
    touched = false;
  }

  // 바깥을 누르거나 Esc로 닫을 때. 실수로 닫혀 쓰던 글이 사라지지 않게 먼저 묻는다
  function dismissSheet() {
    if ($("saveBtn") && $("saveBtn").disabled) return;
    var note = $("noteText") && $("noteText").value.trim();
    if ((touched || note || NOTE_IMGS.length) && !window.confirm("저장하지 않은 내용이 있어요. 닫을까요?")) return;
    closeDetail();
  }

  /* ========== 책 문장 수집 + 인용 카드 생성 ========== */
  function loadImageFile(file) {
    return new Promise(function (ok, no) {
      var fr = new FileReader();
      fr.onload = function () {
        var img = new Image();
        img.onload = function () { ok(img); };
        img.onerror = function () { no(new Error("사진을 열 수 없어요.")); };
        img.src = fr.result;
      };
      fr.onerror = function () { no(new Error("사진을 읽을 수 없어요.")); };
      fr.readAsDataURL(file);
    });
  }

  function toCanvas(img, maxSide, rotate) {
    var s = Math.min(1, maxSide / Math.max(img.width, img.height));
    var w = Math.round(img.width * s), h = Math.round(img.height * s);
    var c = document.createElement("canvas");
    var g = c.getContext("2d");
    if (rotate) {
      c.width = h; c.height = w;
      g.translate(h / 2, w / 2); g.rotate(Math.PI / 2);
      g.drawImage(img, -w / 2, -h / 2, w, h);
    } else {
      c.width = w; c.height = h;
      g.drawImage(img, 0, 0, w, h);
    }
    return c;
  }

  function wrapLines(ctx, text, maxWidth) {
    // 책의 줄바꿈은 카드 폭과 맞지 않으므로 문단 안에서는 이어 그린다
    var paragraphs = String(text || "").split(/\r?\n\s*\n/).map(function (p) { return p.replace(/\s*\r?\n\s*/g, " "); });
    var lines = [];
    paragraphs.forEach(function (para) {
      var words = para.split(" ");
      var line = "";
      words.forEach(function (word) {
        var test = line ? line + " " + word : word;
        if (ctx.measureText(test).width > maxWidth && line) {
          lines.push(line);
          line = word;
        } else {
          line = test;
        }
      });
      if (line) lines.push(line);
    });
    return lines;
  }

  function downloadQuoteCard(text, title, author, src) {
    var c = document.createElement("canvas");
    c.width = 1080;
    c.height = 1080;
    var ctx = c.getContext("2d");

    ctx.fillStyle = "#0a0a0e";
    ctx.fillRect(0, 0, 1080, 1080);

    ctx.fillStyle = "#14141b";
    ctx.strokeStyle = "#262633";
    ctx.lineWidth = 2;
    ctx.fillRect(72, 72, 936, 936);
    ctx.strokeRect(72, 72, 936, 936);

    ctx.fillStyle = "#e50914";
    ctx.fillRect(140, 160, 56, 8);

    ctx.fillStyle = "#f4f4f6";
    ctx.font = '700 44px "Pretendard Variable", Pretendard, sans-serif';
    var lines = wrapLines(ctx, text, 800);
    var maxLines = 10;
    if (lines.length > maxLines) {
      lines = lines.slice(0, maxLines);
      lines[maxLines - 1] = lines[maxLines - 1].replace(/\s+$/, "") + "…";
    }
    var y = 260;
    lines.forEach(function (ln) {
      ctx.fillText(ln, 140, y);
      y += 68;
    });

    ctx.fillStyle = "#a8a8b5";
    ctx.font = '600 30px "Pretendard Variable", Pretendard, sans-serif';
    ctx.fillText(title || "", 140, 880);
    ctx.fillStyle = "#7d7d8a";
    ctx.font = '500 24px "Pretendard Variable", Pretendard, sans-serif';
    var foot = [author || "", src || ""].filter(Boolean).join(" · ");
    ctx.fillText(foot, 140, 926);

    var a = document.createElement("a");
    a.href = c.toDataURL("image/png");
    a.download = "quote-" + String(title || "book").replace(/[^\w가-힣-]+/g, "_").slice(0, 24) + ".png";
    a.click();
    toast("인용 카드 이미지를 저장했어요.");
  }

  function clearNoteImgs() {
    NOTE_IMGS = [];
    NOTE_JOB++;
    NOTE_READ = "";
    NOTE_DONE = 0;
    if (!$("notePrev")) return;
    $("noteKeep").checked = false;
    drawNoteImgs();
    setNoteStatus("");
    setNoteReading(false);
  }

  function drawNoteImgs() {
    var many = NOTE_IMGS.length > 1;
    $("notePrev").innerHTML = NOTE_IMGS.map(function (src, i) {
      return '<div class="note-prev"><img src="' + src + '" alt="올린 사진 ' + (i + 1) + '">'
        + (many ? '<span class="n">' + (i + 1) + '</span>' : "")
        + '<button type="button" class="x" data-note-x="' + i + '" aria-label="사진 ' + (i + 1) + ' 빼기">X</button></div>';
    }).join("");
    ["notePrev", "noteOcr", "noteKeepRow"].forEach(function (id) { $(id).classList.toggle("hidden", !NOTE_IMGS.length); });
  }

  // 읽는 중에 빼면 남은 사진으로 다시 읽고, 다 읽은 뒤에 빼면 옮긴 글은 그대로 둔다
  function removeNoteImg(i) {
    var reading = $("noteAdd").disabled;
    NOTE_IMGS.splice(i, 1);
    if (i < NOTE_DONE) NOTE_DONE--;
    if (!NOTE_IMGS.length) { clearNoteImgs(); return; }
    drawNoteImgs();
    if (reading) readNoteImgs();
  }

  function setNoteStatus(msg, busy) {
    var el = $("noteStatus");
    el.innerHTML = (busy ? '<span class="spin"></span>' : "") + "<span>" + esc(msg) + "</span>";
    el.classList.toggle("hidden", !msg);
  }

  function setNoteReading(on) {
    $("noteOcr").disabled = on;
    $("noteAdd").disabled = on;
  }

  function fitNoteText() {
    var ta = $("noteText");
    ta.style.height = "auto";
    if (ta.value) ta.style.height = Math.min(ta.scrollHeight + 2, 420) + "px";
  }

  // 사진을 고르면(보관함·촬영·파일·붙여넣기) 바로 글로 바꾼다
  function addNoteImgs(files) {
    var list = Array.prototype.slice.call(files || []);
    var room = NOTE_MAX - NOTE_IMGS.length;
    if (list.length > room) { toast("사진은 " + NOTE_MAX + "장까지 넣을 수 있어요."); list = list.slice(0, room); }
    if (!list.length) return;
    var job = ++NOTE_JOB;
    setNoteReading(true);
    setNoteStatus("사진을 준비하는 중…", true);
    Promise.all(list.map(function (f) {
      return loadImageFile(f).then(function (img) { return toCanvas(img, 2000).toDataURL("image/jpeg", 0.88); })
        .catch(function (e) { toast(emsg(e)); return ""; });
    })).then(function (urls) {
      if (job !== NOTE_JOB) return;
      NOTE_IMGS = NOTE_IMGS.concat(urls.filter(Boolean));
      if (!NOTE_IMGS.length) { clearNoteImgs(); return; }
      drawNoteImgs();
      readNoteImgs(true);
    });
  }

  // 옮긴 글을 고치지 않았으면 전체를 다시 읽어 바꾼다(쪽을 넘어가는 문장이 이어진다).
  // 고쳤으면 그 글은 두고, 새로 올린 사진만 읽어 뒤에 붙인다
  function readNoteImgs(added) {
    if (!NOTE_IMGS.length) return;
    var job = ++NOTE_JOB;
    var ta = $("noteText");
    var from = added && NOTE_READ && ta.value.indexOf(NOTE_READ) < 0 ? NOTE_DONE : 0;
    var imgs = NOTE_IMGS.slice(from);
    if (!imgs.length) { setNoteReading(false); setNoteStatus(""); return; }
    setNoteReading(true);
    setNoteStatus((imgs.length > 1 ? "사진 " + imgs.length + "장의 글을" : "사진 속 글을") + " 옮겨 적는 중…", true);
    API.call("transcribePhoto", imgs.map(function (u) { return u.split(",")[1]; }), "image/jpeg")
      .then(function (r) {
        if (job !== NOTE_JOB) return;
        setNoteReading(false);
        if (!r || !r.text) { setNoteStatus("사진에서 글을 찾지 못했어요. 더 가까이, 반듯하게 찍어 보세요."); return; }
        var at = !from && NOTE_READ ? ta.value.indexOf(NOTE_READ) : -1;
        if (at >= 0) ta.value = ta.value.slice(0, at) + r.text + ta.value.slice(at + NOTE_READ.length);
        else ta.value = (ta.value ? ta.value + "\n\n" : "") + r.text;
        NOTE_READ = r.text;
        NOTE_DONE = NOTE_IMGS.length;
        fitNoteText();
        var bad = (r.drive || []).map(function (n) { return n + from; }).join(", ");
        setNoteStatus(r.engine === "gemini"
          ? "글을 옮겨 적었어요. 책과 비교해 확인한 뒤 남겨 주세요."
          : (NOTE_IMGS.length > 1 && bad ? bad + "번 사진은 " : "") + "Gemini 대신 기본 문자 인식으로 읽어 문단이 책과 다를 수 있어요. (" + (r.reason || "이유를 알 수 없음") + ")");
      })
      .catch(function (e) {
        if (job !== NOTE_JOB) return;
        setNoteReading(false);
        setNoteStatus("글을 읽지 못했어요. 다시 읽기를 눌러 주세요.");
        handleApiError(e, "글을 읽지 못했어요.");
      });
  }

  function drawNotes(list, pageId, bookTitle, bookAuthor) {
    var el = $("noteList");
    if (!el) return;
    if (!list || !list.length) {
      el.innerHTML = '<div class="empty" style="margin-bottom:16px"><strong>아직 수집한 문장이 없어요</strong><p>아래에서 문장을 직접 적거나 책 사진에서 글자를 읽어 보세요.</p></div>';
      return;
    }
    el.innerHTML = list.slice().reverse().map(function (n, idx) {
      var d = n.created ? n.created.slice(0, 10).replace(/-/g, ".") : "";
      var meta = [n.note || "", d].filter(Boolean).join(" · ");
      if (n.kind === "image") {
        return '<div class="note"><img loading="lazy" src="' + esc(n.url) + '" alt="저장한 이미지" />'
          + '<div class="note-foot"><span class="note-src">' + esc(meta || "사진") + '</span>'
          + '<button type="button" class="text-btn danger" data-note-del="' + esc(n.id) + '">삭제</button></div></div>';
      }
      return '<div class="note"><p>' + esc(n.text) + '</p>'
        + '<div class="note-foot"><span class="note-src">' + esc(meta || "직접 입력") + '</span>'
        + '<button type="button" class="text-btn" data-note-card="' + idx + '">인용 카드 저장</button>'
        + '<button type="button" class="text-btn danger" data-note-del="' + esc(n.id) + '">삭제</button></div></div>';
    }).join("");

    var reversed = list.slice().reverse();
    Array.prototype.forEach.call(el.querySelectorAll("[data-note-card]"), function (b) {
      b.addEventListener("click", function () {
        var n = reversed[Number(b.getAttribute("data-note-card"))];
        if (n && n.text) downloadQuoteCard(n.text, bookTitle, bookAuthor, n.note);
      });
    });
    Array.prototype.forEach.call(el.querySelectorAll("[data-note-del]"), function (b) {
      b.addEventListener("click", function () {
        var id = b.getAttribute("data-note-del");
        b.disabled = true;
        API.call("deleteNote", id)
          .then(function () { return API.call("listNotes", pageId); })
          .then(function (updated) { drawNotes(updated || [], pageId, bookTitle, bookAuthor); toast("문장을 삭제했어요."); })
          .catch(function (e) { b.disabled = false; handleApiError(e, "삭제하지 못했어요."); });
      });
    });
  }

  function bindNotes(pageId, bookTitle, bookAuthor) {
    clearNoteImgs();
    API.call("listNotes", pageId)
      .then(function (list) { if (draft && draft.id === pageId) drawNotes(list || [], pageId, bookTitle, bookAuthor); })
      .catch(function (e) { if ($("noteList")) $("noteList").innerHTML = '<div class="empty"><strong>불러오지 못했어요</strong><p>' + esc(emsg(e)) + '</p></div>'; });

    $("noteFile").addEventListener("change", function () { addNoteImgs(this.files); this.value = ""; });
    $("notePrev").addEventListener("click", function (e) {
      var x = e.target.closest("[data-note-x]");
      if (x) removeNoteImg(Number(x.getAttribute("data-note-x")));
    });
    $("noteText").addEventListener("paste", function (e) {
      var files = Array.prototype.filter.call((e.clipboardData && e.clipboardData.files) || [], function (f) { return /^image\//.test(f.type); });
      if (!files.length) return;
      e.preventDefault();
      addNoteImgs(files);
    });
    $("noteOcr").addEventListener("click", function () { readNoteImgs(); });
    $("noteAdd").addEventListener("click", function () {
      var text = $("noteText").value.trim();
      var src = $("noteSrc").value.trim();
      var imgs = $("noteKeep").checked ? NOTE_IMGS.map(function (u) { return u.split(",")[1]; }) : [];
      if (!text && !imgs.length) { toast(NOTE_IMGS.length ? "글이 비어 있어요. 사진만 남기려면 '사진도 함께 저장'을 켜 주세요." : "문장을 적거나 사진을 넣어 주세요."); return; }
      var btn = $("noteAdd");
      btn.disabled = true;
      btn.textContent = "남기는 중…";
      API.call("addNote", pageId, { text: text, note: src, images: imgs, mime: "image/jpeg" })
        .then(function (list) {
          btn.disabled = false;
          btn.textContent = "문장 남기기";
          $("noteText").value = "";
          $("noteSrc").value = "";
          fitNoteText();
          clearNoteImgs();
          drawNotes(list || [], pageId, bookTitle, bookAuthor);
          toast("문장을 남겼어요.");
        })
        .catch(function (e) { btn.disabled = false; btn.textContent = "문장 남기기"; handleApiError(e, "남기지 못했어요."); });
    });
  }

  /* ========== 추가 화면 ========== */
  function decodeBarcode(img) {
    if (!window.ZXing) return null;
    var hints = new Map();
    hints.set(ZXing.DecodeHintType.POSSIBLE_FORMATS, [ZXing.BarcodeFormat.EAN_13, ZXing.BarcodeFormat.EAN_8, ZXing.BarcodeFormat.UPC_A]);
    hints.set(ZXing.DecodeHintType.TRY_HARDER, true);
    var tries = [[1600, false], [1000, false], [1600, true], [2400, false]];
    for (var i = 0; i < tries.length; i++) {
      try {
        var c = toCanvas(img, tries[i][0], tries[i][1]);
        var src = new ZXing.HTMLCanvasElementLuminanceSource(c);
        var bmp = new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(src));
        var reader = new ZXing.MultiFormatReader();
        reader.setHints(hints);
        var res = reader.decode(bmp);
        if (res && res.getText()) return res.getText();
      } catch (e) {}
    }
    return null;
  }

  function addTabsFor() {
    return isBook()
      ? [["title", "제목 검색"], ["photo", "표지 사진"], ["barcode", "바코드·ISBN"]]
      : [["title", "제목 검색"], ["photo", "포스터 사진"], ["netflix", "넷플릭스 가져오기"]];
  }

  function searchCardHTML(c, idx) {
    var own = ownedItem(c);
    var creator = itemCreator(c);
    var desc = c.desc || c.overview || "";
    var meta = [itemField(c), c.year ? c.year + "년" : "", c.publisher || ""].filter(Boolean).join(" · ");
    return '<button type="button" class="card" data-result="' + idx + '">'
      + coverHTML(c, state.mode)
      + '<span class="card-body"><h3>' + esc(c.title) + '</h3>'
      + (creator ? '<p class="creator">' + M().creatorLabel + ' · ' + esc(creator) + '</p>' : "")
      + (own ? '<p class="owned-note">이미 보유 중 · ' + esc(statusLabel(own.status) || "등록됨") + '</p>' : "")
      + (desc ? '<p class="reason">' + esc(desc) + '</p>' : "")
      + (meta ? '<span class="meta">' + esc(meta) + '</span>' : "")
      + '</span></button>';
  }

  function bindAddResults(root, list) {
    Array.prototype.forEach.call(root.querySelectorAll("[data-result]"), function (b) {
      b.addEventListener("click", function () {
        var c = list[Number(b.getAttribute("data-result"))];
        if (c) openNew(c);
      });
    });
  }

  function renderAdd() {
    $("addTitle").textContent = isBook() ? "책 추가" : "작품 추가";
    $("addTabs").innerHTML = addTabsFor().map(function (t) {
      return '<button type="button" class="tab" data-addtab="' + t[0] + '" aria-pressed="' + (state.addTab === t[0]) + '">' + esc(t[1]) + '</button>';
    }).join("");
    Array.prototype.forEach.call($("addTabs").querySelectorAll("[data-addtab]"), function (b) {
      b.addEventListener("click", function () {
        state.addTab = b.getAttribute("data-addtab");
        state.addResults = [];
        state.addNote = "";
        state.addBusy = "";
        state.addThumb = null;
        renderAdd();
      });
    });

    var pane = $("addPane");
    if (state.addTab === "photo") {
      pane.innerHTML = '<section class="group"><div class="capture-box">'
        + '<h3>' + (isBook() ? "표지 사진으로 찾기" : "포스터 사진으로 찾기") + '</h3>'
        + '<p>사진은 전송 전 1400px로 자동 축소해 글자를 읽습니다.</p>'
        + '<div class="capture-btns">'
        + '<label class="btn primary">사진 찍기<input type="file" accept="image/*" capture="environment" id="photoCam"></label>'
        + '<label class="btn">앨범에서 선택<input type="file" accept="image/*" id="photoPick"></label>'
        + '</div></div>'
        + '<div id="photoStatus"></div><div id="photoResults"></div></section>';
      var onPick = function () { handleAddPhoto(this.files && this.files[0], "cover"); this.value = ""; };
      $("photoCam").addEventListener("change", onPick);
      $("photoPick").addEventListener("change", onPick);
      drawAddStatus("photoStatus", "photoResults");
      return;
    }

    if (state.addTab === "barcode") {
      pane.innerHTML = '<section class="group"><div class="capture-box">'
        + '<h3>바코드·ISBN으로 찾기</h3>'
        + '<p>뒤표지 바코드를 찍거나 ISBN 숫자를 직접 입력해 주세요.</p>'
        + '<div class="capture-btns">'
        + '<label class="btn primary">바코드 찍기<input type="file" accept="image/*" capture="environment" id="bcCam"></label>'
        + '<label class="btn">앨범에서 선택<input type="file" accept="image/*" id="bcPick"></label>'
        + '</div></div>'
        + '<div class="add-search" style="margin-top:14px">'
        + '<div class="search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8"/></svg>'
        + '<input id="isbnQ" type="search" inputmode="numeric" placeholder="ISBN 13자리 또는 10자리 입력" aria-label="ISBN 입력" /></div>'
        + '<button type="button" class="btn primary" id="isbnBtn">조회</button></div>'
        + '<div id="bcStatus"></div><div id="bcResults"></div></section>';
      var onBc = function () { handleAddPhoto(this.files && this.files[0], "barcode"); this.value = ""; };
      $("bcCam").addEventListener("change", onBc);
      $("bcPick").addEventListener("change", onBc);
      var runIsbn = function () {
        var raw = $("isbnQ").value.replace(/[^0-9Xx]/g, "");
        if (!raw) { toast("ISBN을 입력해 주세요."); return; }
        lookupIsbnFlow(raw, null);
      };
      $("isbnBtn").addEventListener("click", runIsbn);
      $("isbnQ").addEventListener("keydown", function (e) { if (e.key === "Enter") runIsbn(); });
      drawAddStatus("bcStatus", "bcResults");
      return;
    }

    if (state.addTab === "netflix") {
      pane.innerHTML = '<section class="group"><div class="capture-box">'
        + '<h3>넷플릭스 시청기록 가져오기</h3>'
        + '<p>Notion 시청 리스트의 회차 기록을 작품별로 묶어, 기존 작품을 제외하고 TMDB 정보로 25개씩 등록합니다.</p>'
        + '<div class="capture-btns">'
        + '<button type="button" class="btn primary" id="nfBtn"' + (state.nfBusy ? " disabled" : "") + '>'
        + (state.nfBusy ? "정리하는 중… (1분쯤 걸려요)" : (state.nfRemaining ? "이어서 가져오기 (남은 " + state.nfRemaining + "개)" : "넷플릭스 기록 가져오기"))
        + '</button></div></div>'
        + (state.nfMsg ? '<div class="status-line-box"><span>' + esc(state.nfMsg) + '</span></div>' : "")
        + '</section>';
      $("nfBtn").addEventListener("click", runNetflixImport);
      return;
    }

    pane.innerHTML = '<section class="group"><div class="group-head"><h2>제목으로 찾기</h2>'
      + '<span class="caption">' + (isBook() ? "알라딘·카카오 검색" : "TMDB 검색") + '</span></div>'
      + '<div class="add-search"><div class="search">'
      + '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8"/></svg>'
      + '<input id="addQ" type="search" placeholder="' + (isBook() ? "책 제목이나 저자" : "영화·드라마 제목") + '" aria-label="추가할 작품 검색" value="' + esc(state.addQuery) + '">'
      + '</div><button type="button" class="btn primary" id="addSearchBtn">검색</button></div>'
      + '<div id="liveResults"></div></section>';

    var input = $("addQ");
    var doSearch = function () {
      state.addQuery = input.value;
      triggerLiveSearch(true);
    };
    $("addSearchBtn").addEventListener("click", doSearch);
    input.addEventListener("input", function () {
      state.addQuery = input.value;
      triggerLiveSearch(false);
    });
    input.addEventListener("keydown", function (e) { if (e.key === "Enter") doSearch(); });
    renderLiveResults();
  }

  function drawAddStatus(statusId, resId) {
    var st = $(statusId), res = $(resId);
    if (!st || !res) return;
    if (state.addBusy) {
      st.innerHTML = '<div class="status-line-box">'
        + (state.addThumb ? '<img src="' + esc(state.addThumb) + '" alt="" />' : '<span class="spin"></span>')
        + '<span>' + esc(state.addBusy) + '</span></div>';
    } else if (state.addNote) {
      st.innerHTML = '<div class="status-line-box">'
        + (state.addThumb ? '<img src="' + esc(state.addThumb) + '" alt="" />' : "")
        + '<span>' + esc(state.addNote) + '</span></div>';
    } else {
      st.innerHTML = "";
    }
    if (state.addResults.length) {
      res.innerHTML = '<div class="results">' + state.addResults.map(searchCardHTML).join("") + '</div>';
      bindAddResults(res, state.addResults);
    } else {
      res.innerHTML = "";
    }
  }

  function triggerLiveSearch(now) {
    var q = state.addQuery.trim();
    clearTimeout(LIVE.timer);
    if (!now && nrm(q) === nrm(LIVE.q)) return;
    LIVE.q = q;
    if (nrm(q).length < 2) {
      LIVE.seq++;
      LIVE.remote = [];
      LIVE.loading = false;
      LIVE.err = "";
      renderLiveResults();
      return;
    }
    var key = state.mode + "|" + nrm(q);
    if (LIVE.cache[key]) {
      LIVE.remote = LIVE.cache[key];
      LIVE.loading = false;
      LIVE.err = "";
      renderLiveResults();
      return;
    }
    LIVE.loading = true;
    LIVE.err = "";
    renderLiveResults();
    var mySeq = ++LIVE.seq;
    var mode = state.mode;
    LIVE.timer = setTimeout(function () {
      API.call(isBook(mode) ? "searchBooks" : "searchVideos", q)
        .then(function (r) {
          var list = Array.isArray(r) ? r : [];
          LIVE.cache[mode + "|" + nrm(q)] = list;
          if (mySeq !== LIVE.seq || mode !== state.mode) return;
          LIVE.remote = list;
          LIVE.loading = false;
          renderLiveResults();
        })
        .catch(function (e) {
          if (mySeq !== LIVE.seq) return;
          LIVE.loading = false;
          LIVE.err = emsg(e);
          renderLiveResults();
          if (e && (e.code === "NO_TOKEN" || e.code === "BAD_TOKEN")) handleApiError(e);
        });
    }, now ? 0 : 420);
  }

  function renderLiveResults() {
    var box = $("liveResults");
    if (!box) return;
    if (LIVE.loading) {
      box.innerHTML = '<div class="loading-box"><span class="spin"></span><span>검색 중…</span></div>';
      return;
    }
    if (LIVE.err) {
      box.innerHTML = '<div class="empty"><strong>검색에 실패했어요</strong><p>' + esc(LIVE.err) + '</p></div>';
      return;
    }
    if (nrm(state.addQuery).length < 2) {
      box.innerHTML = '<p style="color:var(--faint);font-size:14px;margin:6px 0">두 글자 이상 입력하면 검색 결과가 나타납니다.</p>';
      return;
    }
    if (!LIVE.remote.length) {
      box.innerHTML = '<div class="empty"><strong>검색 결과가 없어요</strong><p>다른 검색어로 다시 찾아보세요.</p></div>';
      return;
    }
    box.innerHTML = '<div class="results">' + LIVE.remote.map(searchCardHTML).join("") + '</div>';
    bindAddResults(box, LIVE.remote);
  }

  function lookupIsbnFlow(isbn, thumb) {
    state.addThumb = thumb;
    state.addBusy = "ISBN " + isbn + " 조회 중…";
    state.addNote = "";
    state.addResults = [];
    drawAddStatus("bcStatus", "bcResults");
    API.call("lookupIsbn", isbn)
      .then(function (r) {
        var list = Array.isArray(r) ? r : [];
        state.addBusy = "";
        state.addNote = list.length ? "바코드 " + isbn + " 검색 결과" : "해당 ISBN 책을 찾지 못했어요.";
        state.addResults = list;
        drawAddStatus("bcStatus", "bcResults");
        if (list.length === 1) openNew(list[0]);
      })
      .catch(function (e) {
        state.addBusy = "";
        state.addNote = "찾지 못했어요: " + emsg(e);
        drawAddStatus("bcStatus", "bcResults");
        handleApiError(e);
      });
  }

  function handleAddPhoto(file, kind) {
    if (!file) return;
    var isBc = kind === "barcode";
    var statusId = isBc ? "bcStatus" : "photoStatus";
    var resId = isBc ? "bcResults" : "photoResults";
    var mode = state.mode;
    state.addResults = [];
    state.addNote = "";
    state.addBusy = "사진을 준비하는 중…";
    drawAddStatus(statusId, resId);

    loadImageFile(file).then(function (img) {
      state.addThumb = toCanvas(img, 160).toDataURL("image/jpeg", 0.7);
      if (isBc) {
        state.addBusy = "바코드를 읽는 중…";
        drawAddStatus(statusId, resId);
        var code = decodeBarcode(img);
        if (code) { lookupIsbnFlow(code, state.addThumb); return; }
      }
      state.addBusy = isBc ? "바코드가 흐려서 숫자를 읽어보는 중…" : (isBook(mode) ? "표지" : "포스터") + " 글자를 읽는 중…";
      drawAddStatus(statusId, resId);
      var data = toCanvas(img, 1400).toDataURL("image/jpeg", 0.85);
      return API.call("recognizeImage", data.split(",")[1], "image/jpeg", mode).then(function (r) {
        state.addBusy = "";
        var items = (r && Array.isArray(r.items)) ? r.items : [];
        state.addResults = items;
        if (r && r.mode === "isbn") {
          state.addNote = "사진에서 ISBN " + r.isbn + "을 찾았어요.";
          drawAddStatus(statusId, resId);
          if (items.length === 1) openNew(items[0]);
        } else {
          state.addNote = items.length ? "글자로 찾은 후보입니다." : "글자를 읽지 못했어요.";
          drawAddStatus(statusId, resId);
        }
      });
    }).catch(function (e) {
      state.addBusy = "";
      state.addNote = "처리하지 못했어요: " + emsg(e);
      drawAddStatus(statusId, resId);
      handleApiError(e);
    });
  }

  function runNetflixImport() {
    state.nfBusy = true;
    state.nfMsg = "넷플릭스 기록을 작품별로 묶고 TMDB 정보를 찾는 중…";
    renderAdd();
    API.call("importNetflix", 25)
      .then(function (r) {
        state.nfBusy = false;
        state.nfRemaining = r && r.remaining ? r.remaining : 0;
        var failed = (r && r.failed) ? r.failed.length : 0;
        state.nfMsg = "작품 " + ((r && r.created) || 0) + "개를 추가했어요"
          + (failed ? " · 실패 " + failed + "개" : "")
          + (state.nfRemaining ? " · 남은 작품 " + state.nfRemaining + "개" : " · 모두 정리했어요.");
        DATA.video = null;
        REV.video++;
        loadMode("video", true);
        if (state.view === "add" && state.addTab === "netflix") renderAdd();
      })
      .catch(function (e) {
        state.nfBusy = false;
        state.nfMsg = "가져오지 못했어요: " + emsg(e);
        handleApiError(e);
        if (state.view === "add" && state.addTab === "netflix") renderAdd();
      });
  }

  /* ========== 통계 화면 (클라이언트 계산) ========== */
  function barRows(pairs, accentFirst) {
    var max = Math.max.apply(null, pairs.map(function (p) { return p[1]; }).concat([1]));
    return '<div class="bars">' + pairs.map(function (p, i) {
      var pct = Math.round(p[1] / max * 100);
      return '<div class="bar-row"><span class="bar-label">' + esc(p[0]) + '</span>'
        + '<span class="bar-track"><span class="bar-fill' + (accentFirst && i === 0 && p[1] > 0 ? " accent" : "") + '" style="display:block;width:' + pct + '%"></span></span>'
        + '<span class="bar-count">' + p[1] + M().unit + '</span></div>';
    }).join("") + '</div>';
  }

  function renderRecord() {
    if (!DATA[state.mode] && LOADING[state.mode]) {
      $("recordArea").innerHTML = '<div class="loading-box"><span class="spin"></span><span>통계를 계산하는 중…</span></div>';
      return;
    }
    var curYear = new Date().getFullYear();
    var all = activeListFor();
    var scoped = state.recordScope === "year"
      ? all.filter(function (i) {
        var ref = itemDate(i) || itemAdded(i);
        return String(ref).indexOf(curYear + "-") === 0;
      })
      : all;
    var done = scoped.filter(function (i) { return i.status === "완료"; });
    var rated = scoped.filter(function (i) { return Number(i.rating) > 0; });
    var avg = rated.length ? rated.reduce(function (s, i) { return s + Number(i.rating); }, 0) / rated.length : 0;

    var summary = (state.recordScope === "year" ? curYear + "년 기록 " : "전체 기록 ")
      + "<b>" + scoped.length + M().unit + "</b> · 완료 <b>" + done.length + M().unit + "</b>"
      + (rated.length ? " · 평균 별점 <b>★ " + avg.toFixed(1) + "</b>" : "");

    var statusPairs = statusesFor().map(function (st) {
      return [statusLabel(st), scoped.filter(function (i) { return i.status === st; }).length];
    });
    var fieldPairs = fieldsFor().map(function (f) {
      return [f, scoped.filter(function (i) { return itemField(i) === f; }).length];
    }).filter(function (p) { return p[1] > 0; }).sort(function (a, b) { return b[1] - a[1]; });

    var ratingPairs = [5, 4.5, 4, 3.5, 3].map(function (r) {
      return ["★ " + String(r).replace(/\.0$/, ""), scoped.filter(function (i) { return Number(i.rating) === r; }).length];
    });
    var under = scoped.filter(function (i) { var n = Number(i.rating); return n > 0 && n < 3; }).length;
    if (under) ratingPairs.push(["★ 3 미만", under]);

    var yearMap = {};
    all.filter(function (i) { return i.status === "완료" && /^\d{4}/.test(itemDate(i)); }).forEach(function (i) {
      var y = itemDate(i).slice(0, 4);
      yearMap[y] = (yearMap[y] || 0) + 1;
    });
    var yearPairs = Object.keys(yearMap).sort().reverse().map(function (y) { return [y + "년", yearMap[y]]; });

    var monthPairs = [];
    for (var m = 1; m <= 12; m++) {
      var key = curYear + "-" + String(m).padStart(2, "0");
      var cnt = all.filter(function (i) { return i.status === "완료" && String(itemDate(i)).indexOf(key) === 0; }).length;
      if (cnt > 0 || m <= new Date().getMonth() + 1) monthPairs.push([m + "월", cnt]);
    }

    var platformSection = "";
    if (!isBook()) {
      var pfPairs = CFG.platforms.map(function (pf) {
        return [pf, scoped.filter(function (i) { return i.platform === pf; }).length];
      }).filter(function (p) { return p[1] > 0; }).sort(function (a, b) { return b[1] - a[1]; });
      platformSection = '<section class="group"><div class="group-head"><h2>플랫폼별</h2></div>'
        + (pfPairs.length ? barRows(pfPairs, false) : '<div class="empty"><strong>플랫폼 기록이 없어요</strong><p>상세 화면에서 시청 플랫폼을 선택해 보세요.</p></div>')
        + '</section>';
    }

    $("recordArea").innerHTML = '<p class="record-summary">' + summary + '</p>'
      + '<section class="group"><div class="group-head"><h2>상태별</h2></div>' + barRows(statusPairs, true) + '</section>'
      + '<section class="group"><div class="group-head"><h2>' + M().fieldLabel + '별</h2></div>'
      + (fieldPairs.length ? barRows(fieldPairs, false) : '<div class="empty"><strong>아직 기록이 없어요</strong><p>항목을 추가하면 여기에 집계됩니다.</p></div>') + '</section>'
      + platformSection
      + '<section class="group"><div class="group-head"><h2>' + curYear + '년 월별 완료 추이</h2></div>' + barRows(monthPairs, false) + '</section>'
      + (yearPairs.length ? '<section class="group"><div class="group-head"><h2>연도별 완료 추이</h2></div>' + barRows(yearPairs, false) + '</section>' : "")
      + '<section class="group"><div class="group-head"><h2>평점 분포</h2><span class="caption">별점 ' + rated.length + M().unit + ' 기준</span></div>'
      + barRows(ratingPairs, false) + '</section>';
  }

  /* ========== 연결 설정 시트 ========== */
  function openSettings() {
    var html = '<div class="sheet-head"><div class="sheet-head-main"><h2>연결 설정</h2>'
      + '<p class="creator">API 주소와 이 브라우저에 저장된 접속 토큰을 관리합니다.</p></div>'
      + '<button type="button" class="btn ghost sheet-close" id="sheetClose">닫기</button></div>'
      + '<div class="form-grid">'
      + '<div class="full"><span class="flabel">API 주소 (config.js)</span>'
      + '<input class="field-input" type="text" readonly value="' + esc(API.getUrl() || "미설정") + '" /></div>'
      + '<div class="full"><label class="flabel" for="setToken">API 토큰</label>'
      + '<input class="field-input" id="setToken" type="password" autocomplete="off" value="' + esc(API.getToken()) + '" placeholder="API_TOKEN 입력" /></div>'
      + '<div class="full"><div class="ai-box">'
      + '<div class="ai-box-head"><div class="ai-title">빈 이미지·정보 자동 채우기 (한 번에 25건)</div></div>'
      + '<p class="creator" style="margin:0 0 10px">표지나 포스터가 없는 항목을 알라딘·카카오·TMDB에서 찾아 메타 정보와 함께 채웁니다.</p>'
      + '<div style="display:flex;gap:8px;flex-wrap:wrap">'
      + '<button type="button" class="btn" id="setFillBooks">빈 표지 채우기 (책)</button>'
      + '<button type="button" class="btn" id="setFillVideos">빈 포스터 채우기 (작품)</button>'
      + '</div><div class="ai-msg" id="setFillStatus" style="margin-top:8px"></div></div></div>'
      + '</div>'
      + '<div class="sheet-actions">'
      + '<button type="button" class="btn danger" id="setTokenClear">토큰 지우기</button>'
      + '<span class="spacer"></span>'
      + '<button type="button" class="btn" id="setRefresh">데이터 새로고침</button>'
      + '<button type="button" class="btn primary" id="setTokenSave">저장 후 연결</button>'
      + '</div>';
    $("sheetPanel").innerHTML = html;
    $("backdrop").classList.add("show");
    $("sheet").classList.add("show");
    $("sheetClose").addEventListener("click", closeDetail);
    $("setTokenClear").addEventListener("click", function () {
      API.clearToken();
      DATA.book = null; DATA.video = null;
      closeDetail();
      showTokenGate(true, "저장된 토큰을 지웠습니다.");
    });
    $("setRefresh").addEventListener("click", function () {
      closeDetail();
      loadMode("book", true);
      loadMode("video", true);
      toast("목록을 다시 불러옵니다.");
    });
    $("setTokenSave").addEventListener("click", function () {
      var val = $("setToken").value.trim();
      if (!val) { toast("토큰을 입력해 주세요."); return; }
      API.setToken(val);
      closeDetail();
      bootstrap();
    });
    function runFillMissing(kind) {
      var isBk = kind === "book";
      var btn = $(isBk ? "setFillBooks" : "setFillVideos");
      var other = $(isBk ? "setFillVideos" : "setFillBooks");
      var st = $("setFillStatus");
      if (!btn || !st) return;
      btn.disabled = true;
      if (other) other.disabled = true;
      st.textContent = (isBk ? "빈 표지를" : "빈 포스터를") + " 찾아 채우는 중… (잠시 걸려요)";
      API.call(isBk ? "fillMissingCovers" : "fillMissingPosters", 25)
        .then(function (r) {
          btn.disabled = false;
          if (other) other.disabled = false;
          var done = (r && r.done) || 0;
          var failed = (r && Array.isArray(r.failed)) ? r.failed : [];
          var rem = (r && r.remaining) || 0;
          var msg = done + "건 채움"
            + (failed.length ? " · 실패 " + failed.length + "건 (" + failed.slice(0, 3).join(", ") + (failed.length > 3 ? " 등" : "") + ")" : "")
            + (rem ? " · 남은 " + rem + "건 (한 번 더 눌러 주세요)" : " · 모두 확인 완료");
          st.textContent = msg;
          loadMode(isBk ? "book" : "video", true);
          toast(done + "건의 정보를 채웠어요.");
        })
        .catch(function (e) {
          btn.disabled = false;
          if (other) other.disabled = false;
          st.textContent = "실패: " + emsg(e);
          handleApiError(e, "채우기에 실패했어요.");
        });
    }
    $("setFillBooks").addEventListener("click", function () { runFillMissing("book"); });
    $("setFillVideos").addEventListener("click", function () { runFillMissing("video"); });
  }

  /* ========== 하단 캡슐탭 (표준 스펙) ========== */
  var dockBar = $("dockBar"), dockCapsule = $("dockCapsule");
  var dockButtons = [$("navBook"), $("navMovie"), $("navAdd"), $("navRecord"), $("navStats")];
  var dockPreviewIndex = null;
  var dockLens = { busy: false, center: null, token: 0 };
  var LENS_SX = 1.14, LENS_SY = 1.29;

  function selectedDockIndex() {
    if (state.view === "add") return 2;
    if (state.view === "stats") return 4;
    if (state.tab === "record") return 3;
    return state.mode === "book" ? 0 : 1;
  }
  function dockButtonCenter(index) {
    var btn = dockButtons[index];
    if (!btn) return 0;
    var barRect = dockBar.getBoundingClientRect();
    var btnRect = btn.getBoundingClientRect();
    if (!btnRect.width) return btn.offsetLeft + btn.offsetWidth / 2;
    return (btnRect.left - barRect.left - dockBar.clientLeft) + btnRect.width / 2;
  }
  function nearestDockIndex(x) {
    var best = 0, bestDist = Infinity;
    dockButtons.forEach(function (btn, i) {
      var d = Math.abs(x - dockButtonCenter(i));
      if (d < bestDist) { bestDist = d; best = i; }
    });
    return best;
  }
  function clampLensCenter(center, sx) {
    var half = dockButtons[0].offsetWidth * sx / 2;
    var min = half + 1, max = dockBar.clientWidth - half - 1;
    if (max < min) return dockBar.clientWidth / 2;
    return Math.max(min, Math.min(max, center));
  }
  function renderDockCapsule(center, sx, sy, opacity) {
    var w = dockButtons[0].getBoundingClientRect().width || dockButtons[0].offsetWidth;
    dockLens.center = center;
    dockBar.classList.add("dock-has-capsule");
    dockCapsule.style.width = w + "px";
    dockCapsule.style.transform = "translate3d(" + (center - w / 2) + "px,-50%,0) scale(" + sx + "," + sy + ")";
    if (opacity !== undefined) dockCapsule.style.opacity = opacity;
  }
  function positionDockCapsule(index) {
    if (dockLens.busy || !dockButtons[index]) return;
    if (dockLens.center === null) {
      dockCapsule.classList.add("no-anim");
      renderDockCapsule(dockButtonCenter(index), 1, 1, index === 2 ? "0" : "1");
      void dockCapsule.offsetWidth;
      dockCapsule.classList.remove("no-anim");
      return;
    }
    renderDockCapsule(dockButtonCenter(index), 1, 1, index === 2 ? "0" : "1");
  }
  function syncDockCapsule() { positionDockCapsule(selectedDockIndex()); }
  function setDockPreview(index) {
    if (dockPreviewIndex === index) return;
    dockPreviewIndex = index;
    dockButtons.forEach(function (btn, i) { btn.classList.toggle("dock-preview", i === index); });
  }
  function clearDockPreview() {
    dockPreviewIndex = null;
    dockButtons.forEach(function (btn) { btn.classList.remove("dock-preview"); });
  }
  function updateDockIconScales(center, strength) {
    var spacing = dockButtonCenter(1) - dockButtonCenter(0);
    var sigma = spacing * 0.55;
    dockButtons.forEach(function (btn, i) {
      var d = center - dockButtonCenter(i);
      var g = Math.exp(-(d * d) / (2 * sigma * sigma));
      if (i === 2) {
        var circle = btn.querySelector(".dock-add-circle");
        if (circle) circle.style.transform = "scale(" + (1 + strength * g * 0.62) + ")";
      } else {
        var svg = btn.querySelector("svg");
        if (svg) svg.style.transform = "scale(" + (1 + strength * g) + ")";
      }
    });
    setDockPreview(nearestDockIndex(center));
  }
  function clearDockIconScales() {
    dockButtons.forEach(function (btn) {
      var svg = btn.querySelector("svg");
      if (svg) svg.style.transform = "";
      var circle = btn.querySelector(".dock-add-circle");
      if (circle) circle.style.transform = "";
    });
  }

  function syncDock() {
    Array.prototype.forEach.call(document.querySelectorAll("[data-mode-switch]"), function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-mode-switch") === state.mode);
    });
    $("navBook").setAttribute("aria-pressed", state.view === "list" && state.tab === "now" && state.mode === "book");
    $("navMovie").setAttribute("aria-pressed", state.view === "list" && state.tab === "now" && state.mode === "video");
    $("navRecord").setAttribute("aria-pressed", state.view === "list" && state.tab === "record");
    $("navStats").setAttribute("aria-pressed", state.view === "stats");
    if ($("sideBook")) $("sideBook").setAttribute("aria-pressed", state.view === "list" && state.tab === "now" && state.mode === "book");
    if ($("sideMovie")) $("sideMovie").setAttribute("aria-pressed", state.view === "list" && state.tab === "now" && state.mode === "video");
    if ($("sideRecord")) $("sideRecord").setAttribute("aria-pressed", state.view === "list" && state.tab === "record");
    if ($("sideStats")) $("sideStats").setAttribute("aria-pressed", state.view === "stats");
    var head = $("screenHead"), book = isBook();
    if (state.view === "list" && state.tab === "record") {
      head.classList.remove("hidden");
      $("screenTitle").textContent = book ? "서재 기록" : "극장 기록";
      $("screenCaption").textContent = book ? "다 읽은 책과 중단한 책이 모여 있어요." : "다 본 작품과 중단한 작품이 모여 있어요.";
    } else if (state.view === "stats") {
      head.classList.remove("hidden");
      $("screenTitle").textContent = book ? "서재 통계" : "극장 통계";
      $("screenCaption").textContent = book ? "책 기록이 어떻게 쌓였는지 한눈에 봐요." : "작품 기록이 어떻게 쌓였는지 한눈에 봐요.";
    } else {
      head.classList.add("hidden");
    }
    syncDockCapsule();
  }

  function setView(view) {
    state.view = view;
    $("viewList").classList.toggle("hidden", view !== "list");
    $("viewAdd").classList.toggle("hidden", view !== "add");
    $("viewStats").classList.toggle("hidden", view !== "stats");
    syncDock();
    $("navAdd").setAttribute("aria-pressed", view === "add");
    $("navAdd").setAttribute("aria-label", view === "add" ? "추가 화면 닫기" : (isBook() ? "책 추가하기" : "작품 추가하기"));
    if ($("fabAdd")) {
      $("fabAdd").setAttribute("aria-pressed", view === "add");
      $("fabAdd").setAttribute("aria-label", view === "add" ? "추가 화면 닫기" : (isBook() ? "책 추가하기" : "작품 추가하기"));
    }
    if (API.getToken() && API.hasConfig() && !DATA[state.mode] && !LOADING[state.mode]) loadMode(state.mode, false);
    renderCurrent();
  }

  function renderCurrent() {
    renderSummary();
    if (state.view === "list") renderList();
    else if (state.view === "add") renderAdd();
    else renderRecord();
  }

  function setMode(mode) {
    state.mode = mode;
    state.tab = "now";
    state.field = "all";
    state.addTab = "title";
    state.addResults = [];
    state.addNote = "";
    state.addBusy = "";
    setView("list");
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  function switchModeInPlace(mode) {
    if (mode === state.mode) return;
    state.mode = mode;
    state.field = "all";
    if (state.view === "add") {
      state.addTab = "title";
      state.addQuery = "";
      state.addResults = [];
      state.addNote = "";
      state.addBusy = "";
      LIVE.remote = [];
      LIVE.q = "";
    }
    setView(state.view);
  }

  Array.prototype.forEach.call(document.querySelectorAll("[data-mode-switch]"), function (b) {
    b.addEventListener("click", function () { switchModeInPlace(b.getAttribute("data-mode-switch")); });
  });

  function activateDock(index) {
    if (index === 0) setMode("book");
    else if (index === 1) setMode("video");
    else if (index === 2) {
      if (state.view === "add") { setView("list"); return; }
      setView("add");
      window.scrollTo({ top: 0, behavior: "auto" });
    } else if (index === 3) {
      state.tab = "record";
      setView("list");
      window.scrollTo({ top: 0, behavior: "auto" });
    } else {
      setView("stats");
      window.scrollTo({ top: 0, behavior: "auto" });
    }
  }
  dockButtons.forEach(function (btn, i) { btn.addEventListener("click", function () { activateDock(i); }); });
  Array.prototype.forEach.call(document.querySelectorAll("[data-nav]"), function (btn) {
    btn.addEventListener("click", function () { activateDock(Number(btn.getAttribute("data-nav"))); });
  });
  if ($("fabAdd")) $("fabAdd").addEventListener("click", function () { activateDock(2); });
  if ($("sideSettings")) $("sideSettings").addEventListener("click", openSettings);

  (function () {
    var activePointerId = null, suppressClickUntil = 0;
    var rafId = null, lastTs = 0, targetCenter = 0, inside = true;
    var startIndex = 0, lensProgress = 0;
    var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    function barX(clientX) { return clientX - dockBar.getBoundingClientRect().left; }
    function insideBar(e) {
      var r = dockBar.getBoundingClientRect();
      return e.clientX >= r.left - 10 && e.clientX <= r.right + 10 && e.clientY >= r.top - 14 && e.clientY <= r.bottom + 14;
    }
    function rubberTarget(x) {
      var first = dockButtonCenter(0), last = dockButtonCenter(dockButtons.length - 1);
      if (x < first) return first - Math.min(20, (first - x) * 0.28);
      if (x > last) return last + Math.min(20, (x - last) * 0.28);
      return x;
    }
    function frame(ts) {
      rafId = null;
      if (activePointerId === null) return;
      var dt = lastTs ? Math.min(50, ts - lastTs) : 16;
      lastTs = ts;
      lensProgress = reduceMotion.matches ? 1 : Math.min(1, lensProgress + dt / 170);
      var p = 1 - Math.pow(1 - lensProgress, 3);
      var k = reduceMotion.matches ? 1 : 1 - Math.exp(-dt / 52);
      var cur = dockLens.center === null ? targetCenter : dockLens.center;
      cur += (targetCenter - cur) * k;
      if (Math.abs(targetCenter - cur) < 0.05) cur = targetCenter;
      var sx = 1 + (LENS_SX - 1) * p, sy = 1 + (LENS_SY - 1) * p;
      renderDockCapsule(clampLensCenter(cur, sx), sx, sy, inside ? "1" : "0.55");
      updateDockIconScales(dockLens.center, 0.3 * p);
      rafId = window.requestAnimationFrame(frame);
    }
    function startLoop() { if (rafId === null) { lastTs = 0; rafId = window.requestAnimationFrame(frame); } }
    function stopLoop() { if (rafId !== null) window.cancelAnimationFrame(rafId); rafId = null; }
    function settle(targetIndex, activate) {
      var token = ++dockLens.token;
      dockLens.busy = true;
      dockBar.classList.remove("dock-dragging");
      dockBar.classList.add("dock-settling", "dock-lens");
      var target = dockButtonCenter(targetIndex);
      var clamped = clampLensCenter(target, LENS_SX);
      var dist = Math.abs(clamped - (dockLens.center === null ? clamped : dockLens.center));
      var slideMs = reduceMotion.matches ? 0 : Math.max(210, Math.min(380, 190 + dist * 0.9));
      renderDockCapsule(clamped, LENS_SX, LENS_SY, "1");
      updateDockIconScales(clamped, 0.3);
      if (activate) activateDock(targetIndex);
      window.setTimeout(function () {
        if (token !== dockLens.token) return;
        dockBar.classList.remove("dock-settling", "dock-lens");
        clearDockIconScales();
        renderDockCapsule(target, 1, 1, targetIndex === 2 ? "0" : "1");
        window.setTimeout(function () {
          if (token !== dockLens.token) return;
          dockLens.busy = false;
          clearDockPreview();
          syncDockCapsule();
        }, reduceMotion.matches ? 0 : 300);
      }, slideMs);
    }
    function endGesture(e, activate) {
      if (activePointerId === null || e.pointerId !== activePointerId) return;
      var index = activate ? nearestDockIndex(barX(e.clientX)) : startIndex;
      activePointerId = null;
      stopLoop();
      suppressClickUntil = Date.now() + 600;
      try { if (dockBar.hasPointerCapture && dockBar.hasPointerCapture(e.pointerId)) dockBar.releasePointerCapture(e.pointerId); } catch (err) {}
      settle(index, activate);
    }
    dockBar.addEventListener("pointerdown", function (e) {
      if (activePointerId !== null || (e.button !== undefined && e.button > 0)) return;
      dockLens.token++;
      activePointerId = e.pointerId;
      suppressClickUntil = 0;
      startIndex = selectedDockIndex();
      var m = /matrix\(([^)]+)\)/.exec(window.getComputedStyle(dockCapsule).transform || "");
      if (m) {
        var parts = m[1].split(",").map(Number);
        dockLens.center = parts[4] + parts[0] * dockButtons[0].offsetWidth / 2;
        lensProgress = Math.max(0, Math.min(1, (parts[3] - 1) / (LENS_SY - 1)));
      } else {
        if (dockLens.center === null) dockLens.center = dockButtonCenter(startIndex);
        lensProgress = dockBar.classList.contains("dock-lens") ? 1 : 0;
      }
      inside = true;
      targetCenter = rubberTarget(barX(e.clientX));
      dockLens.busy = true;
      dockBar.classList.remove("dock-settling");
      dockBar.classList.add("dock-dragging", "dock-lens");
      try { dockBar.setPointerCapture(e.pointerId); } catch (err) {}
      startLoop();
      e.preventDefault();
    });
    dockBar.addEventListener("pointermove", function (e) {
      if (e.pointerId !== activePointerId) return;
      inside = insideBar(e);
      targetCenter = rubberTarget(barX(e.clientX));
      e.preventDefault();
    });
    dockBar.addEventListener("pointerup", function (e) { endGesture(e, insideBar(e)); });
    dockBar.addEventListener("pointercancel", function (e) { endGesture(e, false); });
    dockBar.addEventListener("lostpointercapture", function (e) { if (activePointerId !== null && e.pointerId === activePointerId) endGesture(e, false); });
    dockBar.addEventListener("click", function (e) { if (Date.now() < suppressClickUntil) { suppressClickUntil = 0; e.preventDefault(); e.stopPropagation(); } }, true);
    dockBar.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    dockBar.addEventListener("dragstart", function (e) { e.preventDefault(); });
    window.addEventListener("resize", function () {
      dockLens.token++; dockLens.busy = false;
      dockBar.classList.remove("dock-dragging", "dock-settling", "dock-lens");
      clearDockIconScales(); clearDockPreview();
      dockCapsule.classList.add("no-anim");
      syncDockCapsule();
      void dockCapsule.offsetWidth;
      dockCapsule.classList.remove("no-anim");
    });
  })();

  (function () {
    var dock = $("dock"), lastY = window.scrollY || 0, stopTimer = null, ticking = false;
    function show() { dock.classList.remove("dock-hidden"); }
    function hide() {
      if (dockBar.classList.contains("dock-dragging") || dockBar.classList.contains("dock-settling")) return;
      dock.classList.add("dock-hidden");
    }
    window.addEventListener("scroll", function () {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(function () {
        var y = window.scrollY || 0, delta = y - lastY;
        if (delta > 4 && y > 60) hide();
        else if (delta < -4) show();
        lastY = y; ticking = false;
        clearTimeout(stopTimer);
        stopTimer = setTimeout(show, 180);
      });
    }, { passive: true });
  })();

  /* ========== 공통 이벤트 ========== */
  var pressedOutside = false; // 창 안에서 글자를 끌어 고르다 바깥에서 놓은 것은 닫지 않는다
  $("sheet").addEventListener("pointerdown", function (e) { pressedOutside = e.target === this; });
  $("sheet").addEventListener("click", function (e) { if (pressedOutside && e.target === this) dismissSheet(); });
  $("sheetPanel").addEventListener("input", function (e) { if (!/^note/.test(e.target.id)) touched = true; });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && !e.isComposing && $("sheet").classList.contains("show")) dismissSheet();
  });
  $("addBack").addEventListener("click", function () { setView("list"); });
  $("btnSettings").addEventListener("click", openSettings);
  $("gateTokenSave").addEventListener("click", function () {
    var val = $("gateTokenInput").value.trim();
    if (!val) { toast("토큰을 입력해 주세요."); return; }
    API.setToken(val);
    bootstrap();
  });
  $("gateTokenInput").addEventListener("keydown", function (e) {
    if (e.key === "Enter") $("gateTokenSave").click();
  });
  $("q").addEventListener("input", function (e) { state.q = e.target.value; renderList(); });
  $("fieldSel").addEventListener("change", function (e) { state.field = e.target.value; renderList(); });
  $("sortSel").addEventListener("change", function (e) { state.sort = e.target.value; renderList(); });
  $("viewCard").addEventListener("click", function () {
    state.layout = "card";
    $("viewCard").setAttribute("aria-pressed", "true");
    $("viewRow").setAttribute("aria-pressed", "false");
    renderList();
  });
  $("viewRow").addEventListener("click", function () {
    state.layout = "row";
    $("viewRow").setAttribute("aria-pressed", "true");
    $("viewCard").setAttribute("aria-pressed", "false");
    renderList();
  });
  $("scopeYear").addEventListener("click", function () {
    state.recordScope = "year";
    $("scopeYear").setAttribute("aria-pressed", "true");
    $("scopeAll").setAttribute("aria-pressed", "false");
    renderRecord();
  });
  $("scopeAll").addEventListener("click", function () {
    state.recordScope = "all";
    $("scopeAll").setAttribute("aria-pressed", "true");
    $("scopeYear").setAttribute("aria-pressed", "false");
    renderRecord();
  });

  syncDock();
  bootstrap();
})();
