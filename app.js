
import { auth, db } from "./firebase.js";

import {
  signInWithEmailAndPassword,
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/12.2.1/firebase-auth.js";

import {
  ref,
  onValue,
  push,
  set,
  update,
  remove,
  runTransaction
} from "https://www.gstatic.com/firebasejs/12.2.1/firebase-database.js";

// Mantenha esta lista igual à lista de e-mails das regras do Firebase.
const ALLOWED_EMAILS = [
  "vitorarthurxxx@gmail.com",
  "wandersonkyscytha@gmail.com"
];

const ROOT = "stockflow";
const $ = id => document.getElementById(id);

const money = n =>
  Number(n || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL"
  });

const dateText = n =>
  n
    ? new Date(n).toLocaleString("pt-BR", {
        dateStyle: "short",
        timeStyle: "short"
      })
    : "—";

let products = {};
let sales = {};
let movements = {};
let currentUser = null;
let unsubscribers = [];
let toastTimer;
let animationValues = {};

// ========================================
// EFEITOS VISUAIS
// ========================================

function installEffects() {
  if ($("stockflowEffects")) return;

  const style = document.createElement("style");
  style.id = "stockflowEffects";

  style.textContent = `
    .stat-card {
      transition: transform .25s ease, box-shadow .25s ease;
    }

    .stat-card:hover {
      transform: translateY(-4px);
    }

    .stat-card strong {
      display: inline-block;
      transition: color .2s ease;
    }

    .stat-card.number-updated strong {
      animation: stockNumberPop .4s ease;
    }

    @keyframes stockNumberPop {
      0% { transform: scale(1); }
      45% { transform: scale(1.07); }
      100% { transform: scale(1); }
    }

    .stock-animated-bar {
      transform-origin: bottom;
      animation: stockBarGrow .8s cubic-bezier(.2,.8,.2,1) both;
    }

    @keyframes stockBarGrow {
      from { transform: scaleY(.04); opacity: .25; }
      to { transform: scaleY(1); opacity: 1; }
    }

    .compact-item,
    .stock-variation,
    .rank-row {
      animation: stockFadeIn .35s ease both;
    }

    @keyframes stockFadeIn {
      from { opacity: 0; transform: translateY(7px); }
      to { opacity: 1; transform: translateY(0); }
    }

    .btn {
      transition: transform .2s ease, box-shadow .2s ease,
        filter .2s ease;
    }

    .btn:hover {
      filter: brightness(1.06);
    }

    .btn:active {
      transform: scale(.98);
    }

    .action-btn,
    .text-btn,
    .icon-btn {
      transition: background .2s ease, transform .2s ease;
    }

    .action-btn:active,
    .text-btn:active,
    .icon-btn:active {
      transform: scale(.96);
    }

    .toast.show {
      animation: stockToastIn .3s ease both;
    }

    @keyframes stockToastIn {
      from { opacity: 0; transform: translateY(12px); }
      to { opacity: 1; transform: translateY(0); }
    }

    .chart-bar-column {
      height: 100%;
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      justify-content: flex-end;
      align-items: center;
      gap: 8px;
    }

    .chart-bar-track {
      height: 100%;
      width: 100%;
      display: flex;
      align-items: flex-end;
      justify-content: center;
    }

    .chart-bar-fill {
      width: min(35px, 75%);
      min-height: 3px;
      border-radius: 7px 7px 2px 2px;
      background: linear-gradient(180deg, #60A5FA, #2563EB);
      box-shadow: 0 3px 15px rgba(37, 99, 235, .2);
    }

    .chart-bar-label {
      font-size: 10px;
      color: #898294;
      white-space: nowrap;
    }

    @media (prefers-reduced-motion: reduce) {
      *,
      *::before,
      *::after {
        animation-duration: .01ms !important;
        transition-duration: .01ms !important;
        scroll-behavior: auto !important;
      }
    }
  `;

  document.head.appendChild(style);
}

function animateNumber(element, value, formatter = n => n) {
  if (!element) return;

  const key = element.id;
  const previous = animationValues[key];

  if (previous === value) return;

  animationValues[key] = value;

  const start = Number(previous ?? 0);
  const end = Number(value ?? 0);

  if (!Number.isFinite(start) || !Number.isFinite(end)) {
    element.textContent = formatter(end);
    return;
  }

  if (previous === undefined) {
    element.textContent = formatter(end);
    return;
  }

  const duration = 550;
  const startTime = performance.now();

  element.closest(".stat-card")?.classList.add("number-updated");

  const animate = now => {
    const progress = Math.min((now - startTime) / duration, 1);
    const eased = 1 - Math.pow(1 - progress, 3);
    const current = start + (end - start) * eased;

    element.textContent = formatter(current);

    if (progress < 1) {
      requestAnimationFrame(animate);
    } else {
      element.textContent = formatter(end);
      element.closest(".stat-card")?.classList.remove("number-updated");
    }
  };

  requestAnimationFrame(animate);
}

