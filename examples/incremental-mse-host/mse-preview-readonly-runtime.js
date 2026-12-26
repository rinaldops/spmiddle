/* SPMIDDLE read-only preview runtime: Id/Title/Category/Status/Date, bounded to 50 items. */
(function () {
  "use strict";

  var root = document.querySelector(
    '[data-spmiddle-mse-root][data-spmiddle-instance="preview"]'
  );

  if (!root || root.dataset.mounted === "true") {
    return;
  }

  root.dataset.mounted = "true";

  var state = {
    query: "",
    category: "all",
    status: "all",
    sort: "newest",
    layout: "list"
  };
  var sitePath = root.dataset.sitePath || "/sites/example";
  var listTitle = root.dataset.listTitle || "Publications";
  var fields = {
    category: root.dataset.fieldCategory || "Category",
    status: root.dataset.fieldStatus || "Status",
    publicationDate: root.dataset.fieldDate || "PublicationDate"
  };
  var metrics = {
    rootMounts: 1,
    fullReloads: 0,
    internalNavigations: 0,
    affectedRegions: [],
    fallbacks: 0
  };
  var items = [];
  var itemsRegion = root.querySelector("[data-spmiddle-items]");
  var statusRegion = root.querySelector("[data-spmiddle-status]");
  var metricsRegion = root.querySelector("[data-spmiddle-metrics]");
  var queryInput = root.querySelector("#spmiddle-query");
  var filterSelect = root.querySelector("#spmiddle-filter");
  var statusSelect;
  var sortSelect;

  function ensureLabel(control, text) {
    if (root.querySelector('label[for="' + control.id + '"]')) {
      return;
    }
    var label = document.createElement("label");
    label.htmlFor = control.id;
    label.textContent = text;
    control.parentNode.insertBefore(label, control);
  }

  function ensureStatusSelect() {
    statusSelect = root.querySelector("#spmiddle-status-filter");
    if (!statusSelect) {
      statusSelect = document.createElement("select");
      statusSelect.id = "spmiddle-status-filter";
      statusSelect.innerHTML = '<option value="all">Todos os estados</option>';
      filterSelect.parentNode.insertBefore(statusSelect, filterSelect.nextSibling);
    }
    statusSelect.setAttribute("aria-label", "Filtro por estado editorial");
    ensureLabel(statusSelect, "Estado editorial");
  }

  function ensureSortSelect() {
    sortSelect = root.querySelector("#spmiddle-sort");
    if (!sortSelect) {
      sortSelect = document.createElement("select");
      sortSelect.id = "spmiddle-sort";
      sortSelect.innerHTML =
        '<option value="newest">Mais recentes</option>' +
        '<option value="oldest">Mais antigas</option>';
      statusSelect.parentNode.insertBefore(sortSelect, statusSelect.nextSibling);
    }
    sortSelect.setAttribute("aria-label", "Ordenação por data de publicação");
    ensureLabel(sortSelect, "Ordenação por data de publicação");
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, function (character) {
      return {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
      }[character];
    });
  }

  function renderMetrics() {
    metricsRegion.textContent =
      "rootMounts=" + metrics.rootMounts +
      " fullReloads=" + metrics.fullReloads +
      " internalNavigations=" + metrics.internalNavigations +
      " affectedRegion=" + metrics.affectedRegions.join(",") +
      " fallbacks=" + metrics.fallbacks;
  }

  function visibleItems() {
    var query = state.query.toLowerCase();
    var visible = items.filter(function (item) {
      var matchesQuery =
        !query || item.title.toLowerCase().indexOf(query) >= 0;
      var matchesCategory =
        state.category === "all" || item.category === state.category;
      var matchesStatus =
        state.status === "all" || item.status === state.status;
      return matchesQuery && matchesCategory && matchesStatus;
    });
    return visible.map(function (item, index) {
      return { item: item, index: index, timestamp: dateTimestamp(item.publicationDate) };
    }).sort(function (left, right) {
      var leftValid = left.timestamp !== null;
      var rightValid = right.timestamp !== null;
      if (leftValid !== rightValid) {
        return leftValid ? -1 : 1;
      }
      if (!leftValid) {
        return left.index - right.index;
      }
      if (left.timestamp !== right.timestamp) {
        return state.sort === "oldest"
          ? left.timestamp - right.timestamp
          : right.timestamp - left.timestamp;
      }
      return left.index - right.index;
    }).map(function (entry) {
      return entry.item;
    });
  }

  function dateTimestamp(value) {
    if (!value) {
      return null;
    }
    var timestamp = Date.parse(value);
    return Number.isFinite(timestamp) ? timestamp : null;
  }

  function renderItems() {
    var visible = visibleItems();
    itemsRegion.innerHTML = visible.map(function (item) {
      return (
        '<article class="spmiddle-item">' +
          "<strong>" + escapeHtml(item.title) + "</strong>" +
          "<br><span>Categoria: " + escapeHtml(item.category || "(sem categoria)") +
          "</span><br><span>Estado: " + escapeHtml(item.status || "(sem estado)") +
          "</span><br><span>Publicado em: " +
          escapeHtml(formatDate(item.publicationDate)) +
          "</span><br><span>Registro " + escapeHtml(item.id) + "</span>" +
        "</article>"
      );
    }).join("") || "<p>Nenhum registro encontrado.</p>";
    itemsRegion.dataset.layout = state.layout;
    itemsRegion.setAttribute("aria-busy", "false");
  }

  function formatDate(value) {
    if (!value) {
      return "(sem data)";
    }
    var date = new Date(value);
    return Number.isNaN(date.getTime())
      ? "(data inválida)"
      : date.toLocaleDateString("pt-BR", { timeZone: "UTC" });
  }

  function renderFilterOptions() {
    var categories = items
      .map(function (item) { return item.category; })
      .filter(function (category, index, values) {
        return category && values.indexOf(category) === index;
      })
      .sort(function (left, right) {
        return left.localeCompare(right, "pt-BR");
      });
    var selected = state.category;
    filterSelect.innerHTML = '<option value="all">Todos</option>' +
      categories.map(function (category) {
        return '<option value="' + escapeHtml(category) + '">' +
          escapeHtml(category) + '</option>';
      }).join("");
    filterSelect.value = categories.indexOf(selected) >= 0 ? selected : "all";
    state.category = filterSelect.value;

    var statuses = items
      .map(function (item) { return item.status; })
      .filter(function (status, index, values) {
        return status && values.indexOf(status) === index;
      })
      .sort(function (left, right) {
        return left.localeCompare(right, "pt-BR");
      });
    var selectedStatus = state.status;
    statusSelect.innerHTML = '<option value="all">Todos os estados</option>' +
      statuses.map(function (status) {
        return '<option value="' + escapeHtml(status) + '">' +
          escapeHtml(status) + '</option>';
      }).join("");
    statusSelect.value = statuses.indexOf(selectedStatus) >= 0 ? selectedStatus : "all";
    state.status = statusSelect.value;
  }

  function renderSortOptions() {
    sortSelect.value = state.sort === "oldest" ? "oldest" : "newest";
  }

  function updateItems(message) {
    metrics.affectedRegions.push("items");
    statusRegion.textContent = message;
    renderItems();
    renderMetrics();
  }

  function loadItems() {
    statusRegion.textContent = "Carregando publicações...";
    itemsRegion.setAttribute("aria-busy", "true");

    var path =
      sitePath + "/_api/web/lists/getbytitle('" + listTitle + "')/items" +
      "?$select=Id,Title," + fields.category + "," + fields.status + "," + fields.publicationDate + "&$top=50";

    fetch(path, {
      method: "GET",
      headers: { Accept: "application/json;odata=nometadata" },
      cache: "no-store"
    })
      .then(function (response) {
        if (!response.ok) {
          throw new Error("HTTP " + response.status);
        }
        return response.json();
      })
      .then(function (payload) {
        items = (payload.value || []).map(function (item) {
          return {
            id: item.Id,
            title: item.Title || "(sem título)",
            category: item[fields.category] || "",
            status: item[fields.status] || "",
            publicationDate: item[fields.publicationDate] || ""
          };
        });
        renderFilterOptions();
        renderSortOptions();
        statusRegion.textContent =
          "Leitura concluída: " + items.length + " publicações";
        renderItems();
        renderMetrics();
      })
      .catch(function () {
        items = [];
        itemsRegion.innerHTML = "<p>Não foi possível carregar as publicações.</p>";
        itemsRegion.setAttribute("aria-busy", "false");
        statusRegion.textContent = "Erro na leitura das publicações";
        renderMetrics();
      });
  }

  root.querySelector('[data-spmiddle-action="query"]').addEventListener(
    "click",
    function () {
      state.query = queryInput.value;
      updateItems("Consulta interna concluída");
    }
  );

  root.querySelector('[data-spmiddle-action="filter"]').addEventListener(
    "click",
    function () {
      state.category = root.querySelector("#spmiddle-filter").value;
      state.status = statusSelect.value;
      state.sort = sortSelect.value;
      updateItems("Filtros por categoria e estado concluídos");
    }
  );

  root.querySelector('[data-spmiddle-action="update"]').addEventListener(
    "click",
    function () {
      statusRegion.textContent =
        "Modo somente leitura: atualização não disponível";
      renderMetrics();
    }
  );

  root.querySelector('[data-spmiddle-action="layout"]').addEventListener(
    "click",
    function () {
      state.layout = state.layout === "list" ? "compact" : "list";
      metrics.affectedRegions.push("layout");
      statusRegion.textContent = "Layout interno atualizado";
      renderItems();
      renderMetrics();
    }
  );

  root.querySelector('[data-spmiddle-action="external"]').addEventListener(
    "click",
    function () {
      metrics.fallbacks += 1;
      statusRegion.textContent =
        "Fallback externo registrado; nenhuma navegação automática executada";
      renderMetrics();
    }
  );

  ensureStatusSelect();
  ensureSortSelect();
  renderMetrics();
  loadItems();
})();
