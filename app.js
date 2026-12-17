
const API = "http://127.0.0.1:5000/api";

// ==================================================
// COMMON HELPERS
// ==================================================

const $ = id => document.getElementById(id);

const formatRs = value =>
  "Rs. " + Number(value || 0).toLocaleString("en-PK", {
    maximumFractionDigits: 2
  });

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

function showToast(message) {
  const toast = $("toast");
  if (!toast) return;

  toast.querySelector("span").textContent = message;
  toast.classList.add("show");

  clearTimeout(window.toastTimer);
  window.toastTimer = setTimeout(() => {
    toast.classList.remove("show");
  }, 3000);
}

function setText(id, value) {
  const element = $(id);
  if (element) element.textContent = value;
}

function emptyRow(id, columns, message) {
  const body = $(id);
  if (!body) return;

  body.innerHTML = "";
  const row = document.createElement("tr");
  const cell = document.createElement("td");

  cell.colSpan = columns;
  cell.className = "empty-state";
  cell.textContent = message;

  row.appendChild(cell);
  body.appendChild(row);
}

function addCell(row, value) {
  const cell = document.createElement("td");
  cell.textContent = value ?? "";
  row.appendChild(cell);
  return cell;
}

async function api(url, options = {}) {
  const response = await fetch(`${API}${url}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });

  const contentType = response.headers.get("content-type") || "";

  const result = contentType.includes("application/json")
    ? await response.json()
    : {};

  if (!response.ok) {
    throw new Error(result.error || "Request failed.");
  }

  return result;
}

function dateText(value) {
  if (!value) return "-";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  return date.toLocaleDateString("en-PK");
}


// ==================================================
// NAVIGATION
// ==================================================

const navLinks = document.querySelectorAll(".nav-link");
const pages = document.querySelectorAll(".page");
const sidebar = $("sidebar");

function goTo(pageName) {
  pages.forEach(page => {
    page.classList.toggle("active", page.id === `page-${pageName}`);
  });

  navLinks.forEach(link => {
    link.classList.toggle("active", link.dataset.page === pageName);
  });

  const active = document.querySelector(
    `.nav-link[data-page="${pageName}"]`
  );

  setText("pageCrumb", active ? active.innerText.trim() : pageName);

  sidebar?.classList.remove("open");

  if (pageName === "dashboard") loadDashboard();
  if (pageName === "inventory") loadProducts();
  if (pageName === "stock-history") loadStockHistory();
  if (pageName === "customers") loadCustomers();
  if (pageName === "debt") loadDebt();
  if (pageName === "payments") loadPayments();
  if (pageName === "expenses") loadExpenses();
}

navLinks.forEach(link => {
  link.addEventListener("click", () => goTo(link.dataset.page));
});

document.querySelectorAll("[data-go]").forEach(button => {
  button.addEventListener("click", () => goTo(button.dataset.go));
});

$("menuToggle")?.addEventListener("click", () => {
  sidebar?.classList.toggle("open");
});

const dateDisplay = new Date().toLocaleDateString("en-PK", {
  day: "numeric",
  month: "short",
  year: "numeric"
});

setText("todayDate", dateDisplay);

document.querySelectorAll(".today-copy").forEach(element => {
  element.textContent = dateDisplay;
});


// ==================================================
// CATEGORY MANAGEMENT
// ==================================================

const categorySelect = $("stockCategory");
const categoryModal = $("categoryModal");
const newCategoryForm = $("newCategoryForm");

let categories = [];

async function loadCategories() {
  try {
    categories = await api("/categories");

    categorySelect.innerHTML = `
      <option value="">Select category</option>
      <option value="__new__">+ New Item</option>
    `;

    categories.forEach(category => {
      const option = document.createElement("option");
      option.value = category.id;
      option.textContent = category.name;
      categorySelect.insertBefore(option, categorySelect.lastElementChild);
    });

    const filter = $("inventoryCategoryFilter");

    if (filter) {
      const previous = filter.value;

      filter.innerHTML = '<option value="">All Categories</option>';

      categories.forEach(category => {
        const option = document.createElement("option");
        option.value = category.id;
        option.textContent = category.name;
        filter.appendChild(option);
      });

      filter.value = previous;
    }

  } catch (error) {
    console.error(error);
    showToast(error.message);
  }
}

function openCategoryModal() {
  categoryModal.classList.add("open");
  categoryModal.setAttribute("aria-hidden", "false");
  $("newCategoryName").focus();
}

function closeCategoryModal() {
  categoryModal.classList.remove("open");
  categoryModal.setAttribute("aria-hidden", "true");
  newCategoryForm.reset();
}

categorySelect.addEventListener("change", () => {
  if (categorySelect.value === "__new__") {
    openCategoryModal();
  }
});

$("openCategorySettings")?.addEventListener("click", openCategoryModal);

$("closeCategoryModal").addEventListener("click", () => {
  closeCategoryModal();
  categorySelect.value = "";
});

$("cancelCategory").addEventListener("click", () => {
  closeCategoryModal();
  categorySelect.value = "";
});

categoryModal.addEventListener("click", event => {
  if (event.target === categoryModal) {
    closeCategoryModal();
    categorySelect.value = "";
  }
});

newCategoryForm.addEventListener("submit", async event => {
  event.preventDefault();

  const name = $("newCategoryName").value.trim();

  if (!name) {
    showToast("Enter category name.");
    return;
  }

  try {
    const result = await api("/categories", {
      method: "POST",
      body: JSON.stringify({ name })
    });

    await loadCategories();

    categorySelect.value = String(result.category_id);

    closeCategoryModal();
    showToast("Category saved successfully.");

  } catch (error) {
    showToast(error.message);
  }
});


// ==================================================
// STOCK PRICE CALCULATION
// ==================================================

const stockForm = $("newStockForm");

function calculateSellingPrice() {
  const purchase = Number($("stockPurchasePrice").value);
  const profit = Number($("stockProfit").value);

  if (
    $("stockPurchasePrice").value !== "" &&
    $("stockProfit").value !== ""
  ) {
    $("stockSellingPrice").value =
      (purchase + purchase * profit / 100).toFixed(2);
  } else {
    $("stockSellingPrice").value = "";
  }
}

$("stockPurchasePrice").addEventListener("input", calculateSellingPrice);
$("stockProfit").addEventListener("input", calculateSellingPrice);


// ==================================================
// INVENTORY
// ==================================================

let products = [];

async function loadProducts() {
  try {
    products = await api("/products");

    const body = document.querySelector("#inventoryTable tbody");
    body.innerHTML = "";

    if (!products.length) {
      emptyRow("inventoryTable", 7, "No products found.");
    }

    products.forEach(product => {
      const row = document.createElement("tr");

      const profit =
        Number(product.selling_price) -
        Number(product.purchase_price);

      const quantity = Number(product.quantity);
      const lowStock = Number(product.low_stock_level || 5);

      addCell(row, product.name);
      addCell(row, product.category_name || "Uncategorized");
      addCell(row, `${quantity} ${product.unit || ""}`);
      addCell(row, formatRs(product.purchase_price));
      addCell(row, formatRs(product.selling_price));
      addCell(row, formatRs(profit));

      const statusCell = document.createElement("td");
      const badge = document.createElement("span");

      badge.className = quantity <= lowStock
        ? "badge danger"
        : "badge success";

      badge.textContent = quantity <= lowStock
        ? "Low Stock"
        : "In Stock";

      statusCell.appendChild(badge);
      row.appendChild(statusCell);

      body.appendChild(row);
    });

    updateSaleProducts();
    renderLowStock();
    applyInventoryFilters();

  } catch (error) {
    console.error(error);
    showToast("Inventory: " + error.message);
  }
}

function applyInventoryFilters() {
  const query = ($("productSearch").value || "").toLowerCase();
  const category = $("inventoryCategoryFilter").value;

  document.querySelectorAll("#inventoryTable tbody tr").forEach(row => {
    const matchesText = row.innerText.toLowerCase().includes(query);

    const productName = row.cells[0]?.innerText;
    const product = products.find(p => p.name === productName);

    const matchesCategory =
      !category || String(product?.category_id) === category;

    row.style.display = matchesText && matchesCategory ? "" : "none";
  });
}

$("productSearch").addEventListener("input", applyInventoryFilters);

$("inventoryCategoryFilter").addEventListener("change", applyInventoryFilters);


// ==================================================
// SAVE NEW STOCK
// ==================================================

stockForm.addEventListener("submit", async event => {
  event.preventDefault();

  const name = $("stockName").value.trim();
  const categoryId = categorySelect.value;
  const quantity = Number($("stockQuantity").value);
  const unit = $("stockUnit").value;
  const purchase = Number($("stockPurchasePrice").value);
  const profit = Number($("stockProfit").value);
  const selling = Number($("stockSellingPrice").value);

  if (!name || !categoryId || categoryId === "__new__") {
    showToast("Enter product name and select category.");
    return;
  }

  if (!quantity || quantity <= 0 || !unit) {
    showToast("Enter valid quantity and unit.");
    return;
  }

  if (purchase < 0 || profit < 0 || selling < 0) {
    showToast("Prices cannot be negative.");
    return;
  }

  try {
    const result = await api("/products", {
      method: "POST",
      body: JSON.stringify({
        name,
        category_id: Number(categoryId),
        quantity,
        unit,
        purchase_price: purchase,
        selling_price: selling,
        low_stock_level: 5
      })
    });

    stockForm.reset();

    await Promise.all([
      loadProducts(),
      loadStockHistory(),
      loadDashboard()
    ]);

    showToast(
      `Stock saved. New quantity: ${result.new_stock}`
    );

  } catch (error) {
    showToast(error.message);
  }
});


// ==================================================
// STOCK HISTORY
// ==================================================

async function loadStockHistory() {
  try {
    const history = await api("/stock-history");
    const body = $("stockHistoryBody");

    body.innerHTML = "";

    if (!history.length) {
      emptyRow("stockHistoryBody", 7, "No stock history found.");
      return;
    }

    history.forEach(item => {
      const row = document.createElement("tr");

      addCell(row, dateText(item.created_at));
      addCell(row, item.product_name);
      addCell(row, item.activity);
      addCell(row, item.quantity);
      addCell(row, item.previous_stock);
      addCell(row, item.new_stock);
      addCell(row, item.notes);

      body.appendChild(row);
    });

    filterStockHistory();

  } catch (error) {
    console.error(error);
    showToast(error.message);
  }
}

function filterStockHistory() {
  const query = $("stockHistorySearch").value.toLowerCase();

  document.querySelectorAll("#stockHistoryBody tr").forEach(row => {
    row.style.display =
      row.innerText.toLowerCase().includes(query) ? "" : "none";
  });
}

$("stockHistorySearch").addEventListener("input", filterStockHistory);


// ==================================================
// CUSTOMERS
// ==================================================

let customers = [];
let customerModalPurpose = "customer";

function openCustomerModal(purpose = "customer") {
  customerModalPurpose = purpose;

  $("customerModal").classList.add("open");
  $("customerModal").setAttribute("aria-hidden", "false");

  $("newCustomerName").focus();
}

function closeCustomerModal() {
  $("customerModal").classList.remove("open");
  $("customerModal").setAttribute("aria-hidden", "true");
  $("newCustomerForm").reset();
}

$("newCustomerBtn").addEventListener("click", () => {
  openCustomerModal("customer");
});

$("closeCustomerModal").addEventListener("click", cancelCustomerModal);
$("cancelCustomer").addEventListener("click", cancelCustomerModal);

function cancelCustomerModal() {
  closeCustomerModal();

  if (customerModalPurpose === "sale") {
    $("customerType").value = "regular";
    $("regularCustomerWrap").style.display = "flex";
    updateCustomerNote();
  }
}

$("customerModal").addEventListener("click", event => {
  if (event.target === $("customerModal")) {
    cancelCustomerModal();
  }
});

async function loadCustomers() {
  try {
    customers = await api("/customers");

    renderCustomers();
    updateCustomerDropdowns();

  } catch (error) {
    console.error(error);
    showToast(error.message);
  }
}

function renderCustomers() {
  const body = $("customersTableBody");
  body.innerHTML = "";

  if (!customers.length) {
    emptyRow("customersTableBody", 7, "No customers registered.");
    return;
  }

  customers.forEach(customer => {
    const row = document.createElement("tr");

    addCell(row, customer.name);
    addCell(row, customer.mobile);
    addCell(row, customer.address || "-");
    addCell(row, formatRs(customer.total_purchases));
    addCell(row, formatRs(
      Number(customer.total_paid || 0) +
      Number(customer.total_received || 0)
    ));
    addCell(row, formatRs(customer.outstanding_debt));

    addCell(row, dateText(customer.created_at));

    body.appendChild(row);
  });

  filterCustomers();
}

function filterCustomers() {
  const query = $("customerSearch").value.toLowerCase();

  document.querySelectorAll("#customersTableBody tr").forEach(row => {
    row.style.display =
      row.innerText.toLowerCase().includes(query) ? "" : "none";
  });
}

$("customerSearch").addEventListener("input", filterCustomers);

function updateCustomerDropdowns() {
  const selects = [
    $("regularCustomer"),
    $("paymentCustomer"),
    $("debtCustomer")
  ];

  selects.forEach(select => {
    if (!select) return;

    const previous = select.value;

    select.innerHTML = '<option value="">Select customer</option>';

    customers.forEach(customer => {
      const option = document.createElement("option");
      option.value = customer.id;
      option.textContent = `${customer.name} (${customer.mobile})`;
      select.appendChild(option);
    });

    if (customers.some(c => String(c.id) === previous)) {
      select.value = previous;
    }
  });
}

$("newCustomerForm").addEventListener("submit", async event => {
  event.preventDefault();

  const name = $("newCustomerName").value.trim();
  const mobile = $("newCustomerMobile").value.trim();
  const address = $("newCustomerAddress").value.trim();

  if (!name || !mobile) {
    showToast("Name and mobile are required.");
    return;
  }

  try {
    const result = await api("/customers", {
      method: "POST",
      body: JSON.stringify({ name, mobile, address })
    });

    await loadCustomers();

    if (customerModalPurpose === "sale") {
      $("customerType").value = "regular";
      $("regularCustomerWrap").style.display = "flex";
      $("regularCustomer").value = String(result.customer_id);
    }

    closeCustomerModal();
    updateCustomerNote();

    showToast("Customer saved successfully.");

  } catch (error) {
    showToast(error.message);
  }
});


// ==================================================
// SALES CUSTOMER SELECTION
// ==================================================

const saleCart = [];

function updateCustomerNote() {
  const type = $("customerType").value;
  const customerId = $("regularCustomer").value;

  if (type === "walkin") {
    $("customerFlowNote").textContent =
      "Walk-in customer selected. Sale will not create customer debt.";
  } else if (customerId) {
    const customer = customers.find(
      c => String(c.id) === customerId
    );

    $("customerFlowNote").textContent =
      `Customer selected: ${customer?.name || ""}`;
  } else {
    $("customerFlowNote").textContent =
      "Select a registered customer to continue.";
  }
}

$("customerType").addEventListener("change", () => {
  const type = $("customerType").value;

  if (type === "new") {
    openCustomerModal("sale");
    $("regularCustomerWrap").style.display = "none";
  } else if (type === "walkin") {
    $("regularCustomerWrap").style.display = "none";
    updateCustomerNote();
  } else {
    $("regularCustomerWrap").style.display = "flex";
    updateCustomerNote();
  }
});

$("regularCustomer").addEventListener("change", updateCustomerNote);


// ==================================================
// SALES PRODUCT DROPDOWN
// ==================================================

function updateSaleProducts() {
  const select = $("saleProduct");
  const previous = select.value;

  select.innerHTML = '<option value="">Select product</option>';

  products.forEach(product => {
    const option = document.createElement("option");

    option.value = product.id;
    option.textContent =
      `${product.name} — ${formatRs(product.selling_price)} (Stock: ${product.quantity})`;

    option.dataset.price = product.selling_price;
    option.dataset.name = product.name;
    option.dataset.stock = product.quantity;

    select.appendChild(option);
  });

  if (products.some(p => String(p.id) === previous)) {
    select.value = previous;
  }
}

$("saleProductSearch").addEventListener("input", () => {
  const query = $("saleProductSearch").value.toLowerCase();

  [...$("saleProduct").options].forEach((option, index) => {
    if (index === 0) return;

    option.hidden = !option.textContent.toLowerCase().includes(query);
  });
});


// ==================================================
// ADD ITEM TO SALE CART
// ==================================================

$("addItemBtn").addEventListener("click", () => {
  const select = $("saleProduct");
  const option = select.options[select.selectedIndex];

  const quantity = Number($("saleQuantity").value);

  if (!option || !option.value || !quantity || quantity <= 0) {
    showToast("Select a product and enter valid quantity.");
    return;
  }

  const product = products.find(
    p => String(p.id) === option.value
  );

  if (!product) {
    showToast("Product not found.");
    return;
  }

  const existingQuantity = saleCart
    .filter(item => item.product_id === product.id)
    .reduce((sum, item) => sum + item.quantity, 0);

  if (existingQuantity + quantity > Number(product.quantity)) {
    showToast("Insufficient stock for " + product.name);
    return;
  }

  const price = Number(product.selling_price);

  saleCart.push({
    product_id: product.id,
    name: product.name,
    quantity,
    price,
    total: quantity * price
  });

  renderSaleCart();

  $("saleQuantity").value = "";
  select.value = "";
  $("saleProductSearch").value = "";

  updateSaleProducts();
});

function renderSaleCart() {
  const body = $("saleItems");
  body.innerHTML = "";

  if (!saleCart.length) {
    emptyRow("saleItems", 4, "No items added yet.");
  }

  saleCart.forEach(item => {
    const row = document.createElement("tr");

    addCell(row, item.name);
    addCell(row, item.quantity);
    addCell(row, formatRs(item.price));
    addCell(row, formatRs(item.total));

    body.appendChild(row);
  });

  const total = saleCart.reduce((sum, item) => sum + item.total, 0);

  setText("billSubtotal", formatRs(total));
  setText("billTotal", formatRs(total));

  updateRemaining();
}

function updateRemaining() {
  const total = saleCart.reduce((sum, item) => sum + item.total, 0);
  const paid = Number($("paidAmount").value || 0);

  setText("remainingAmount", formatRs(Math.max(0, total - paid)));
}

$("paidAmount").addEventListener("input", updateRemaining);


// ==================================================
// SAVE SALE
// ==================================================

$("saveSaleBtn").addEventListener("click", async () => {
  if (!saleCart.length) {
    showToast("Add at least one product.");
    return;
  }

  const type = $("customerType").value;
  const customerId = $("regularCustomer").value;

  if (type === "regular" && !customerId) {
    showToast("Select a customer first.");
    return;
  }

  const total = saleCart.reduce((sum, item) => sum + item.total, 0);
  const paid = Number($("paidAmount").value || 0);

  if (paid < 0 || paid > total) {
    showToast("Enter a valid paid amount.");
    return;
  }

  if (type !== "walkin" && paid < total && !customerId) {
    showToast("Select a registered customer for credit sales.");
    return;
  }

  try {
    const result = await api("/sales", {
      method: "POST",
      body: JSON.stringify({
        customer_id: type === "walkin" ? null : Number(customerId),
        paid_amount: paid,
        due_date: $("saleDueDate").value || null,
        items: saleCart.map(item => ({
          product_id: item.product_id,
          quantity: item.quantity
        }))
      })
    });

    saleCart.length = 0;

    $("saleForm").reset();
    $("customerType").value = "regular";
    $("regularCustomerWrap").style.display = "flex";
    $("paidAmount").value = "";
    $("saleDueDate").value = "";

    renderSaleCart();
    updateCustomerNote();

    await Promise.all([
      loadProducts(),
      loadCustomers(),
      loadDebt(),
      loadDashboard(),
      loadStockHistory()
    ]);

    showToast(
      `Sale #${result.sale_id} saved. Remaining: ${formatRs(result.remaining)}`
    );

  } catch (error) {
    showToast(error.message);
  }
});