// ========================================
// NOTIFICAÇÕES
// ========================================

function notify(message) {
  const el = $("toast");

  el.textContent = message;
  el.classList.add("show");

  clearTimeout(toastTimer);

  toastTimer = setTimeout(() => {
    el.classList.remove("show");
  }, 2800);
}

// ========================================
// AUTENTICAÇÃO
// ========================================

function allowed(user) {
  return user?.email &&
    ALLOWED_EMAILS.map(x => x.toLowerCase())
      .includes(user.email.toLowerCase());
}

function showLogin(error = "") {
  $("loginScreen").classList.remove("hidden");
  $("appShell").classList.add("hidden");
  $("loginError").textContent = error;
}

function showApp(user) {
  $("loginScreen").classList.add("hidden");
  $("appShell").classList.remove("hidden");

  $("userName").textContent = user.email.split("@")[0];
  $("userAvatar").textContent = user.email[0].toUpperCase();
  $("settingsEmail").textContent = user.email;
}

function cleanListeners() {
  unsubscribers.forEach(fn => fn());
  unsubscribers = [];
}

function subscribeData() {
  cleanListeners();

  const specs = [
    ["products", value => products = value || {}],
    ["sales", value => sales = value || {}],
    ["movements", value => movements = value || {}]
  ];

  specs.forEach(([name, setter]) => {
    const stop = onValue(
      ref(db, `${ROOT}/${name}`),
      snapshot => {
        setter(snapshot.val());
        renderAll();
      },
      error => notify("Erro ao carregar dados: " + error.message)
    );

    unsubscribers.push(stop);
  });
}

// ========================================
// UTILITÁRIOS
// ========================================

function values(obj) {
  return Object.entries(obj || {}).map(([id, value]) => ({
    id,
    ...value
  }));
}

function productName(product) {
  return product.description
    ? `${product.name} — ${product.description}`
    : product.name;
}

function status(quantity) {
  if (quantity <= 0) {
    return '<span class="status-pill status-out">Sem estoque</span>';
  }

  if (quantity <= 5) {
    return '<span class="status-pill status-low">Estoque baixo</span>';
  }

  return '<span class="status-pill status-ok">Disponível</span>';
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function typeLabel(type) {
  if (type === "sale") {
    return '<span class="type-pill type-sale">Venda</span>';
  }

  if (type === "entry") {
    return '<span class="type-pill type-entry">Entrada</span>';
  }

  return '<span class="type-pill type-adjust">Ajuste</span>';
}

// ========================================
// RENDERIZAÇÃO GERAL
// ========================================

function renderAll() {
  renderDashboard();
  renderProducts();
  renderStock();
  renderSales();
  renderHistory();
  renderReports();
  fillProductSelects();
}

// ========================================
// DASHBOARD
// ========================================

function renderDashboard() {
  const ps = values(products);
  const ss = values(sales);
  const ms = values(movements);

  const revenue = ss.reduce(
    (sum, sale) => sum + Number(sale.total || 0),
    0
  );

  const units = ps.reduce(
    (sum, product) => sum + Number(product.quantity || 0),
    0
  );

  const lowCount = ps.filter(
    product => Number(product.quantity || 0) <= 5
  ).length;

  animateNumber(
    $("statRevenue"),
    revenue,
    money
  );

  animateNumber(
    $("statSales"),
    ss.length
  );

  animateNumber(
    $("statUnits"),
    units
  );

  animateNumber(
    $("statLow"),
    lowCount
  );

  $("statProductsNote").textContent =
    `${ps.length} produtos cadastrados`;

  const low = ps
    .filter(product => Number(product.quantity || 0) <= 5)
    .sort((a, b) =>
      Number(a.quantity || 0) - Number(b.quantity || 0)
    )
    .slice(0, 5);

  $("lowStockList").innerHTML = low.length
    ? low.map(product => `
        <div class="compact-item">
          <div>
            <b>${esc(productName(product))}</b>
            <small>${money(product.price)} por unidade</small>
          </div>
          <span class="quantity-badge">
            ${Number(product.quantity || 0)} un.
          </span>
        </div>
      `).join("")
    : '<div class="empty-state">Nenhum produto em atenção.</div>';

  const recent = ms
    .sort((a, b) => Number(b.createdAt) - Number(a.createdAt))
    .slice(0, 5);

  $("recentTable").innerHTML = recent.length
    ? recent.map(movement => `
        <tr>
          <td class="product-cell" data-label="Produto">
            <b>${esc(movement.productName || "Produto")}</b>
            <small>${esc(movement.note || "")}</small>
          </td>
          <td data-label="Tipo">${typeLabel(movement.type)}</td>
          <td data-label="Quantidade">
            ${movement.type === "sale" ? "−" : "+"}${Number(movement.quantity || 0)} un.
          </td>
          <td data-label="Data">${dateText(movement.createdAt)}</td>
        </tr>
      `).join("")
    : '<tr><td colspan="4" class="empty-cell">Nenhuma movimentação registrada.</td></tr>';

  renderChart(ss);
}

// ========================================
// GRÁFICO
// ========================================

function renderChart(ss) {
  const chart = $("salesChart");

  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date();

    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - (6 - index));

    return date;
  });

  const totals = days.map(day =>
    ss.filter(sale => {
      const date = new Date(sale.createdAt);
      return date.toDateString() === day.toDateString();
    }).reduce((sum, sale) => sum + Number(sale.total || 0), 0)
  );

  const max = Math.max(...totals, 1);

  if (!ss.length) {
    chart.innerHTML = `
      <div class="empty-chart">
        As vendas aparecerão aqui conforme forem registradas.
      </div>
    `;
    return;
  }

  chart.innerHTML = `
    <div style="
      display:flex;
      align-items:stretch;
      justify-content:space-around;
      width:100%;
      height:190px;
      gap:10px;
      padding:10px 5px 0;
    ">
      ${days.map((day, index) => {
        const height = Math.max(3, totals[index] / max * 145);

        return `
          <div class="chart-bar-column">
            <div class="chart-bar-track">
              <div
                class="chart-bar-fill stock-animated-bar"
                title="${money(totals[index])}"
                style="
                  height:${height}px;
                  opacity:${totals[index] ? 1 : .2};
                  animation-delay:${index * 65}ms;
                "
              ></div>
            </div>

            <small class="chart-bar-label">
              ${day.toLocaleDateString("pt-BR", {
                weekday: "short"
              }).replace(".", "")}
            </small>
          </div>
        `;
      }).join("")}
    </div>
  `;
}

