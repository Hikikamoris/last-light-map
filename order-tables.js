(function () {
  "use strict";
  var active = null;

  function model(table) {
    var records = [], grid = [], rowNodes = Array.from(table.rows);
    var meta = rowNodes.map(function (row) { return {height:row.dataset.rowHeight, group:row.parentElement}; });
    rowNodes.forEach(function (row, r) {
      grid[r] = grid[r] || [];
      var c = 0, groupEnd = r + 1;
      while (groupEnd < rowNodes.length && meta[groupEnd].group === meta[r].group) groupEnd++;
      Array.from(row.cells).forEach(function (cell) {
        while (grid[r][c]) c++;
        var item = { cell:cell, r:r, c:c, rows:Math.min(groupEnd-r, cell.rowSpan || groupEnd-r), cols:Math.max(1,cell.colSpan) };
        records.push(item);
        for (var y = r; y < r + item.rows; y++) {
          grid[y] = grid[y] || [];
          for (var x = c; x < c + item.cols; x++) grid[y][x] = item;
        }
        c += item.cols;
      });
    });
    return { records:records, rows:grid.length, cols:Math.max(0, ...grid.map(function (row) { return row.length; })), grid:grid, meta:meta };
  }
  function blank(r, c) {
    var cell = document.createElement("td"); cell.innerHTML = "<br>";
    return { cell: cell, r: r, c: c, rows: 1, cols: 1 };
  }
  function rebuild(table, data) {
    var occupied = [];
    data.records.forEach(function (item) {
      for (var y = item.r; y < item.r + item.rows; y++) {
        occupied[y] = occupied[y] || [];
        for (var x = item.c; x < item.c + item.cols; x++) occupied[y][x] = true;
      }
    });
    for (var r = 0; r < data.rows; r++) {
      for (var c = 0; c < data.cols; c++) {
        if (!occupied[r] || !occupied[r][c]) data.records.push(blank(r, c));
      }
    }
    var groups = [], previous, group;
    for (var y = 0; y < data.rows; y++) {
      var meta = data.meta[y], row = document.createElement("tr");
      if (!group || meta.group !== previous) {
        previous = meta.group;
        group = document.createElement(["THEAD","TBODY","TFOOT"].includes(previous.tagName) ? previous.tagName.toLowerCase() : "tbody");
        groups.push(group);
      }
      if (meta.height) { row.dataset.rowHeight = meta.height; row.style.height = meta.height + "px"; }
      data.records.filter(function (item) { return item.r === y; }).sort(function (a, b) { return a.c - b.c; }).forEach(function (item) {
        item.cell.rowSpan = item.rows; item.cell.colSpan = item.cols;
        row.appendChild(item.cell);
      });
      group.appendChild(row);
    }
    var colgroup = table.querySelector(":scope > colgroup");
    table.replaceChildren(...(colgroup ? [colgroup] : []), ...groups);
  }
  function selectNode(node) {
    var range = document.createRange(), selection = window.getSelection();
    range.selectNode(node); selection.removeAllRanges(); selection.addRange(range);
  }
  function clearTools() {
    active.cell = null;
    active.panel.hidden = active.edges.hidden = active.menu.hidden = true;
    active.edges.replaceChildren();
    active.body.querySelectorAll(".table-cell-selected").forEach(function (el) { el.classList.remove("table-cell-selected"); });
  }
  function editTable(table, replacement, row, col) {
    if (!active.body.isContentEditable || !active.body.contains(table)) return;
    var index = Array.from(active.body.querySelectorAll("table")).indexOf(table);
    if (replacement) replacement.querySelectorAll(".table-cell-selected").forEach(function (el) { el.classList.remove("table-cell-selected"); });
    active.body.focus();
    selectNode(table);
    // Use the same native editing history as typing/paste, one operation per
    // table command. A standalone DOM replace isn't recorded by Ctrl+Z.
    if (!document.execCommand("insertHTML", false, replacement ? replacement.outerHTML : "<p><br></p>")) return;
    if (replacement) {
      var inserted = active.body.querySelectorAll("table")[index];
      if (inserted) {
        var next = model(inserted);
        var target = next.grid[Math.min(row,next.rows-1)]?.[Math.min(col,next.cols-1)] || next.records[0];
        if (target) { focusCell(target.cell); sync(); }
        else clearTools();
      } else clearTools();
    } else clearTools();
    active.changed(true);
  }
  function widths(table, columns) {
    var values = String(table.dataset.columnWidths || "").split(",").map(Number);
    if (values.length !== columns || values.some(function (value) { return !Number.isFinite(value) || value <= 0; })) return Array(columns).fill(100 / columns);
    var total = values.reduce(function (sum, value) { return sum + value; }, 0);
    return values.map(function (value) { return value * 100 / total; });
  }
  function applyWidths(table, values) {
    table.dataset.columnWidths = values.map(function (value) { return value.toFixed(3); }).join(",");
    var group = document.createElement("colgroup");
    values.forEach(function (value) {
      var col = document.createElement("col"); col.dataset.columnWidth = value.toFixed(3); col.style.width = value + "%"; group.appendChild(col);
    });
    var previous = table.querySelector(":scope > colgroup"); if (previous) previous.remove();
    table.prepend(group);
  }
  function focusCell(cell) {
    cell.closest("[contenteditable]").focus();
    var range = document.createRange();
    range.selectNodeContents(cell); range.collapse(true);
    var selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
    active.cell = cell;
  }
  function modify(command, lineOverride) {
    var cell = active.cell, original = cell && cell.closest("table");
    if (!original || !active.body.isContentEditable || !active.body.contains(original)) return;
    if (command === "delete-table") { editTable(original, null); return; }
    var index = model(original).records.findIndex(function (record) { return record.cell === cell; });
    var table = original.cloneNode(true), data = model(table), item = data.records[index];
    if (!item) return;
    var row = item.r, col = item.c;
    if (command === "split") {
      item.rows = item.cols = 1;
    } else if (command === "merge-right" || command === "merge-down") {
      var neighbor = command === "merge-right" ? data.grid[item.r][item.c + item.cols] : data.grid[item.r + item.rows] && data.grid[item.r + item.rows][item.c];
      if (!neighbor) { toast("У этой ячейки нет соседа в выбранном направлении.", "error"); return; }
      if (data.meta[item.r].group !== data.meta[neighbor.r].group) {
        toast("Нельзя объединить заголовок таблицы с её содержимым.", "error"); return;
      }
      var bottom = Math.max(item.r + item.rows, neighbor.r + neighbor.rows);
      var right = Math.max(item.c + item.cols, neighbor.c + neighbor.cols);
      var merging = data.records.filter(function (record) { return record.r < bottom && record.r + record.rows > item.r && record.c < right && record.c + record.cols > item.c; });
      if (merging.some(function (record) { return record.r < item.r || record.c < item.c || record.r + record.rows > bottom || record.c + record.cols > right; })) {
        toast("Сначала разделите соседние объединённые ячейки.", "error"); return;
      }
      merging.sort(function (a, b) { return a.r - b.r || a.c - b.c; }).forEach(function (record) {
        if (record === item) return;
        var paragraph = document.createElement("div");
        while (record.cell.firstChild) paragraph.appendChild(record.cell.firstChild);
        item.cell.appendChild(paragraph);
      });
      data.records = data.records.filter(function (record) { return record === item || !merging.includes(record); });
      item.rows = bottom - item.r; item.cols = right - item.c;
    } else {
      var rowOperation = command.startsWith("row-"), deletion = command.endsWith("delete");
      var axis = rowOperation ? "r" : "c", span = rowOperation ? "rows" : "cols";
      var line = lineOverride ?? (item[axis] + (command.endsWith("after") ? item[span] : 0));
      var oldWidths = rowOperation ? null : widths(table, data.cols);
      if (!deletion && data[span] >= (rowOperation ? 100 : 30)) { toast("Достигнут максимальный размер таблицы.", "error"); return; }
      if (deletion && data[span] <= 1) { modify("delete-table"); return; }
      data.records = data.records.filter(function (record) {
        if (deletion) {
          if (record[axis] === line && record[span] === 1) return false;
          if (record[axis] <= line && record[axis] + record[span] > line) record[span]--;
          else if (record[axis] > line) record[axis]--;
        } else {
          if (record[axis] >= line) record[axis]++;
          else if (record[axis] + record[span] > line) record[span]++;
        }
        return true;
      });
      if (rowOperation) {
        if (deletion) data.meta.splice(line,1);
        else {
          var sourceIndex = Math.max(0, Math.min(data.rows-1, command.endsWith("after") ? line-1 : line));
          data.meta.splice(line,0,{group:data.meta[sourceIndex].group});
        }
        row = line;
      } else {
        if (deletion) oldWidths.splice(line,1);
        else oldWidths.splice(line,0,oldWidths[Math.max(0,Math.min(oldWidths.length-1,command.endsWith("after")?line-1:line))]);
        var sum = oldWidths.reduce(function (a,b) { return a+b; },0);
        applyWidths(table, oldWidths.map(function (value) { return value*100/sum; }));
        col = line;
      }
      data[span] += deletion ? -1 : 1;
    }
    rebuild(table, data);
    editTable(original,table,row,col);
  }
  function edgeButton(text, title, left, top, width, height, action) {
    var button = document.createElement("button"); button.type = "button";
    button.textContent = text; button.title = title; button.setAttribute("aria-label", title);
    button.style.cssText = "left:"+left+"px;top:"+top+"px;width:"+width+"px;height:"+height+"px";
    button.onpointerdown = function (event) { event.preventDefault(); };
    button.onclick = action; active.edges.appendChild(button);
    return button;
  }
  function axisMenu(axis, index, button) {
    var table = active.cell.closest("table"), data = model(table);
    var target = axis === "row" ? data.grid[index]?.[0] : data.grid[0]?.[index];
    if (!target) return;
    var menu = active.menu;
    menu.innerHTML = '<label>Цвет '+(axis === "row" ? 'строки' : 'столбца')+' <input type="color" value="#292b20"></label>'+
      '<button type="button" data-edge-action="add">Добавить '+(axis === "row"?'строку':'столбец')+'</button>'+
      '<button type="button" data-edge-action="previous">Переместить '+(axis === "row"?'выше':'влево')+'</button>'+
      '<button type="button" data-edge-action="next">Переместить '+(axis === "row"?'ниже':'вправо')+'</button>'+
      '<button type="button" data-edge-action="delete">Удалить '+(axis === "row"?'строку':'столбец')+'</button>';
    var rect = button.getBoundingClientRect();
    menu.style.left = Math.max(8,Math.min(rect.left,window.innerWidth-230))+"px";
    menu.style.top = Math.max(70,Math.min(rect.bottom+5,window.innerHeight-250))+"px";
    menu.hidden = false;
    menu.onpointerdown = function (event) { if (event.target.closest("button")) event.preventDefault(); };
    menu.querySelector("input").onchange = function (event) {
      var color = event.target.value, copy = table.cloneNode(true);
      model(copy).records.filter(function (item) { return axis === "row" ? item.r <= index && item.r+item.rows>index : item.c<=index && item.c+item.cols>index; }).forEach(function (item) {
        item.cell.dataset.cellColor = color; item.cell.style.backgroundColor = color;
      });
      menu.hidden=true; editTable(table,copy,target.r,target.c);
    };
    menu.onclick = function (event) {
      var chosen = event.target.closest("[data-edge-action]"); if (!chosen) return;
      var action = chosen.dataset.edgeAction;
      if (action === "add" || action === "delete") { modify(axis+"-"+(action==="add"?"after":"delete"),index+(action==="add"?1:0)); menu.hidden=true; return; }
      var targetIndex = index + (action === "previous" ? -1 : 1), size = axis === "row" ? data.rows : data.cols;
      if (targetIndex<0||targetIndex>=size) return;
      if (axis === "row" && data.meta[index].group !== data.meta[targetIndex].group) { toast("Нельзя переместить строку в другую часть таблицы.", "error"); return; }
      if (data.records.some(function (item) { return axis === "row" ? item.rows>1 : item.cols>1; })) { toast("Перед перемещением разделите объединённые ячейки.", "error"); return; }
      var copy = table.cloneNode(true), next = model(copy), key = axis === "row" ? "r" : "c";
      next.records.forEach(function (item) { if(item[key]===index)item[key]=targetIndex;else if(item[key]===targetIndex)item[key]=index; });
      if (axis === "col") {
        var values = widths(copy,next.cols), previous = values[index]; values[index]=values[targetIndex]; values[targetIndex]=previous;
        applyWidths(copy,values);
      } else {
        var previousRow = next.meta[index]; next.meta[index]=next.meta[targetIndex]; next.meta[targetIndex]=previousRow;
      }
      rebuild(copy,next); menu.hidden=true;
      editTable(table,copy,axis === "row" ? targetIndex : target.r,axis === "col" ? targetIndex : target.c);
    };
  }
  function positionEdges() {
    if (!active || !active.dialog.open) return;
    if (!active.cell || !active.body.contains(active.cell)) { clearTools(); return; }
    var table = active.cell.closest("table"), rect=table.getBoundingClientRect(), bounds=active.dialog.getBoundingClientRect();
    if (rect.bottom < bounds.top+60 || rect.top > bounds.bottom) { active.edges.hidden=true; return; }
    var data=model(table), values=widths(table,data.cols);
    active.edges.hidden=false;
    active.edges.style.cssText="left:"+rect.left+"px;top:"+rect.top+"px;width:"+rect.width+"px;height:"+rect.height+"px";
    active.edges.replaceChildren();
    edgeButton("+","Добавить столбец справа",rect.width+3,0,24,rect.height,function(){
      modify("col-after",data.cols);
    });
    edgeButton("+","Добавить строку снизу",0,rect.height+3,rect.width,24,function(){
      modify("row-after",data.rows);
    });
    edgeButton("Ячейки","Объединение и размеры",Math.max(0,rect.width-108),-55,108,25,function(){active.panel.hidden=!active.panel.hidden;});
    var offset=0;
    values.forEach(function(value,index){
      var left=offset*rect.width/100, width=value*rect.width/100;
      edgeButton("⋮","Меню столбца "+(index+1),left+width/2-10,-27,20,23,function(event){axisMenu("col",index,event.currentTarget);});
      if(index>0) {
        var handle=edgeButton("","Изменить ширину столбца",left-4,0,8,rect.height,function(){});
        handle.className="table-column-resize";
        handle.onpointerdown=function(event){
          event.preventDefault(); handle.setPointerCapture(event.pointerId);
          var start=event.clientX, initial=values.slice(), resized=values.slice(), total=initial[index-1]+initial[index];
          handle.onpointermove=function(move){
            var delta=(move.clientX-start)*100/rect.width, min=Math.min(total/3,30*100/rect.width);
            resized[index-1]=Math.max(min,Math.min(total-min,initial[index-1]+delta));
            resized[index]=total-resized[index-1];
            handle.style.left=(left+(resized[index-1]-initial[index-1])*rect.width/100-4)+"px";
          };
          handle.onpointerup=function(){
            handle.onpointermove=null;handle.onpointerup=null;
            if (resized[index-1] !== initial[index-1] && active.body.contains(table)) {
              var selected=model(table).records.find(function (record) { return record.cell === active.cell; });
              var copy=table.cloneNode(true); applyWidths(copy,resized);
              editTable(table,copy,selected?.r||0,selected?.c||0);
            } else positionEdges();
          };
          handle.onpointercancel=function(){handle.onpointermove=null;positionEdges();};
        };
      }
      offset+=value;
    });
    var item=data.records.find(function(item){return item.cell===active.cell;});
    if(item) {
      var x=values.slice(0,item.c).reduce(function(sum,value){return sum+value;},0)*rect.width/100;
      edgeButton("+","Вставить столбец перед выбранным",x-10,-51,22,22,function(){modify("col-before");});
    }
    Array.from(table.rows).forEach(function(row,index){
      var rowRect=row.getBoundingClientRect();
      edgeButton("⋮","Меню строки "+(index+1),-25,rowRect.top-rect.top+rowRect.height/2-10,20,22,function(event){axisMenu("row",index,event.currentTarget);});
    });
  }
  function sync() {
    if (!active || !active.dialog.open) return;
    if (active.panel.contains(document.activeElement)) return;
    var selection = window.getSelection(), node = selection.anchorNode;
    if (node && node.nodeType !== 1) node = node.parentElement;
    var cell = node && node.closest && node.closest("td,th");
    if (!cell || !active.body.contains(cell)) {
      if (!active.panel.contains(document.activeElement) && !active.menu.contains(document.activeElement)) {
        clearTools();
      }
      return;
    }
    if (active.cell && active.cell.closest("table") !== cell.closest("table")) active.menu.hidden = active.panel.hidden = true;
    active.body.querySelectorAll(".table-cell-selected").forEach(function (element) { element.classList.remove("table-cell-selected"); });
    cell.classList.add("table-cell-selected");
    active.cell = cell;
    active.panel.querySelector("[data-table-width]").value = cell.closest("table").dataset.tableWidth || 100;
    active.panel.querySelector("[data-row-height]").value = cell.parentElement.dataset.rowHeight || 40;
    active.panel.querySelector("[data-cell-width]").value = cell.dataset.cellWidth || 150;
    positionEdges();
  }
  document.addEventListener("selectionchange", sync);
  document.addEventListener("scroll",function(){positionEdges();},true);
  window.addEventListener("resize",positionEdges);
  document.addEventListener("pointerdown",function(event){
    if(active&&!event.target.closest(".table-axis-menu,.table-edge-layer"))active.menu.hidden=true;
  },true);
  window.LLOrderTables = {
    install: function (dialog, body, changed) {
      var panel = document.createElement("div");
      panel.className = "order-table-tools"; panel.hidden = true; panel.contentEditable = "false";
      var actions = [["row-before","Строка ↑"],["row-after","Строка ↓"],["col-before","Столбец ←"],["col-after","Столбец →"],["row-delete","Удалить строку"],["col-delete","Удалить столбец"],["merge-right","Объединить →"],["merge-down","Объединить ↓"],["split","Разделить"],["delete-table","Удалить таблицу"]];
      panel.innerHTML = '<div>' + actions.map(function (action) { return '<button type="button" data-table-action="'+action[0]+'">'+action[1]+'</button>'; }).join("") +
        '</div><div><label>Ширина таблицы, % <input type="number" data-table-width min="20" max="100" value="100"></label>'+
        '<label>Ширина ячейки, px <input type="number" data-cell-width min="40" max="800" value="150"></label>'+
        '<label>Высота строки, px <input type="number" data-row-height min="24" max="400" value="40"></label></div>';
      dialog.querySelector(".order-writing-top").after(panel);
      var edges=document.createElement("div"),menu=document.createElement("div");
      edges.className="table-edge-layer";edges.hidden=true;
      menu.className="table-axis-menu";menu.hidden=true;
      dialog.append(edges,menu);
      active = { dialog: dialog, body: body, panel: panel, edges:edges, menu:menu, cell: null, changed: changed };
      body.addEventListener("input",function (event) {
        if (event.inputType === "historyUndo" || event.inputType === "historyRedo") { sync(); changed(true); }
      });
      panel.onpointerdown = function (event) { if (event.target.closest("button")) event.preventDefault(); };
      panel.onclick = function (event) { var button = event.target.closest("[data-table-action]"); if (button) modify(button.dataset.tableAction); };
      panel.onchange = function (event) {
        var input = event.target, cell = active.cell;
        if (!cell || !body.contains(cell)) return;
        var value = Number(input.value);
        if (!Number.isFinite(value)) return;
        value = Math.round(Math.max(Number(input.min), Math.min(Number(input.max), value)));
        input.value = value;
        var table=cell.closest("table"), records=model(table).records;
        var index=records.findIndex(function(record){return record.cell===cell});
        if(index<0)return;
        var copy=table.cloneNode(true), item=model(copy).records[index];
        if (input.hasAttribute("data-table-width")) { copy.dataset.tableWidth = value; copy.style.width = value + "%"; }
        if (input.hasAttribute("data-cell-width")) { item.cell.dataset.cellWidth = value; item.cell.style.width = value + "px"; }
        if (input.hasAttribute("data-row-height")) { item.cell.parentElement.dataset.rowHeight = value; item.cell.parentElement.style.height = value + "px"; }
        editTable(table,copy,item.r,item.c);
      };
    }
  };
}());