// ==================================================
// CUSTOMER DEBT
// ==================================================

async function loadDebt() {
  try {
    const debt = await api("/debt");
    const body = $("debtTableBody");

    body.innerHTML = "";

    let totalDebt = 0;
    let overdue = 0;

    if (!debt.length) {
      emptyRow("debtTableBody", 5, "No outstanding debt.");
    }

    debt.forEach(customer => {
      const balance = Number(customer.outstanding_debt || 0);
      totalDebt += balance;

      const isOverdue =
        customer.last_due_date &&
        customer.last_due_date < today();

      if (isOverdue) overdue++;

      const row = document.createElement("tr");

      addCell(row, customer.name);
      addCell(row, customer.mobile);
      addCell(row, formatRs(balance));
      addCell(row, customer.last_due_date || "-");

      const status = document.createElement("td");
      const badge = document.createElement("span");

      badge.className = isOverdue
        ? "badge danger"
        : "badge warning";

      badge.textContent = isOverdue ? "Overdue" : "Pending";

      status.appendChild(badge);
      row.appendChild(status);

      body.appendChild(row);
    });

    setText("totalDebtValue", formatRs(totalDebt));
    setText("customersWithDebt", debt.length);
    setText("overdueAccounts", overdue);

    updateCustomerDropdowns();

  } catch (error) {
    console.error(error);
    showToast(error.message);
  }
}