// ========================================
// PRODUTOS
// ========================================

function renderProducts() {
  const query = ($("productSearch")?.value || "").toLowerCase();

  const ps = values(products).filter(product =>
    `${product.name} ${product.description || ""}`
      .toLowerCase()
      .includes(query)
  );

  $("productCount").textContent = `${ps.length} produto(s)`;

  $("importInitialBtn").classList.toggle(
    "hidden",
    Object.keys(products).length > 0
  );

  $("productsTable").innerHTML = ps.length
    ? ps.map(product => `
        <tr>
          <td class="product-cell" data-label="Produto">
            <b>${esc(product.name)}</b>
            <small>${esc(product.description || "Sem descrição")}</small>
          </td>

          <td data-label="Preço">${money(product.price)}</td>

          <td data-label="Estoque">
            ${Number(product.quantity || 0)} un.
          </td>

          <td data-label="Situação">
            ${status(Number(product.quantity || 0))}
          </td>

          <td data-label="Ações">
            <div class="row-actions">
              <button class="action-btn" data-edit="${product.id}">
                Editar
              </button>

              <button class="action-btn danger" data-delete="${product.id}">
                Excluir
              </button>
            </div>
          </td>
        </tr>
      `).join("")
    : '<tr><td colspan="5" class="empty-cell">Nenhum produto encontrado.</td></tr>';
}

// ========================================
// ESTOQUE
// ========================================

