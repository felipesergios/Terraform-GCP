// Front-end da Simple API: login com JWT e CRUD de clientes.
// A URL da API vem de js/config.js, gerado pelo deploy.sh a partir do output do Terraform.
(() => {
  "use strict";

  const API = ((window.APP_CONFIG && window.APP_CONFIG.apiUrl) || "").replace(/\/+$/, "");
  const TOKEN_KEY = "simpleapi.token";
  const USER_KEY = "simpleapi.user";

  const $ = (sel) => document.querySelector(sel);
  const loginView = $("#login-view");
  const appView = $("#app-view");
  const loginForm = $("#login-form");
  const customerForm = $("#customer-form");
  const tbody = $("#customers");

  // O token fica só na aba (sessionStorage) e some quando ela é fechada.
  const store = {
    get(key) { try { return sessionStorage.getItem(key); } catch { return null; } },
    set(key, value) { try { sessionStorage.setItem(key, value); } catch { /* sem storage */ } },
    clear() { try { sessionStorage.removeItem(TOKEN_KEY); sessionStorage.removeItem(USER_KEY); } catch { /* sem storage */ } },
  };
  let token = store.get(TOKEN_KEY);

  function showAlert(message, kind = "error") {
    const box = $("#alert");
    box.textContent = message;
    box.className = `alert alert-${kind}`;
    box.hidden = false;
    clearTimeout(showAlert.timer);
    showAlert.timer = setTimeout(() => { box.hidden = true; }, 6000);
  }

  async function api(path, { method = "GET", body } = {}) {
    const headers = { "Content-Type": "application/json" };
    if (token) headers["x-access-token"] = token;
    let res;
    try {
      res = await fetch(`${API}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    } catch {
      throw new Error("Não foi possível falar com a API. Ela pode estar iniciando (partida a frio) ou fora do ar.");
    }
    const data = res.status === 204 ? null : await res.json().catch(() => null);
    // A API responde 401 sem token e 500 com {auth:false} para token inválido ou expirado.
    if (res.status === 401 || (data && data.auth === false)) {
      if (path !== "/login") { logout(); throw new Error("Sessão expirada. Entre novamente."); }
    }
    if (!res.ok) throw new Error((data && (data.message || data.error)) || `Erro ${res.status} na API.`);
    return data;
  }

  function render() {
    const logged = Boolean(token);
    loginView.hidden = logged;
    appView.hidden = !logged;
    $("#session").hidden = !logged;
    $("#session-user").textContent = store.get(USER_KEY) || "";
    if (logged) loadCustomers();
  }

  function logout() {
    token = null;
    store.clear();
    resetForm();
    render();
  }

  // Datas chegam como ISO (AAAA-MM-DDT...); mostramos só a parte da data.
  const isoDate = (value) => (value ? String(value).slice(0, 10) : "");
  const brDate = (value) => isoDate(value).split("-").reverse().join("/");

  function cell(text) {
    const td = document.createElement("td");
    td.textContent = text == null ? "" : String(text); // textContent evita injeção de HTML
    return td;
  }

  async function loadCustomers() {
    try {
      const list = await api("/costumers");
      tbody.replaceChildren();
      (list || []).forEach((c) => {
        const tr = document.createElement("tr");
        tr.append(cell(c.id), cell(c.full_name), cell(brDate(c.born_date)), cell(c.phone_number), cell(c.address));
        const actions = document.createElement("td");
        actions.className = "row-actions";
        const edit = document.createElement("button");
        edit.type = "button"; edit.className = "link"; edit.textContent = "Editar";
        edit.addEventListener("click", () => startEdit(c));
        const del = document.createElement("button");
        del.type = "button"; del.className = "link danger"; del.textContent = "Excluir";
        del.addEventListener("click", () => removeCustomer(c));
        actions.append(edit, del);
        tr.append(actions);
        tbody.append(tr);
      });
      $("#empty").hidden = (list || []).length > 0;
    } catch (err) {
      if (token) showAlert(err.message);
    }
  }

  function startEdit(c) {
    const f = customerForm.elements;
    f.id.value = c.id;
    f.full_name.value = c.full_name || "";
    f.born_date.value = isoDate(c.born_date);
    f.phone_number.value = c.phone_number || "";
    f.address.value = c.address || "";
    f.full_name.disabled = true;
    f.born_date.disabled = true;
    $("#form-title").textContent = `Editar cliente #${c.id}`;
    $("#save").textContent = "Salvar alterações";
    $("#cancel-edit").hidden = false;
    $("#edit-hint").hidden = false;
    customerForm.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function resetForm() {
    customerForm.reset();
    const f = customerForm.elements;
    f.id.value = "";
    f.full_name.disabled = false;
    f.born_date.disabled = false;
    $("#form-title").textContent = "Novo cliente";
    $("#save").textContent = "Cadastrar";
    $("#cancel-edit").hidden = true;
    $("#edit-hint").hidden = true;
  }

  async function removeCustomer(c) {
    if (!confirm(`Excluir o cliente "${c.full_name}"? Esta ação não pode ser desfeita.`)) return;
    try {
      await api(`/costumers/${encodeURIComponent(c.id)}`, { method: "DELETE" });
      showAlert("Cliente excluído.", "ok");
      loadCustomers();
    } catch (err) { showAlert(err.message); }
  }

  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const f = loginForm.elements;
    const button = loginForm.querySelector("button");
    button.disabled = true;
    try {
      const data = await api("/login", { method: "POST", body: { user: f.user.value.trim(), password: f.password.value } });
      if (!data || !data.token) throw new Error("Login inválido!");
      token = data.token;
      store.set(TOKEN_KEY, token);
      store.set(USER_KEY, f.user.value.trim());
      loginForm.reset();
      render();
    } catch (err) {
      showAlert(err.message);
    } finally {
      button.disabled = false;
    }
  });

  customerForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const f = customerForm.elements;
    const id = f.id.value;
    try {
      if (id) {
        await api(`/costumers/${encodeURIComponent(id)}`, {
          method: "PUT",
          body: { address: f.address.value.trim(), phone_number: f.phone_number.value.trim() },
        });
        showAlert("Cliente atualizado.", "ok");
      } else {
        await api("/costumers", {
          method: "POST",
          body: {
            full_name: f.full_name.value.trim(),
            born_date: f.born_date.value,
            phone_number: f.phone_number.value.trim(),
            address: f.address.value.trim(),
          },
        });
        showAlert("Cliente cadastrado.", "ok");
      }
      resetForm();
      loadCustomers();
    } catch (err) { showAlert(err.message); }
  });

  $("#cancel-edit").addEventListener("click", resetForm);
  $("#reload").addEventListener("click", loadCustomers);
  $("#logout").addEventListener("click", logout);

  if (!API) {
    showAlert("URL da API não configurada (js/config.js). Publique o site pelo deploy.sh.");
  }
  render();
})();