// ==================================================
// PAYMENTS
// ==================================================

async function loadPayments() {
  try {
    const payments = await api("/payments");
    const body = $("paymentHistoryBody");

    body.innerHTML = "";

    if (!payments.length) {
      emptyRow("paymentHistoryBody", 5, "No payments recorded.");
      return;
    }

    payments.forEach(payment => {
      const row = document.createElement("tr");

      addCell(row, dateText(payment.payment_date));
      addCell(row, payment.customer_name);
      addCell(row, formatRs(payment.amount));
      addCell(row, payment.payment_method);
      addCell(row, payment.notes || "-");

      body.appendChild(row);
    });

  } catch (error) {
    console.error(error);
    showToast(error.message);
  }
}

function updatePaymentOutstanding() {
  const customer = customers.find(
    c => String(c.id) === $("paymentCustomer").value
  );

  $("paymentOutstanding").value = customer
    ? formatRs(customer.outstanding_debt)
    : formatRs(0);
}

$("paymentCustomer").addEventListener(
  "change",
  updatePaymentOutstanding
);

$("paymentDate").value = today();

$("paymentForm").addEventListener("submit", async event => {
  event.preventDefault();

  const customerId = $("paymentCustomer").value;
  const amount = Number($("paymentAmount").value);

  if (!customerId || amount <= 0) {
    showToast("Select customer and enter payment amount.");
    return;
  }

  try {
    await api("/payments", {
      method: "POST",
      body: JSON.stringify({
        customer_id: Number(customerId),
        amount,
        payment_method: $("paymentMethod").value,
        notes: $("paymentNotes").value.trim(),
        payment_date: $("paymentDate").value
      })
    });

    $("paymentForm").reset();
    $("paymentDate").value = today();

    await Promise.all([
      loadPayments(),
      loadCustomers(),
      loadDebt(),
      loadDashboard()
    ]);

    updatePaymentOutstanding();

    showToast("Payment saved successfully.");

  } catch (error) {
    showToast(error.message);
  }
});