function renderStock() {
  const all = values(products);

  const query = ($("stockSearch")?.value || "")
    .trim()
    .toLocaleLowerCase("pt-BR");

  const filter = $("stockFilter")?.value || "all";

  $("stockProducts").textContent = all.length;

  $("stockAvailable").textContent = all.reduce(
    (sum, product) =>
      sum + Math.max(0, Number(product.quantity || 0)),
    0
  );

  $("stockEmpty").textContent = all.filter(
    product => Number(product.quantity || 0) <= 0
  ).length;

  const filtered = all.filter(product => {
    const quantity = Number(product.quantity || 0);

    const text = `${product.name || ""} ${product.description || ""}`
      .toLocaleLowerCase("pt-BR");

    const matchesSearch = text.includes(query);

    const matchesFilter =
      filter === "available" ? quantity > 0 :
      filter === "low" ? quantity > 0 && quantity <= 5 :
      filter === "empty" ? quantity <= 0 :
      true;

    return matchesSearch && matchesFilter;
  }).sort((a, b) =>
    String(a.name || "").localeCompare(String(b.name || ""), "pt-BR") ||
    String(a.description || "").localeCompare(String(b.description || ""), "pt-BR")
  );

  $("stockCount").textContent =
    `${filtered.length} ${filtered.length === 1 ? "variação" : "variações"}`;

  if (!filtered.length) {
    $("stockGroups").innerHTML = `
      <div class="empty-state stock-empty-state">
        Nenhum produto corresponde à sua busca ou filtro.
      </div>
    `;
    return;
  }

  const groups = {};

  filtered.forEach(product => {
    const brand = product.name || "Sem marca";

    (groups[brand] ||= []).push(product);
  });

  $("stockGroups").innerHTML = Object.entries(groups)
    .map(([brand, items]) => {
      const total = items.reduce(
        (sum, product) =>
          sum + Math.max(0, Number(product.quantity || 0)),
        0
      );

      const out = items.filter(
        product => Number(product.quantity || 0) <= 0
      ).length;

      return `
        <section class="stock-brand-group">

          <div class="stock-brand-heading">

            <div class="stock-brand-title">
              <span class="stock-brand-mark">
                ${esc(brand.slice(0, 1).toUpperCase())}
              </span>

              <div>
                <h3>${esc(brand)}</h3>
                <small>
                  ${items.length} ${items.length === 1 ? "variação" : "variações"}
                </small>
              </div>
            </div>

            <div class="stock-brand-summary">
              <b>${total} un.</b>
              <small>${out ? `${out} zerada(s)` : "Tudo com estoque"}</small>
            </div>

          </div>

          <div class="stock-variation-list">

            ${items.map(product => {
              const quantity = Number(product.quantity || 0);

              const state = quantity <= 0
                ? '<span class="stock-state stock-state-out">Sem estoque</span>'
                : quantity <= 5
                  ? '<span class="stock-state stock-state-low">Estoque baixo</span>'
                  : '<span class="stock-state stock-state-ok">Disponível</span>';

              return `
                <div class="stock-variation">

                  <div class="stock-variation-name">
                    <b>${esc(product.description || product.name || "Produto")}</b>
                    <small>${money(product.price)} por unidade</small>
                  </div>

                  <div class="stock-variation-quantity">
                    <b>${quantity}</b>
                    <small>un.</small>
                  </div>

                  <div class="stock-variation-status">
                    ${state}
                  </div>

                </div>
              `;
            }).join("")}

          </div>

        </section>
      `;
    }).join("");
}

// ========================================
// VENDAS
// ========================================

function renderSales() {
  const ss = values(sales).sort(
    (a, b) => Number(b.createdAt) - Number(a.createdAt)
  );

  $("salesTable").innerHTML = ss.length
    ? ss.slice(0, 8).map(sale => `
        <tr>
          <td class="product-cell" data-label="Produto">
            <b>${esc(sale.productName)}</b>
            <small>${esc(sale.note || "")}</small>
          </td>

          <td data-label="Quantidade">${sale.quantity} un.</td>
          <td data-label="Total">${money(sale.total)}</td>
          <td data-label="Data">${dateText(sale.createdAt)}</td>
        </tr>
      `).join("")
    : '<tr><td colspan="4" class="empty-cell">Nenhuma venda registrada.</td></tr>';
}

// ========================================
// HISTÓRICO
// ========================================

function renderHistory() {
  const ms = values(movements).sort(
    (a, b) => Number(b.createdAt) - Number(a.createdAt)
  );

  $("historyTable").innerHTML = ms.length
    ? ms.map(movement => `
        <tr>
          <td class="product-cell" data-label="Produto">
            <b>${esc(movement.productName)}</b>
            <small>${esc(movement.note || "")}</small>
          </td>

          <td data-label="Tipo">${typeLabel(movement.type)}</td>

          <td data-label="Quantidade">
            ${movement.type === "sale" ? "−" : "+"}${movement.quantity} un.
          </td>

          <td data-label="Data">${dateText(movement.createdAt)}</td>

          <td data-label="Observação">
            ${esc(movement.note || "—")}
          </td>
        </tr>
      `).join("")
    : '<tr><td colspan="5" class="empty-cell">Nenhuma movimentação registrada.</td></tr>';
}

// ========================================
// RELATÓRIOS
// ========================================

