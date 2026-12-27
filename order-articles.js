(function () {
  "use strict";
  var prefix = "LLARTICLE1\n";
  var allowed = new Set(["P", "BR", "STRONG", "B", "EM", "I", "U", "S", "STRIKE", "H2", "H3", "BLOCKQUOTE", "UL", "OL", "LI", "A", "IMG", "HR", "TABLE", "COLGROUP", "COL", "THEAD", "TBODY", "TFOOT", "TR", "TD", "TH", "VIDEO", "AUDIO", "DIV"]);
  var editorSession = null, selection = null;
  var mediaCache = new Map(), mediaUser = null;
  var expenseKinds = [["food","Еда","порций"],["water","Вода","ед."],["mats","Материалы","ед."],["ammo","Патроны","шт."],["meds","Медикаменты","компл."],["fuel","Топливо","л"],["equipment","Снаряжение","ед."]];
  function editorActor() {
    var auth = window.LLAuthState || {}, profile = auth.profile || {};
    return JSON.stringify([auth.user && auth.user.uid || "", profile.role || "", profile.status || ""]);
  }
  function sessionCurrent(session, dialog) {
    return !!session && editorSession === session && dialog.open && session.actor === editorActor();
  }
  function releaseEditor() { editorSession = null; selection = null; }
  function verdictDecision(value) { return ["Принято", "Отклонено"].includes(value) ? value : ""; }
  function storedDraftTicket(field) {
    var key = field.dataset.wallDraftKey;
    if (!key) return null;
    try {
      var raw = localStorage.getItem(key);
      return raw && JSON.parse(raw).text === field.value ? {key:key,raw:raw} : null;
    } catch (error) { return null; }
  }
  function clearDraftTicket(ticket, field) {
    if (!ticket) return;
    try {
      if (localStorage.getItem(ticket.key) !== ticket.raw) return;
      localStorage.removeItem(ticket.key);
      field.value = "";
    } catch (error) {}
  }
  function expenses(value) {
    if (!value || typeof value !== "object") return null;
    var result = { items: {}, other: "", none: value.none === true };
    if (result.none) return result;
    expenseKinds.forEach(function (kind) {
      var raw = value.items && value.items[kind[0]], amount = typeof raw === "number" ? raw : NaN;
      if (Number.isFinite(amount) && amount > 0 && amount <= 1000000000) result.items[kind[0]] = amount;
    });
    result.other = typeof value.other === "string" ? value.other.trim().slice(0, 1500) : "";
    return result;
  }
  function hasExpenses(value) { return value && (value.none || Object.keys(value.items).length || value.other); }
  function readExpenses() {
    var form = document.getElementById("order-expenses");
    if (!form) return null;
    var value = { items: {}, other: form.querySelector("textarea").value, none: form.querySelector("[data-expense-none]").checked };
    expenseKinds.forEach(function (kind) { value.items[kind[0]] = form.querySelector('[data-expense="'+kind[0]+'"]').valueAsNumber; });
    return expenses(value);
  }
  function expenseForm(value) {
    value = expenses(value) || { items: {}, other: "", none: false };
    return '<section id="order-expenses" aria-labelledby="order-expenses-title"><div class="order-expenses-heading"><div><small>СВОДКА ДЛЯ МАСТЕРА</small><h3 id="order-expenses-title">Итоговые расходы</h3></div><label class="order-expenses-none"><input type="checkbox" data-expense-none'+(value.none?' checked':'')+'>Расходов не было</label></div><p class="order-expenses-help">Укажите все затраты за этот ход. Сводка сохраняется с приказом; списание со склада выполняется отдельно.</p><div class="order-expenses-fields"><div class="order-expenses-grid">'+expenseKinds.map(function(kind){return '<label>'+kind[1]+'<span><input type="number" data-expense="'+kind[0]+'" min="0" max="1000000000" step="any" inputmode="decimal" placeholder="0" value="'+(value.items[kind[0]] || '')+'"><small>'+kind[2]+'</small></span></label>';}).join('')+'</div><label class="order-expenses-other">Другие расходы и пояснения<textarea maxlength="1500" placeholder="Например: 2 батарейки, ремонт машины — 3 детали">'+esc(value.other)+'</textarea></label></div></section>';
  }
  function expenseSummary(value) {
    if (!hasExpenses(value)) return "";
    var section = document.createElement("section"), heading = document.createElement("h3");
    section.className = "order-expenses-summary"; heading.textContent = "Итоговые расходы"; section.append(heading);
    if (value.none) { var none = document.createElement("p"); none.textContent = "Расходов не было."; section.append(none); }
    else {
      var list = document.createElement("dl"); list.className = "order-expenses-grid";
      expenseKinds.forEach(function(kind){if(!value.items[kind[0]])return;var row=document.createElement("div"),name=document.createElement("dt"),amount=document.createElement("dd");name.textContent=kind[1];amount.textContent=value.items[kind[0]].toLocaleString("ru-RU")+' '+kind[2];row.append(name,amount);list.append(row);});
      if (list.children.length) section.append(list);
      if (value.other) { var other=document.createElement("p"); other.className="order-expenses-note"; other.textContent=value.other; section.append(other); }
    }
    return section.outerHTML;
  }

  function hydrateAttachment(element) {
    if (element.dataset.mediaLoading || element.getAttribute("src")) return;
    var api = window.LLAuth, id = element.dataset.orderMedia;
    if (!api || !/^[a-zA-Z0-9]{10,40}$/.test(id)) return;
    element.dataset.mediaLoading = "true";
    var uid = window.LLAuthState && window.LLAuthState.user && window.LLAuthState.user.uid;
    var key = uid + ":" + id;
    if (!mediaCache.has(key)) {
      mediaCache.set(key, api.readArticleMedia(id).then(function (blob) { return URL.createObjectURL(blob); }));
    }
    mediaCache.get(key).then(function (url) {
      if (element.isConnected && uid === mediaUser) element.src = url;
    }).catch(function () {
      mediaCache.delete(key);
      element.dataset.mediaLoading = "error";
      if (!element.isConnected || element.nextElementSibling && element.nextElementSibling.classList.contains("order-media-error")) return;
      var error = document.createElement("span");
      error.className = "order-media-error";
      error.textContent = "Вложение недоступно. ";
      var retry = document.createElement("button"); retry.type = "button"; retry.textContent = "Повторить";
      retry.onclick = function () { element.removeAttribute("data-media-loading"); error.remove(); hydrateMedia(element.parentElement); };
      error.appendChild(retry); element.after(error);
    });
  }
  function hydrateMedia(root) {
    if (root.nodeType === 1 && root.hasAttribute("data-order-media")) hydrateAttachment(root);
    if (root.firstElementChild) root.querySelectorAll("[data-order-media]").forEach(hydrateAttachment);
  }
  function addedMedia(node) {
    if (node.nodeType === 1 && node.isConnected) hydrateMedia(node);
  }
  // An attachment can be inserted directly or inside a newly rendered article.
  new MutationObserver(function (records) {
    records.forEach(function (record) { record.addedNodes.forEach(addedMedia); });
  }).observe(document.body, { childList: true, subtree: true });
  window.addEventListener("ll:auth-state", function () {
    if (editorSession && editorSession.actor !== editorActor()) {
      var editorDialog = document.getElementById("order-writing-dialog");
      releaseEditor();
      if (editorDialog) { if (editorDialog.open) editorDialog.close(); editorDialog.replaceChildren(); }
    }
    var uid = window.LLAuthState && window.LLAuthState.user && window.LLAuthState.user.uid;
    if (uid !== mediaUser) {
      mediaCache.forEach(function (promise) { promise.then(function (url) { URL.revokeObjectURL(url); }).catch(function () {}); });
      mediaCache.clear(); mediaUser = uid;
      document.querySelectorAll("[data-order-media]").forEach(function (el) { el.removeAttribute("src"); el.removeAttribute("data-media-loading"); });
      document.querySelectorAll(".order-media-error").forEach(function (el) { el.remove(); });
    }
    hydrateMedia(document);
  });

  function safeUrl(value) {
    try {
      var url = new URL(value);
      return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
    } catch (error) { return ""; }
  }
  function clean(html) {
    var source = document.createElement("template"), result = document.createElement("div");
    source.innerHTML = String(html || "");
    function append(node, parent) {
      if (node.nodeType === 3) { parent.appendChild(document.createTextNode(node.textContent)); return; }
      if (node.nodeType !== 1 || ["SCRIPT", "STYLE", "IFRAME", "OBJECT"].includes(node.tagName)) return;
      if (!allowed.has(node.tagName)) { Array.from(node.childNodes).forEach(function (child) { append(child, parent); }); return; }
      var element = document.createElement(node.tagName.toLowerCase());
      if (node.tagName === "OL" || node.tagName === "LI") {
        var numbering = node.tagName === "OL" ? "start" : "value";
        var value = node.getAttribute(numbering);
        if (value !== null && /^[+-]?\d{1,10}$/.test(value.trim()) && Number.isSafeInteger(Number(value))) {
          element.setAttribute(numbering, String(Number(value)));
        }
        if (node.tagName === "OL" && node.hasAttribute("reversed")) element.setAttribute("reversed", "");
      }
      if (node.tagName === "TH") {
        var scope = (node.getAttribute("scope") || "").trim().toLowerCase();
        if (/^(row|col|rowgroup|colgroup)$/.test(scope)) element.setAttribute("scope", scope);
      }
      if (["TD", "TH"].includes(node.tagName)) {
        if (/^#[0-9a-f]{6}$/i.test(node.dataset.cellColor || "")) {
          element.dataset.cellColor = node.dataset.cellColor; element.style.backgroundColor = node.dataset.cellColor;
        }
        ["colspan", "rowspan"].forEach(function (name) {
          var span = Math.max(1, Math.min(name === "colspan" ? 30 : 100, Number(node.getAttribute(name)) || 1));
          if (span > 1) element.setAttribute(name, Math.floor(span));
        });
      }
      if (node.tagName === "TABLE" && /^(\d+(\.\d+)?,){0,29}\d+(\.\d+)?$/.test(node.dataset.columnWidths || "")) {
        element.dataset.columnWidths = node.dataset.columnWidths;
      }
      [["TABLE", "tableWidth", 20, 100, "width", "%"], ["COL", "columnWidth", 0.1, 100, "width", "%"], ["TR", "rowHeight", 24, 400, "height", "px"],
        ["TD", "cellWidth", 40, 800, "width", "px"], ["TH", "cellWidth", 40, 800, "width", "px"]].forEach(function (dimension) {
        if (node.tagName !== dimension[0] || !node.dataset[dimension[1]]) return;
        var raw = Math.max(dimension[2], Math.min(dimension[3], Number(node.dataset[dimension[1]])));
        var value = dimension[0] === "COL" ? Math.round(raw * 1000) / 1000 : Math.round(raw);
        if (!Number.isFinite(value)) return;
        element.dataset[dimension[1]] = value;
        element.style[dimension[4]] = value + dimension[5];
      });
      if (node.tagName === "A") {
        var href = safeUrl(node.getAttribute("href"));
        if (href) { element.href = href; element.target = "_blank"; element.rel = "noopener noreferrer"; }
      }
      if (["IMG", "VIDEO", "AUDIO"].includes(node.tagName)) {
        var mediaId = node.getAttribute("data-order-media");
        var src = safeUrl(node.getAttribute("src"));
        if (mediaId && /^[a-zA-Z0-9]{10,40}$/.test(mediaId)) element.dataset.orderMedia = mediaId;
        else if (src) element.src = src;
        else return;
        if (node.tagName === "IMG") { element.alt = node.getAttribute("alt") || ""; element.loading = "lazy"; }
        else { element.controls = true; element.preload = "none"; }
      }
      Array.from(node.childNodes).forEach(function (child) { append(child, element); });
      parent.appendChild(element);
    }
    Array.from(source.content.childNodes).forEach(function (node) { append(node, result); });
    return result.innerHTML;
  }
  function parse(text) {
    if (!String(text || "").startsWith(prefix)) return null;
    try {
      var article = JSON.parse(text.slice(prefix.length));
      if (typeof article.title !== "string" || typeof article.html !== "string") return null;
      return { title: article.title.slice(0, 160), html: clean(article.html), expenses: expenses(article.expenses), decision: verdictDecision(article.decision) };
    } catch (error) { return null; }
  }
  function plainHtml(text) {
    var node = document.createElement("p");
    node.textContent = text || "";
    return node.outerHTML;
  }
  function render(text) {
    var article = parse(text);
    if (!article) return '<div class="pt">' + esc(text || "") + '</div>';
    var node = document.createElement("article"), title = document.createElement("h2");
    node.className = "order-article";
    title.textContent = article.title;
    node.appendChild(title);
    var body = document.createElement("div");
    body.className = "order-article-body";
    body.innerHTML = article.html;
    var headings = Array.from(body.querySelectorAll("h2,h3"));
    if (headings.length) {
      var toc = document.createElement("details"), summary = document.createElement("summary"), list = document.createElement("ol");
      summary.textContent = "Оглавление"; toc.open = true; toc.appendChild(summary);
      headings.forEach(function (heading) {
        var item = document.createElement("li"), button = document.createElement("button");
        button.type = "button"; button.dataset.articleJump = String(headings.indexOf(heading));
        button.textContent = heading.textContent;
        if (heading.tagName === "H3") item.className = "order-toc-sub";
        item.appendChild(button); list.appendChild(item);
      });
      toc.appendChild(list); node.appendChild(toc);
    }
    node.appendChild(body);
    var costs = expenseSummary(article.expenses);
    if (costs) node.insertAdjacentHTML("beforeend", costs);
    return node.outerHTML;
  }
  document.addEventListener("click", function (event) {
    var button = event.target.closest("[data-article-jump]");
    if (!button) return;
    var article = button.closest(".order-article");
    var heading = article.querySelectorAll(".order-article-body h2,.order-article-body h3")[Number(button.dataset.articleJump)];
    if (heading) heading.scrollIntoView({ block: "start", behavior: "smooth" });
  });
  function rememberSelection() {
    var current = window.getSelection(), body = document.getElementById("order-writing-body");
    if (body && current.rangeCount && body.contains(current.anchorNode) && body.contains(current.focusNode)) selection = current.getRangeAt(0).cloneRange();
    positionTools();
  }
  function updateFormatButtons(toolbar) {
    var blocks = { h2: "h2", h3: "h3", p: "p,div", blockquote: "blockquote" };
    var block = String(document.queryCommandValue("formatBlock") || "").toLowerCase();
    var current = window.getSelection(), node = current.anchorNode;
    if (node && node.nodeType !== 1) node = node.parentElement;
    toolbar.querySelectorAll("[data-order-tool]").forEach(function (button) {
      var command = button.dataset.orderTool, applied = false;
      if (["bold", "italic", "underline", "strikeThrough"].includes(command)) applied = document.queryCommandState(command);
      else if (command === "link") applied = !!(node && node.closest("a"));
      else if (blocks[command]) applied = command === "blockquote" ? !!(node && node.closest("blockquote")) : block === command || command === "p" && block === "div";
      button.classList.toggle("on", applied);
      button.setAttribute("aria-pressed", String(applied));
    });
  }
  function positionTools() {
    var dialog = document.getElementById("order-writing-dialog"), body = document.getElementById("order-writing-body");
    if (!dialog || !dialog.open || !body) return;
    var toolbar = dialog.querySelector(".order-writing-tools"), plus = dialog.querySelector("[data-order-plus]");
    toolbar.hidden = true; plus.hidden = true;
    var current = window.getSelection();
    if (!current.rangeCount || !body.contains(current.anchorNode) || !body.contains(current.focusNode)) return;
    updateFormatButtons(toolbar);
    var range = current.getRangeAt(0), bounds = dialog.getBoundingClientRect();
    var rect = range.getBoundingClientRect();
    if (!current.isCollapsed && current.toString().trim()) {
      toolbar.hidden = false;
      toolbar.style.left = Math.max(bounds.left + 8, Math.min(rect.left, bounds.right - toolbar.offsetWidth - 8)) + "px";
      toolbar.style.top = Math.max(bounds.top + 55, rect.top - toolbar.offsetHeight - 8) + "px";
    } else if (current.isCollapsed) {
      var node = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
      var block = node.closest("p,div,li,h2,h3");
      if (!block || !body.contains(block) || block.textContent.trim() || block.querySelector("img,video,audio,table")) return;
      rect = block.getBoundingClientRect();
      plus.hidden = false;
      plus.style.left = Math.max(bounds.left + 8, rect.left - 36) + "px";
      plus.style.top = Math.max(bounds.top + 58, rect.top) + "px";
    }
  }
  document.addEventListener("selectionchange", rememberSelection);
  document.addEventListener("pointerdown", function (event) {
    var menu = document.querySelector("#order-writing-dialog .order-insert-menu");
    if (menu && !event.target.closest(".order-insert-menu,[data-order-plus]")) menu.hidden = true;
  }, true);
  function focusSelection() {
    var body = document.getElementById("order-writing-body");
    body.focus();
    if (selection && body.contains(selection.commonAncestorContainer)) {
      var current = window.getSelection(); current.removeAllRanges(); current.addRange(selection);
    }
  }
  function articleValue() {
    return prefix + JSON.stringify({
      title: document.getElementById("order-writing-title").value.trim(),
      html: clean(document.getElementById("order-writing-body").innerHTML),
      expenses: readExpenses()
    });
  }
  function saveDraft(skipIfUnchanged) {
    var session = editorSession, dialog = document.getElementById("order-writing-dialog");
    if (!sessionCurrent(session, dialog) || session.saving) return;
    var draftField = session.field, value = articleValue();
    var title = document.getElementById("order-writing-title").value.trim();
    var body = document.getElementById("order-writing-body");
    var decision = session.verdictMode ? verdictDecision(dialog.querySelector("#verdict-decision").value) : "";
    var draftValue = decision ? prefix + JSON.stringify(Object.assign(JSON.parse(value.slice(prefix.length)), {decision:decision})) : value;
    var text = title || body.textContent.trim() || body.querySelector("img,video,audio") || hasExpenses(readExpenses()) ? draftValue : "";
    if (skipIfUnchanged === true && draftField.value === text) return;
    draftField.value = text;
    draftField.dispatchEvent(new Event("input", { bubbles: true }));
    session.ticket = storedDraftTicket(draftField);
    var note = document.getElementById("order-writing-note");
    var status = draftField.dataset.wallDraftStatus && document.getElementById(draftField.dataset.wallDraftStatus);
    if (draftField.dataset.wallDraftKey) note.textContent = status ? status.textContent : !text ? "Черновик очищен." :
      session.ticket ? "Черновик сохранён в этом браузере на 12 часов." : "Не удалось сохранить черновик в браузере.";
    if (value.length > 24000) note.textContent = "Приказ слишком большой. Сократите его до 24 000 символов вместе с оформлением.";
  }
  function openEditor(field, onSave, editing, verdictMode) {
    var dialog = document.getElementById("order-writing-dialog");
    if (!dialog) {
      dialog = document.createElement("dialog"); dialog.id = "order-writing-dialog"; document.body.appendChild(dialog);
    }
    if (dialog.open) return false;
    var session = editorSession = { field:field, actor:editorActor(), verdictMode:!!verdictMode, saving:false, uploads:0, ticket:storedDraftTicket(field) };
    selection = null;
    var article = parse(field.value) || { title: "", html: plainHtml(field.value) };
    var tools = [["bold","Ж"],["italic","К"],["underline","Ч"],["strikeThrough","S̶"],["h2","H₂"],["h3","H₃"],["p","Текст"],["blockquote","❝"],["link","Ссылка"]];
    var inserts = [["image","Фото"],["gif","GIF"],["video","Видео"],["audio","Аудио"],["table","Таблица"],["divider","Разделитель"],["insertUnorderedList","• Список"],["insertOrderedList","1. Список"]];
    dialog.innerHTML = '<div class="order-writing-top"><h2>' + (verdictMode ? "Вердикт мастера" : editing ? "Редактировать приказ" : "Новый приказ") +
      '</h2><button type="button" data-order-close>Закрыть</button></div>' +
      '<div class="order-writing-tools" hidden role="toolbar" aria-label="Оформление выделенного текста">' +
      tools.map(function (tool) { return '<button type="button" data-order-tool="'+tool[0]+'">'+tool[1]+'</button>'; }).join("") +
      '</div><button type="button" data-order-plus aria-label="Добавить блок" hidden>+</button><div class="order-insert-menu" hidden>' +
      inserts.map(function (tool) { return '<button type="button" data-order-tool="'+tool[0]+'">'+tool[1]+'</button>'; }).join("") +
      '</div><input type="file" id="order-media-picker" hidden><div class="order-writing-paper"><label class="order-title-label">Заголовок приказа<input id="order-writing-title" maxlength="160" placeholder="Название операции"></label>' +
      '<div id="order-writing-body" class="order-article-body" contenteditable="true" role="textbox" aria-label="Текст приказа" aria-multiline="true"></div>' +
      (!verdictMode && !field.dataset.publicRules ? expenseForm(article.expenses) : "") +
      '</div><div class="order-writing-bottom"><span id="order-writing-note" role="status">Черновик хранится 12 часов после последнего изменения.</span>' +
      (verdictMode ? '<label>Решение<select id="verdict-decision"><option value="">Выберите решение</option><option value="Принято">Принять</option><option value="Отклонено">Отклонить</option></select></label>' : "") +
      '<button type="button" class="pr" data-order-submit>'+(verdictMode?"Опубликовать вердикт":editing?"Сохранить изменения":"Отправить приказ")+'</button></div>';
    var title = document.getElementById("order-writing-title"), body = document.getElementById("order-writing-body");
    title.value = article.title || (verdictMode ? "Вердикт мастера" : ""); body.innerHTML = article.html || "<p><br></p>";
    if (verdictMode) dialog.querySelector("#verdict-decision").value = article.decision || verdictDecision(field.dataset.verdictDecision);
    var expenseSection = dialog.querySelector("#order-expenses");
    if (expenseSection) {
      var toggleExpenses = function () { var none = expenseSection.querySelector("[data-expense-none]").checked; expenseSection.querySelectorAll(".order-expenses-fields input,.order-expenses-fields textarea").forEach(function(input){input.disabled=none;}); expenseSection.classList.toggle("no-expenses",none); };
      expenseSection.querySelector("[data-expense-none]").onchange = toggleExpenses; toggleExpenses();
    }
    dialog.oninput = saveDraft;
    dialog.onscroll = function () { dialog.querySelector(".order-insert-menu").hidden = true; positionTools(); };
    if (window.LLOrderTables) window.LLOrderTables.install(dialog, body, saveDraft);
    var picker = dialog.querySelector("#order-media-picker"), insertMenu = dialog.querySelector(".order-insert-menu");
    async function insertFiles(files) {
      if (!sessionCurrent(session, dialog) || session.saving || session.uploads) return;
      var insertion = selection && selection.cloneRange();
      session.uploads++;
      var submit = dialog.querySelector("[data-order-submit]"), close = dialog.querySelector("[data-order-close]");
      submit.disabled = close.disabled = true;
      document.getElementById("order-writing-note").textContent = "Загружаем вложение…";
      try {
        for (var file of Array.from(files)) {
          var media = field.dataset.publicRules ? await window.LLAuth.uploadRuleMedia(file) : await window.LLAuth.uploadArticleMedia(file, field.dataset.mediaViewer || "");
          if (!sessionCurrent(session, dialog)) return;
          // Insert where the upload started, but don't relocate someone who
          // continued typing or switched fields while the file was in flight.
          var current = window.getSelection(), focused = document.activeElement;
          var live = current.rangeCount && body.contains(current.getRangeAt(0).commonAncestorContainer)
            ? current.getRangeAt(0).cloneRange() : null;
          var backward = live && !live.collapsed && current.anchorNode === live.endContainer && current.anchorOffset === live.endOffset;
          var anchor = insertion && body.contains(insertion.commonAncestorContainer) ? insertion : null;
          var preserve = focused !== body || (live && anchor &&
            (live.startContainer !== anchor.startContainer || live.startOffset !== anchor.startOffset ||
             live.endContainer !== anchor.endContainer || live.endOffset !== anchor.endOffset));
          if (preserve || !anchor) {
            // Use a block boundary when somebody moved on: inserting inside
            // the text node would split it and may collapse their live Range.
            var block = anchor && anchor.endContainer;
            while (block && block !== body && block.parentNode !== body) block = block.parentNode;
            selection = document.createRange();
            if (block && block !== body) selection.setStartAfter(block);
            else { selection.selectNodeContents(body); selection.collapse(false); }
            selection.collapse(true);
          } else {
            // An attachment is an insertion, not a delayed replacement of
            // selected text that may already have been edited.
            selection = anchor.cloneRange(); selection.collapse(false);
          }
          focusSelection();
          var tag = media.mime.startsWith("image/") ? "img" : media.mime.startsWith("video/") ? "video" : "audio";
          var element = document.createElement(tag);
          element.dataset.orderMedia = media.id;
          if (tag === "img") element.alt = media.name;
          else { element.controls = true; element.preload = "none"; }
          document.execCommand("insertHTML", false, element.outerHTML + "<p><br></p>");
          rememberSelection(); insertion = selection && selection.cloneRange();
          if (preserve) {
            if (live && body.contains(live.commonAncestorContainer)) {
              if (backward) current.setBaseAndExtent(live.endContainer, live.endOffset, live.startContainer, live.startOffset);
              else { current.removeAllRanges(); current.addRange(live); }
            }
            if (focused && focused !== body && dialog.contains(focused)) focused.focus({preventScroll:true});
            rememberSelection();
          }
          saveDraft(); hydrateMedia(body);
        }
      } catch (error) {
        if (!sessionCurrent(session, dialog)) return;
        var message = error.code === "permission-denied"
          ? "Firebase пока запрещает загрузку. Мастеру нужно опубликовать правила orderMedia."
          : error.message || "Не удалось загрузить файл.";
        toast(message, "error", 12000);
        document.getElementById("order-writing-note").textContent = message;
      } finally {
        session.uploads--;
        if (sessionCurrent(session, dialog)) { submit.disabled = close.disabled = false; picker.value = ""; }
      }
    }
    picker.onchange = function () { if (picker.files.length) insertFiles(picker.files); };
    body.addEventListener("paste", function (event) {
      event.preventDefault();
      if (!sessionCurrent(session, dialog) || session.saving) return;
      var clipboard = event.clipboardData;
      rememberSelection();
      if (clipboard.files.length) { insertFiles(clipboard.files); return; }
      var html = clipboard.getData("text/html");
      document.execCommand("insertHTML", false, html ? clean(html) : plainHtml(clipboard.getData("text/plain")));
      saveDraft();
    });
    dialog.onclose = function () { if (!dialog.open && editorSession === session) releaseEditor(); };
    dialog.oncancel = function (event) {
      if (!insertMenu.hidden) { insertMenu.hidden = true; event.preventDefault(); return; }
      if (session.saving || session.uploads) event.preventDefault();
    };
    dialog.querySelector(".order-writing-tools").onpointerdown = function (event) { if (event.target.closest("button")) event.preventDefault(); };
    insertMenu.onpointerdown = function (event) { if (event.target.closest("button")) event.preventDefault(); };
    dialog.querySelector("[data-order-plus]").onpointerdown = function (event) { event.preventDefault(); };
    dialog.onclick = async function (event) {
      var button = event.target.closest("button");
      if (!button || !sessionCurrent(session, dialog) || session.saving) return;
      if (button.hasAttribute("data-order-plus")) {
        insertMenu.hidden = !insertMenu.hidden;
        var plusRect = button.getBoundingClientRect(), dialogRect = dialog.getBoundingClientRect();
        insertMenu.style.left = Math.max(dialogRect.left + 8, Math.min(plusRect.left, dialogRect.right - 300)) + "px";
        insertMenu.style.top = Math.min(plusRect.bottom + 6, window.innerHeight - 170) + "px";
        return;
      }
      if (button.hasAttribute("data-order-close")) { if (!session.uploads) dialog.close(); return; }
      var command = button.dataset.orderTool;
      if (command) {
        insertMenu.hidden = true;
        if (["image", "gif", "audio", "video"].includes(command)) {
          if (session.uploads) return;
          picker.accept = command === "image" ? "image/jpeg,image/png,image/webp" : command === "gif" ? "image/gif" : command + "/*";
          picker.click(); return;
        }
        focusSelection();
        if (["h2","h3","p","blockquote"].includes(command)) document.execCommand("formatBlock", false, command);
        else if (["link","image","audio","video"].includes(command)) {
          var url = window.prompt(command === "link" ? "Адрес ссылки" : "Прямая ссылка на файл в интернете (https://…)"); if (!url) return;
          url = safeUrl(url);
          if (!url) { toast("Укажите полный адрес http:// или https://.", "error"); return; }
          focusSelection();
          if (command === "link") document.execCommand("createLink", false, url);
          else {
            var tag = command === "image" ? "img" : command;
            var media = document.createElement(tag); media.src = url;
            if (tag !== "img") { media.controls = true; media.preload = "none"; }
            document.execCommand("insertHTML", false, media.outerHTML+"<p><br></p>");
          }
        } else if (command === "divider") document.execCommand("insertHTML", false, "<hr><p><br></p>");
        else if (command === "table") document.execCommand("insertHTML", false, "<table><tbody>"+Array(3).fill("<tr>"+Array(3).fill("<td>Текст</td>").join("")+"</tr>").join("")+"</tbody></table><p><br></p>");
        else document.execCommand(command, false, null);
        rememberSelection(); saveDraft(); return;
      }
      if (button.hasAttribute("data-order-submit")) {
        if (session.uploads) return;
        var decision = verdictMode ? verdictDecision(dialog.querySelector("#verdict-decision").value) : "";
        if (verdictMode && !decision) { toast("Выберите решение по приказу.", "error"); return; }
        if (expenseSection) {
          var invalid = Array.from(expenseSection.querySelectorAll("input[type=number]")).find(function(input){return !input.disabled && !input.checkValidity();});
          if (invalid) { invalid.reportValidity(); invalid.focus(); return; }
          if (!hasExpenses(readExpenses())) { toast('Укажите итоговые расходы или отметьте «Расходов не было».',"error"); expenseSection.querySelector("input").focus(); return; }
        }
        var value = articleValue();
        if (!title.value.trim() || (!body.textContent.trim() && !body.querySelector("img,video,audio"))) {
          toast("Укажите заголовок и содержание приказа.", "error"); return;
        }
        if (value.length > 24000) { toast("Сократите приказ до 24 000 символов вместе с оформлением.", "error"); return; }
        saveDraft(true);
        var ticket = session.ticket;
        var controls = Array.from(dialog.querySelectorAll("button,input,select,textarea")).map(function(el){return {el:el,disabled:el.disabled}});
        session.saving = true; body.contentEditable = "false";
        controls.forEach(function(control){control.el.disabled=true});
        try {
          var onSuccess = await onSave(value, decision);
          clearDraftTicket(ticket, field);
          if (sessionCurrent(session, dialog)) {
            dialog.close();
            if (typeof onSuccess === "function") onSuccess();
          }
        } catch (error) {
          if (sessionCurrent(session, dialog)) authMessage(error);
        } finally {
          session.saving = false;
          if (sessionCurrent(session, dialog)) {
            controls.forEach(function(control){control.el.disabled=control.disabled});
            body.contentEditable = "true";
          }
        }
      }
    };
    dialog.showModal(); title.focus(); hydrateMedia(body);
    if(window.LLOrderReference && !verdictMode && !field.dataset.publicRules) LLOrderReference.install(dialog,field);
    return true;
  }
  function mount(card) {
    var field = card.querySelector("#wt"), publish = card.querySelector("#wp");
    if (!field || !publish || card.querySelector("[data-write-order]")) return;
    field.hidden = true; publish.hidden = true;
    var button = document.createElement("button");
    button.type = "button"; button.className = "pr"; button.dataset.writeOrder = "";
    button.textContent = field.value ? "Продолжить черновик приказа" : "Написать приказ";
    field.before(button);
    button.onclick = function () {
      openEditor(field, async function (value) {
        await window.LLAuth.createWallEntry(value);
        return function () {
          if (window.LLSquadOrders) window.LLSquadOrders.refresh(); else rWall();
          toast("Приказ отправлен мастеру.", "ok");
        };
      }, false);
    };
  }
  function orderDraftId(order, expected) {
    // Drafts based on an older order or verdict must not appear as current.
    var source = JSON.stringify(expected), hash = 2166136261;
    for (var i = 0; i < source.length; i++) hash = Math.imul(hash ^ source.charCodeAt(i), 16777619);
    return order.id + ":" + (hash >>> 0).toString(36);
  }
  function edit(entry) {
    var auth = window.LLAuth, expected = auth.orderSnapshot(entry), pending = auth.isOrderPending(expected);
    var reopen = false;
    if (!pending) {
      if (!window.isMaster || !isMaster()) {
        toast("Мастер уже вынес вердикт. Этот приказ больше нельзя редактировать.", "error");
        return;
      }
      reopen = confirm("Если изменить текст приказа, прежний вердикт будет снят, а приказ снова будет ждать решения. Продолжить?");
      if (!reopen) return;
    }
    var field = document.createElement("textarea"), draftId = orderDraftId(entry, expected);
    window.LLWallDraft.bind(field, "order-edit", draftId);
    if (!field.value) field.value = expected.text;
    openEditor(field, async function (value) {
      await auth.updateWallEntry(entry.id, "order", value, expected, reopen);
      return function () {
        renderCloudWall(); if (window.LLSquadOrders) window.LLSquadOrders.refresh();
        toast("Приказ обновлён.", "ok");
      };
    }, true);
  }
  document.addEventListener("click", function (event) {
    var button = event.target.closest("[data-article-verdict]");
    if (!button || !window.isMaster || !isMaster()) return;
    var id = button.dataset.articleVerdict, field = document.createElement("textarea"), auth = window.LLAuth;
    var order = window.LLSquadOrders && window.LLSquadOrders.find(id) || auth.wallEntries().find(function (entry) { return entry.id === id && entry.kind === "order"; });
    if (!order) { toast("Не удалось найти приказ. Обновите список.", "error"); return; }
    var expected = auth.orderSnapshot(order), draftId = orderDraftId(order, expected);
    field.dataset.mediaViewer = order.authorUid || "";
    window.LLWallDraft.bind(field, "verdict", draftId);
    if (!field.value) {
      field.value = expected.verdict || "";
      field.dataset.verdictDecision = verdictDecision(expected.status);
    }
    openEditor(field, async function (value, decision) {
      await auth.decideOrder(id, decision, value, expected);
      return function () {
        if (typeof renderCloudVerdicts === "function") renderCloudVerdicts();
        renderCloudWall(); toast("Вердикт опубликован.", "ok");
      };
    }, false, true);
  });
  window.LLArticles = { render: render, mount: mount, edit: edit, parse: parse, open: openEditor };
}());