// ==================================================
// EXPENSES
// ==================================================

async function loadExpenses() {
  try {
    const expenses = await api("/expenses");
    const body = $("expensesTableBody");

    body.innerHTML = "";

    let total = 0;

    if (!expenses.length) {
      emptyRow("expensesTableBody", 5, "No expenses recorded.");
    }

    expenses.forEach(expense => {
      total += Number(expense.amount);

      const row = document.createElement("tr");

      addCell(row, dateText(expense.expense_date));
      addCell(row, expense.title);
      addCell(row, expense.category);
      addCell(row, formatRs(expense.amount));
      addCell(row, expense.description || "-");

      body.appendChild(row);
    });

    setText("totalExpensesValue", formatRs(total));

  } catch (error) {
    console.error(error);
    showToast(error.message);
  }
}

$("expenseDate").value = today();

$("expenseForm").addEventListener("submit", async event => {
  event.preventDefault();

  const title = $("expenseTitle").value.trim();
  const category = $("expenseCategory").value;
  const amount = Number($("expenseAmount").value);

  if (!title || !category || amount <= 0) {
    showToast("Enter valid expense details.");
    return;
  }

  try {
    await api("/expenses", {
      method: "POST",
      body: JSON.stringify({
        title,
        category,
        amount,
        expense_date: $("expenseDate").value,
        description: $("expenseDescription").value.trim()
      })
    });

    $("expenseForm").reset();
    $("expenseDate").value = today();

    await Promise.all([
      loadExpenses(),
      loadDashboard()
    ]);

    showToast("Expense saved successfully.");

  } catch (error) {
    showToast(error.message);
  }
});