function renderReports() {
  const ss = values(sales);

  const revenue = ss.reduce(
    (sum, sale) => sum + Number(sale.total || 0),
    0
  );

  const items = ss.reduce(
    (sum, sale) => sum + Number(sale.quantity || 0),
    0
  );

  $("reportRevenue").textContent = money(revenue);
  $("reportItems").textContent = items;
  $("reportCount").textContent = ss.length;

  const totals = {};

  ss.forEach(sale => {
    totals[sale.productName] =
      (totals[sale.productName] || 0) + Number(sale.quantity || 0);
  });

  const sorted = Object.entries(totals)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);

  $("topProducts").innerHTML = sorted.length
    ? sorted.map(([name, quantity], index) => `
        <div class="rank-row">
          <div class="rank-number">${index + 1}</div>

          <div class="rank-info">
            <b>${esc(name)}</b>
            <small>Quantidade vendida</small>
          </div>

          <div class="rank-value">${quantity} un.</div>
        </div>
      `).join("")
    : '<div class="empty-state">Ainda não há vendas para analisar.</div>';
}

// ========================================
// SELETORES DE PRODUTOS
// ========================================

function fillProductSelects() {
  const ps = values(products);

  const available = ps.filter(
    product => Number(product.quantity || 0) > 0
  );

  const saleSelect = $("saleProduct");
  const oldSale = saleSelect.value;

  saleSelect.innerHTML =
    `<option value="">${available.length
      ? "Selecione um produto"
      : "Nenhum produto com estoque disponível"}</option>` +
    available.map(product => `
      <option value="${product.id}">
        ${esc(productName(product))} — ${Number(product.quantity || 0)} un.
      </option>
    `).join("");

  if (available.some(product => product.id === oldSale)) {
    saleSelect.value = oldSale;
  }

  const entrySelect = $("entryProduct");
  const oldEntry = entrySelect.value;

  entrySelect.innerHTML =
    '<option value="">Selecione um produto</option>' +
    ps.map(product => `
      <option value="${product.id}">
        ${esc(productName(product))} — ${Number(product.quantity || 0)} un.
      </option>
    `).join("");

  if (ps.some(product => product.id === oldEntry)) {
    entrySelect.value = oldEntry;
  }

  updateSalePrice();
}

// ========================================
// MODAIS
// ========================================

function openProductModal(product = null) {
  $("productForm").reset();
  $("productError").textContent = "";
  $("editProductId").value = product?.id || "";

  $("modalTitle").textContent =
    product ? "Editar produto" : "Novo produto";

  $("modalEyebrow").textContent =
    product ? "ATUALIZAÇÃO" : "CADASTRO";

  $("productName").value = product?.name || "";
  $("productDescription").value = product?.description || "";
  $("productPrice").value = product?.price ?? "";
  $("productQuantity").value = product?.quantity ?? 0;

  $("productQuantity").disabled = !!product;

  $("modal").classList.remove("hidden");

  $("productName").focus();
}

function closeModal() {
  $("modal").classList.add("hidden");
  $("productQuantity").disabled = false;
}

function openEntry(id = "") {
  $("entryForm").reset();
  $("entryError").textContent = "";

  fillProductSelects();

  $("entryProduct").value = id;
  $("entryModal").classList.remove("hidden");

  $("entryProduct").focus();
}

function closeEntry() {
  $("entryModal").classList.add("hidden");
}

// ========================================
// TOTAL DA VENDA
// ========================================

function updateSalePrice() {
  const product = products[$("saleProduct").value];

  if (product) {
    $("salePrice").value = Number(product.price || 0).toFixed(2);

    $("saleStockHint").textContent =
      `Disponível: ${Number(product.quantity || 0)} unidade(s).`;
  } else {
    $("saleStockHint").textContent =
      "Selecione um produto para ver o estoque.";
  }

  updateSaleTotal();
}

function updateSaleTotal() {
  const quantity = Number($("saleQuantity").value || 0);
  const product = products[$("saleProduct").value];

  $("saleTotal").textContent = money(
    Number($("salePrice").value || 0) * quantity
  );

  if (product && quantity > Number(product.quantity || 0)) {
    $("saleStockHint").textContent =
      `Atenção: há apenas ${Number(product.quantity || 0)} unidade(s) disponíveis.`;

    $("saleStockHint").classList.add("is-warning");
  } else {
    $("saleStockHint").classList.remove("is-warning");

    if (product) {
      $("saleStockHint").textContent =
        `Disponível: ${Number(product.quantity || 0)} unidade(s).`;
    }
  }
}

// ========================================
// MOVIMENTAÇÃO
// ========================================

function buildMovement(product, productId, type, quantity, note = "") {
  return {
    productId,
    productName: productName(product),
    type,
    quantity: Number(quantity),
    note,
    createdAt: Date.now(),
    userEmail: currentUser.email
  };
}

// ========================================
// CADASTRAR / EDITAR PRODUTO
// ========================================

async function addProduct(event) {
  event.preventDefault();

  const id = $("editProductId").value;
  const name = $("productName").value.trim();
  const description = $("productDescription").value.trim();
  const price = Number($("productPrice").value);
  const quantity = Number($("productQuantity").value);

  if (
    !name ||
    !Number.isFinite(price) ||
    price < 0 ||
    !Number.isInteger(quantity) ||
    quantity < 0
  ) {
    $("productError").textContent = "Confira os campos informados.";
    return;
  }

  try {
    if (id) {
      await update(ref(db, `${ROOT}/products/${id}`), {
        name,
        description,
        price,
        updatedAt: Date.now()
      });

      notify("Produto atualizado.");
    } else {
      const productRef = push(ref(db, `${ROOT}/products`));

      const product = {
        name,
        description,
        price,
        quantity,
        createdAt: Date.now(),
        updatedAt: Date.now()
      };

      const changes = {
        [`products/${productRef.key}`]: product
      };

      if (quantity > 0) {
        const movementRef = push(ref(db, `${ROOT}/movements`));

        changes[`movements/${movementRef.key}`] =
          buildMovement(
            product,
            productRef.key,
            "entry",
            quantity,
            "Estoque inicial"
          );
      }

      await update(ref(db, ROOT), changes);

      notify("Produto cadastrado.");
    }

    closeModal();

  } catch (error) {
    $("productError").textContent = error.message;
  }
}

// ========================================
// ENTRADA DE ESTOQUE
// ========================================

async function registerEntry(event) {
  event.preventDefault();

  const id = $("entryProduct").value;
  const quantity = Number($("entryQuantity").value);
  const note = $("entryNote").value.trim();

  if (!id || !Number.isInteger(quantity) || quantity < 1) {
    $("entryError").textContent =
      "Selecione um produto e informe uma quantidade válida.";
    return;
  }

  try {
    const result = await runTransaction(
      ref(db, `${ROOT}/products/${id}/quantity`),
      current => (Number(current) || 0) + quantity
    );

    if (!result.committed) {
      throw new Error("Não foi possível atualizar o estoque.");
    }

    try {
      const product = products[id];

      if (!product) {
        throw new Error("Produto não encontrado.");
      }

      const movementRef = push(ref(db, `${ROOT}/movements`));

      await set(
        movementRef,
        buildMovement(
          product,
          id,
          "entry",
          quantity,
          note || "Entrada de mercadoria"
        )
      );

    } catch (error) {
      // Reverte a entrada se o histórico não puder ser gravado.
      await runTransaction(
        ref(db, `${ROOT}/products/${id}/quantity`),
        current => Math.max(0, (Number(current) || 0) - quantity)
      );

      throw error;
    }

    closeEntry();
    notify("Entrada registrada com sucesso.");

  } catch (error) {
    $("entryError").textContent = error.message;
  }
}

// ========================================
// REGISTRAR VENDA
// ========================================

async function registerSale(event) {
  event.preventDefault();

  $("saleError").textContent = "";

  const id = $("saleProduct").value;
  const quantity = Number($("saleQuantity").value);
  const price = Number($("salePrice").value);
  const note = $("saleNote").value.trim();

  if (
    !id ||
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    !Number.isFinite(price) ||
    price < 0
  ) {
    $("saleError").textContent =
      "Confira o produto, quantidade e valor.";
    return;
  }

  const product = products[id];

  if (!product) {
    $("saleError").textContent = "Produto não encontrado.";
    return;
  }

  try {
    // Primeiro, reserva a quantidade de estoque.
    const result = await runTransaction(
      ref(db, `${ROOT}/products/${id}/quantity`),
      current => {
        if (current === null || Number(current) < quantity) {
          return;
        }

        return Number(current) - quantity;
      }
    );

    if (!result.committed) {
      throw new Error(
        "Estoque insuficiente ou alteração concorrente. Atualize e tente novamente."
      );
    }

    try {
      const saleRef = push(ref(db, `${ROOT}/sales`));
      const movementRef = push(ref(db, `${ROOT}/movements`));

      const now = Date.now();

      const sale = {
        productId: id,
        productName: productName(product),
        quantity,
        unitPrice: price,
        total: quantity * price,
        note,
        createdAt: now,
        userEmail: currentUser.email
      };

      const movement = buildMovement(
        product,
        id,
        "sale",
        quantity,
        note || "Venda registrada"
      );

      // Grava venda e movimentação juntas.
      await update(ref(db, ROOT), {
        [`sales/${saleRef.key}`]: sale,
        [`movements/${movementRef.key}`]: movement
      });

    } catch (error) {
      // Reverte o estoque se a gravação da venda falhar.
      await runTransaction(
        ref(db, `${ROOT}/products/${id}/quantity`),
        current => (Number(current) || 0) + quantity
      );

      throw error;
    }

    $("saleForm").reset();
    $("saleQuantity").value = 1;
    $("saleTotal").textContent = money(0);

    notify("Venda registrada e estoque atualizado!");

  } catch (error) {
    $("saleError").textContent = error.message;
  }
}