// ==================================================
// DASHBOARD
// ==================================================

function renderLowStock() {
  const lowProducts = products.filter(product =>
    Number(product.quantity) <= Number(product.low_stock_level || 5)
  );

  setText("lowStockCount", `${lowProducts.length} alerts`);

  const container = $("dashboardLowStock");
  container.innerHTML = "";

  if (!lowProducts.length) {
    container.innerHTML = '<p class="empty-state">No low-stock items.</p>';
    return;
  }

  lowProducts.forEach(product => {
    const item = document.createElement("div");
    item.className = "low-stock-item";

    const name = document.createElement("strong");
    name.textContent = product.name;

    const quantity = document.createElement("span");
    quantity.textContent =
      `${product.quantity} ${product.unit || ""} remaining`;

    item.append(name, quantity);
    container.appendChild(item);
  });
}

async function loadDashboard() {
  try {
    const data = await api("/dashboard");

    setText("todaySalesValue", formatRs(data.today_sales));
    setText("todayProfitValue", formatRs(data.today_profit));
    setText("dashboardDebtValue", formatRs(data.customer_debt));
    setText("dashboardStockValue", data.total_stock);

    const sales = await api("/sales");
    const body = $("recentTransactionsBody");

    body.innerHTML = "";

    if (!sales.length) {
      emptyRow("recentTransactionsBody", 5, "No transactions found.");
      return;
    }

    sales.slice(0, 7).forEach(sale => {
      const row = document.createElement("tr");

      addCell(row, `#${sale.id}`);
      addCell(row, sale.customer_name || "Walk-in");
      addCell(row, dateText(sale.created_at));
      addCell(row, formatRs(sale.total_amount));

      const cell = document.createElement("td");
      const badge = document.createElement("span");

      badge.className = Number(sale.remaining) > 0
        ? "badge warning"
        : "badge success";

      badge.textContent = Number(sale.remaining) > 0
        ? "Pending"
        : "Paid";

      cell.appendChild(badge);
      row.appendChild(cell);

      body.appendChild(row);
    });

  } catch (error) {
    console.error(error);
    showToast("Dashboard: " + error.message);
  }
}