// ========================================
// LISTA INICIAL DE PRODUTOS
// ========================================

async function importInitialProducts() {
  const list = [
    { name: "IG V155", description: "Menthol", price: 140, quantity: 2 },
    { name: "IG V155", description: "Uva gelada", price: 140, quantity: 3 },

    { name: "Rab Beats", description: "Mirtilo limão", price: 0, quantity: 0 },
    { name: "Rab Beats", description: "Três frutas vermelhas", price: 0, quantity: 0 },
    { name: "Rab Beats", description: "Menta Miami", price: 0, quantity: 0 },
    { name: "Rab Beats", description: "Maçã verde gelada", price: 0, quantity: 0 },
    { name: "Rab Beats", description: "Menthol", price: 0, quantity: 0 },

    { name: "IG V55", description: "Uva gelada", price: 120, quantity: 0 },
    { name: "IG V55", description: "Melão mix", price: 120, quantity: 0 },
    { name: "IG V55", description: "Mirtilo gelado", price: 120, quantity: 0 },
    { name: "IG V55", description: "Abacaxi gelado", price: 120, quantity: 0 },
    { name: "IG V55", description: "Uva, maçã + açaí", price: 120, quantity: 0 },

    { name: "Elfbar", description: "Abacaxi gelado", price: 120, quantity: 0 },
    { name: "Elfbar", description: "Limonada tropical", price: 120, quantity: 3 },
    { name: "Elfbar", description: "Maçã verde gelada", price: 120, quantity: 0 },
    { name: "Elfbar", description: "Kiwi, maracujá + goiaba", price: 120, quantity: 2 },
    { name: "Elfbar", description: "Melancia gelado", price: 120, quantity: 0 },

    { name: "IG V55", description: "Miami Mint", price: 120, quantity: 2 },
    { name: "IG V55", description: "Menthol", price: 120, quantity: 3 }
  ];

  if (Object.keys(products).length) {
    notify("Para evitar duplicações, exclua o produto de teste antes de importar a lista.");
    return;
  }

  if (!confirm(
    `Cadastrar ${list.length} variações de uma vez?\n\n` +
    `Estoque inicial total: 15 unidades.\n` +
    `Rab Beats ficará com preço R$ 0,00 até você definir o valor.`
  )) {
    return;
  }

  const now = Date.now();
  const changes = {};

  list.forEach(item => {
    const productRef = push(ref(db, `${ROOT}/products`));

    const product = {
      ...item,
      createdAt: now,
      updatedAt: now
    };

    changes[`products/${productRef.key}`] = product;

    if (item.quantity > 0) {
      const movementRef = push(ref(db, `${ROOT}/movements`));

      changes[`movements/${movementRef.key}`] = {
        productId: productRef.key,
        productName: `${item.name} — ${item.description}`,
        type: "entry",
        quantity: item.quantity,
        note: "Estoque inicial importado",
        createdAt: now,
        userEmail: currentUser.email
      };
    }
  });

  try {
    // Cadastra a lista inteira em uma única atualização.
    await update(ref(db, ROOT), changes);

    notify("Lista inicial cadastrada com sucesso!");

  } catch (error) {
    notify("Erro ao importar: " + error.message);
  }
}

// ========================================
// NAVEGAÇÃO
// ========================================

function closeMobileSidebar() {
  $("sidebar").classList.remove("open");
  $("sidebarBackdrop").classList.remove("show");
  $("mobileMenu").setAttribute("aria-expanded", "false");
}

function navigate(page) {
  document.querySelectorAll(".page").forEach(element => {
    element.classList.toggle(
      "active",
      element.id === `page-${page}`
    );
  });

  document.querySelectorAll(".nav-link").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.page === page
    );
  });

  document.querySelectorAll(".mobile-nav-link[data-page]").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.page === page
    );
  });

  const names = {
    dashboard: "Visão geral",
    sales: "Vendas",
    products: "Produtos",
    stock: "Estoque",
    history: "Movimentações",
    reports: "Relatórios",
    settings: "Configurações"
  };

  $("pageCrumb").textContent = names[page] || "Visão geral";

  closeMobileSidebar();

  window.scrollTo({
    top: 0,
    behavior: "smooth"
  });
}

// ========================================
// EXPORTAR CSV
// ========================================