// ==================================================
// REPORTS
// ==================================================

async function generateReport() {
  const start = $("reportStartDate").value;
  const end = $("reportEndDate").value;
  const type = $("reportType").value;

  if ((start && !end) || (!start && end)) {
    showToast("Select both start and end dates.");
    return;
  }

  if (start && end && start > end) {
    showToast("Start date cannot be after end date.");
    return;
  }

  try {
    const query = start && end
      ? `?start_date=${encodeURIComponent(start)}&end_date=${encodeURIComponent(end)}`
      : "";

    const report = await api(`/reports${query}`);

    setText("reportSalesValue", formatRs(report.total_sales));
    setText("reportProfitValue", formatRs(report.gross_profit));
    setText("reportExpenseValue", formatRs(report.total_expenses));
    setText("reportNetProfitValue", formatRs(report.net_profit));

    const body = $("reportTableBody");
    body.innerHTML = "";

    const rows = [
      ["Sales", "Total sales", report.total_sales],
      ["Payments", "Amount collected at sale", report.total_paid],
      ["Profit", "Gross profit", report.gross_profit],
      ["Expenses", "Total expenses", report.total_expenses],
      ["Profit", "Net profit", report.net_profit]
    ];

    rows.forEach(item => {
      const row = document.createElement("tr");

      addCell(row, start && end ? `${start} to ${end}` : "All time");
      addCell(row, item[1]);
      addCell(row, item[0]);
      addCell(row, formatRs(item[2]));

      body.appendChild(row);
    });

    // Stock and debt reports use their own current records.
    if (type === "stock") {
      const stock = await api("/products");
      body.innerHTML = "";

      stock.forEach(product => {
        const row = document.createElement("tr");
        addCell(row, "-");
        addCell(row, product.name);
        addCell(row, product.category_name || "Uncategorized");
        addCell(row, `${product.quantity} ${product.unit || ""}`);
        body.appendChild(row);
      });
    }

    if (type === "debt") {
      const debt = await api("/debt");
      body.innerHTML = "";

      debt.forEach(customer => {
        const row = document.createElement("tr");
        addCell(row, "-");
        addCell(row, customer.name);
        addCell(row, "Customer Udhaar");
        addCell(row, formatRs(customer.outstanding_debt));
        body.appendChild(row);
      });
    }

    if (type === "expenses") {
      const expenses = await api("/expenses");
      body.innerHTML = "";

      expenses.forEach(expense => {
        const row = document.createElement("tr");
        addCell(row, dateText(expense.expense_date));
        addCell(row, expense.title);
        addCell(row, expense.category);
        addCell(row, formatRs(expense.amount));
        body.appendChild(row);
      });
    }

    showToast("Report generated successfully.");

  } catch (error) {
    showToast(error.message);
  }
}

$("generateReportBtn").addEventListener("click", generateReport);


// ==================================================
// EXCEL EXPORT
// ==================================================

function exportExcel() {
  window.location.href = `${API}/export-excel`;
}

$("exportPreview").addEventListener("click", exportExcel);
$("backupPreview").addEventListener("click", exportExcel);


// ==================================================
// STARTUP
// ==================================================

async function initializeApp() {
  try {
    await loadCategories();

    await Promise.all([
      loadProducts(),
      loadCustomers(),
      loadStockHistory(),
      loadPayments(),
      loadExpenses(),
      loadDashboard(),
      loadDebt()
    ]);

    updateCustomerNote();
    updatePaymentOutstanding();

    console.log("General Store Management System connected.");

  } catch (error) {
    console.error(error);
    showToast("Could not initialize the application.");
  }
}

initializeApp();