function exportCsv() {
  const ss = values(sales);

  if (!ss.length) {
    notify("Ainda não há vendas para exportar.");
    return;
  }

  const rows = [
    [
      "Produto",
      "Quantidade",
      "Valor unitário",
      "Total",
      "Data",
      "Observação"
    ],

    ...ss.map(sale => [
      sale.productName,
      sale.quantity,
      sale.unitPrice,
      sale.total,
      new Date(sale.createdAt).toLocaleString("pt-BR"),
      sale.note || ""
    ])
  ];

  const csv = rows
    .map(row =>
      row.map(value =>
        `"${String(value ?? "").replace(/"/g, '""')}"`
      ).join(";")
    )
    .join("\n");

  const blob = new Blob(
    ["\uFEFF" + csv],
    { type: "text/csv;charset=utf-8;" }
  );

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = "stockflow-vendas.csv";
  link.click();

  URL.revokeObjectURL(url);
}

// ========================================
// EVENTOS
// ========================================

$("loginForm").addEventListener("submit", async event => {
  event.preventDefault();

  $("loginError").textContent = "";

  try {
    const credential = await signInWithEmailAndPassword(
      auth,
      $("loginEmail").value.trim(),
      $("loginPassword").value
    );

    if (!allowed(credential.user)) {
      await signOut(auth);

      showLogin(
        "Este e-mail não está autorizado a acessar o sistema."
      );
    }

  } catch (error) {
    showLogin(
      error.code === "auth/invalid-credential"
        ? "E-mail ou senha incorretos."
        : error.message
    );
  }
});

$("logoutBtn").addEventListener("click", () => signOut(auth));

onAuthStateChanged(auth, user => {
  if (user && allowed(user)) {
    currentUser = user;

    showApp(user);
    subscribeData();

  } else {
    cleanListeners();

    currentUser = null;

    if (user) {
      signOut(auth);
    }

    showLogin();
  }
});

// Menu desktop
document.querySelectorAll(".nav-link").forEach(button => {
  button.addEventListener("click", () => {
    navigate(button.dataset.page);
  });
});

// Menu mobile
document.querySelectorAll(".mobile-nav-link[data-page]").forEach(button => {
  button.addEventListener("click", () => {
    navigate(button.dataset.page);
  });
});

function toggleSidebar() {
  const open = !$("sidebar").classList.contains("open");

  $("sidebar").classList.toggle("open", open);
  $("sidebarBackdrop").classList.toggle("show", open);

  $("mobileMenu").setAttribute(
    "aria-expanded",
    String(open)
  );
}

$("mobileMoreBtn").addEventListener("click", toggleSidebar);
$("mobileMenu").addEventListener("click", toggleSidebar);

$("sidebarBackdrop").addEventListener("click", closeMobileSidebar);

// Navegação por botões
document.querySelectorAll("[data-goto]").forEach(button => {
  button.addEventListener("click", () => {
    navigate(button.dataset.goto);
  });
});

// Produtos
$("addProductBtn").addEventListener("click", () => openProductModal());

$("importInitialBtn").addEventListener("click", importInitialProducts);

$("productSearch").addEventListener("input", renderProducts);

$("productForm").addEventListener("submit", addProduct);

// Estoque
$("stockEntryBtn").addEventListener("click", () => openEntry());

$("stockSearch").addEventListener("input", renderStock);

$("stockFilter").addEventListener("change", renderStock);

$("entryForm").addEventListener("submit", registerEntry);

// Vendas
$("saleForm").addEventListener("submit", registerSale);

$("saleProduct").addEventListener("change", updateSalePrice);

$("saleQuantity").addEventListener("input", updateSaleTotal);

$("salePrice").addEventListener("input", updateSaleTotal);

// Relatórios
$("exportCsvBtn").addEventListener("click", exportCsv);

// Ações dinâmicas e fechamento dos modais
document.addEventListener("click", event => {
  const edit = event.target.closest("[data-edit]");

  if (edit) {
    openProductModal(products[edit.dataset.edit]);
  }

  const del = event.target.closest("[data-delete]");

  if (del) {
    const product = products[del.dataset.delete];

    if (
      confirm(
        `Excluir ${product?.name || "este produto"}? O histórico antigo será preservado.`
      )
    ) {
      remove(ref(db, `${ROOT}/products/${del.dataset.delete}`))
        .then(() => notify("Produto excluído."))
        .catch(error => notify(error.message));
    }
  }

  const entry = event.target.closest("[data-entry]");

  if (entry) {
    openEntry(entry.dataset.entry);
  }

  if (event.target.matches("[data-close-modal]")) {
    closeModal();
  }

  if (event.target.matches("[data-close-entry]")) {
    closeEntry();
  }
});

// Tecla ESC
document.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    closeModal();
    closeEntry();
    closeMobileSidebar();
  }
});

// Inicializa os efeitos visuais
installEffects();
