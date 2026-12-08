(() => {
  "use strict";

  // =====================================
  // 1. LOGIN ACCOUNTS
  // =====================================

  const ACCOUNTS = {
    admin: "mohamad203629@gmail.com",
    tech: "mohamad541230@gmail.com"
  };

  let currentUser = null;
  let currentProfile = null;
  let workers = [];
  let sites = [];
  let assignments = [];

  const $ = (id) => document.getElementById(id);

  const today = () => {
    const d = new Date();
    return [
      d.getFullYear(),
      String(d.getMonth() + 1).padStart(2, "0"),
      String(d.getDate()).padStart(2, "0")
    ].join("-");
  };

  const escapeHTML = (value) =>
    String(value ?? "").replace(/[&<>"']/g, char => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[char]);

  function message(id, text, error = false) {
    const el = $(id);
    if (!el) return;
    el.textContent = text;
    el.style.color = error ? "#ff7777" : "#70d6a0";
  }

  function show(element, visible) {
    if (element) element.classList.toggle("hidden", !visible);
  }

  function formatHours(value) {
    return Number(value || 0).toFixed(1).replace(".0", "");
  }

  // =====================================
  // 2. AUTHENTICATION
  // =====================================

  async function login(event) {
    event.preventDefault();

    const username = $("loginUsername").value.trim().toLowerCase();
    const password = $("loginPassword").value;

    if (!ACCOUNTS[username]) {
      message("loginMessage", "اسم المستخدم غير صحيح", true);
      return;
    }

    if (!password) {
      message("loginMessage", "اكتب كلمة المرور", true);
      return;
    }

    message("loginMessage", "جاري تسجيل الدخول...");

    try {
      const { data, error } =
        await supabaseClient.auth.signInWithPassword({
          email: ACCOUNTS[username],
          password
        });

      if (error) throw error;

      currentUser = data.user;

      await loadProfile();

      if (!currentProfile ||
          !["admin", "tech"].includes(currentProfile.role)) {
        throw new Error("هذا الحساب غير مصرح له بالدخول");
      }

      $("loginPassword").value = "";

      show($("loginScreen"), false);
      show($("app"), true);

      $("currentUser").textContent =
        currentProfile.display_name || username;

      await loadApplication();

    } catch (error) {
      console.error("Login error:", error);

      await supabaseClient.auth.signOut();

      currentUser = null;
      currentProfile = null;

      message(
        "loginMessage",
        error.message || "تعذر تسجيل الدخول",
        true
      );
    }
  }

  async function loadProfile() {
    const { data, error } = await supabaseClient
      .from("profiles")
      .select("*")
      .eq("id", currentUser.id)
      .single();

    if (error) throw error;

    currentProfile = data;
  }

  async function logout() {
    await supabaseClient.auth.signOut();

    currentUser = null;
    currentProfile = null;
    workers = [];
    assignments = [];

    show($("app"), false);
    show($("loginScreen"), true);

    message("loginMessage", "");
  }

  // =====================================
  // 3. LOAD DATA
  // =====================================

  async function loadWorkers() {
    const { data, error } = await supabaseClient
      .from("workers")
      .select("*")
      .eq("is_active", true)
      .order("name");

    if (error) throw error;

    workers = data || [];
  }

  async function loadSites() {
    const { data, error } = await supabaseClient
      .from("sites")
      .select("*")
      .order("id");

    if (error) throw error;

    sites = data || [];
  }

  async function loadAssignments(date = today()) {
    const { data, error } = await supabaseClient
      .from("assignments")
      .select("*")
      .eq("work_date", date)
      .order("created_at");

    if (error) throw error;

    assignments = data || [];
  }

  async function loadApplication() {
    try {
      await Promise.all([
        loadWorkers(),
        loadSites(),
        loadAssignments()
      ]);

      fillWorkerOptions();
      fillSiteOptions();

      renderWorkers();
      renderDashboard();
      renderSites();
      renderAssignments();
      renderAttendance();

      if ($("assignmentDate")) {
        $("assignmentDate").value = today();
      }

      if ($("attendanceDate")) {
        $("attendanceDate").value = today();
      }

      if ($("connectionStatus")) {
        $("connectionStatus").textContent =
          "متصل بقاعدة البيانات السحابية";
      }

    } catch (error) {
      console.error(error);

      if ($("connectionStatus")) {
        $("connectionStatus").textContent =
          "خطأ في الاتصال: " + error.message;
      }
    }
  }

  // =====================================
  // 4. WORKERS
  // =====================================

  async function addWorker(event) {
    event.preventDefault();

    const name = $("workerName").value.trim();
    const phone = $("workerPhone").value.trim();
    const notes = $("workerNotes").value.trim();

    if (!name) {
      message("workerMessage", "اكتب اسم العامل", true);
      return;
    }

    const duplicate = workers.find(
      w => w.name.trim().toLowerCase() === name.toLowerCase()
    );

    if (duplicate) {
      message("workerMessage", "هذا العامل موجود مسبقاً", true);
      return;
    }

    try {
      const { error } = await supabaseClient
        .from("workers")
        .insert({
          name,
          phone: phone || null,
          notes: notes || null,
          created_by: currentUser.id
        });

      if (error) throw error;

      $("workerForm").reset();

      message("workerMessage", "تمت إضافة العامل بنجاح");

      await loadWorkers();

      fillWorkerOptions();
      renderWorkers();
      renderDashboard();

    } catch (error) {
      message("workerMessage", error.message, true);
    }
  }

  function renderWorkers() {
    const container = $("workersList");
    if (!container) return;

    const search = ($("workerSearch")?.value || "")
      .trim()
      .toLowerCase();

    const filtered = workers.filter(w =>
      w.name.toLowerCase().includes(search)
    );

    if (!filtered.length) {
      container.innerHTML =
        '<p class="empty">لا يوجد عمال حالياً</p>';
      return;
    }

    container.innerHTML = `
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>الاسم</th>
              <th>الهاتف</th>
              <th>تاريخ الإضافة</th>
            </tr>
          </thead>
          <tbody>
            ${filtered.map(w => `
              <tr>
                <td>${escapeHTML(w.name)}</td>
                <td>${escapeHTML(w.phone || "-")}</td>
                <td>${escapeHTML(
                  w.created_at
                    ? new Date(w.created_at).toLocaleDateString("ar")
                    : "-"
                )}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    `;
  }

  // =====================================
  // 5. SELECT MENUS
  // =====================================

  function fillWorkerOptions() {
    const select = $("assignmentWorker");
    if (!select) return;

    select.innerHTML =
      '<option value="">اختر العامل</option>' +
      workers.map(w =>
        `<option value="${escapeHTML(w.id)}">${escapeHTML(w.name)}</option>`
      ).join("");
  }

  function fillSiteOptions() {
    const select = $("assignmentSite");
    if (!select) return;

    select.innerHTML =
      '<option value="">اختر الموقع</option>' +
      sites.map((s, index) => {
        const name = s.name || s.site_name ||
          s.title || `موقع العمل ${index + 1}`;

        return `<option value="${escapeHTML(s.id)}">${escapeHTML(name)}</option>`;
      }).join("");
  }

  function siteName(id) {
    const site = sites.find(s => String(s.id) === String(id));

    if (!site) return "موقع غير معروف";

    const index = sites.indexOf(site);

    return site.name || site.site_name ||
      site.title || `موقع العمل ${index + 1}`;
  }

  function workerName(id) {
    const worker = workers.find(w => String(w.id) === String(id));

    return worker ? worker.name : "عامل غير معروف";
  }

  // =====================================
  // 6. DAILY ASSIGNMENTS
  // =====================================

  async function addAssignment(event) {
    event.preventDefault();

    const date = $("assignmentDate").value;
    const workerId = $("assignmentWorker").value;
    const siteId = $("assignmentSite").value;

    if (!date || !workerId || !siteId) {
      message("assignmentMessage", "أكمل جميع الحقول", true);
      return;
    }

    try {
      const { error } = await supabaseClient
        .from("assignments")
        .upsert({
          worker_id: workerId,
          site_id: siteId,
          work_date: date,
          status: "planned",
          actual_hours: 0,
          hourly_rate: 35,
          attendance_confirmed_at: null,
          created_by: currentUser.id
        }, {
          onConflict: "worker_id,work_date"
        });

      if (error) throw error;

      message("assignmentMessage", "تم حفظ التوزيعة بنجاح");

      await loadAssignments(date);
      renderAssignments();

      if (date === today()) {
        renderDashboard();
        renderSites();
      }

    } catch (error) {
      message("assignmentMessage", error.message, true);
    }
  }

  async function changeAssignmentSite(id, siteId) {
    try {
      const { error } = await supabaseClient
        .from("assignments")
        .update({ site_id: siteId })
        .eq("id", id);

      if (error) throw error;

      await loadAssignments(
        $("assignmentDate").value || today()
      );

      renderAssignments();
      renderSites();

    } catch (error) {
      alert("تعذر نقل العامل: " + error.message);
    }
  }

  function renderAssignments() {
    const container = $("assignmentsList");
    if (!container) return;

    if (!assignments.length) {
      container.innerHTML =
        '<p class="empty">لا توجد توزيعات لهذا اليوم</p>';
      return;
    }

    container.innerHTML = `
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>العامل</th>
              <th>الموقع</th>
              <th>الحالة</th>
              <th>نقل العامل</th>
            </tr>
          </thead>
          <tbody>
            ${assignments.map(a => `
              <tr>
                <td>${escapeHTML(workerName(a.worker_id))}</td>
                <td>${escapeHTML(siteName(a.site_id))}</td>
                <td>${escapeHTML(statusName(a.status))}</td>
                <td>
                  <select data-move="${escapeHTML(a.id)}">
                    ${sites.map((s, i) => `
                      <option value="${escapeHTML(s.id)}"
                        ${String(s.id) === String(a.site_id) ? "selected" : ""}>
                        ${escapeHTML(
                          s.name || s.site_name || s.title ||
                          `موقع العمل ${i + 1}`
                        )}
                      </option>
                    `).join("")}
                  </select>
                </td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    `;

    container.querySelectorAll("[data-move]").forEach(select => {
      select.addEventListener("change", () => {
        changeAssignmentSite(
          select.dataset.move,
          select.value
        );
      });
    });
  }

  // =====================================
  // 7. ATTENDANCE
  // =====================================

  function statusName(status) {
    return {
      planned: "بانتظار الحضور",
      present: "حاضر",
      absent: "غائب",
      cancelled: "ملغي"
    }[status] || status;
  }

  async function setAttendance(id, status) {
    const update = {
      status,
      actual_hours: status === "present" ? 8 : 0,
      attendance_confirmed_at:
        status === "present" || status === "absent"
          ? new Date().toISOString()
          : null
    };

    try {
      const { error } = await supabaseClient
        .from("assignments")
        .update(update)
        .eq("id", id);

      if (error) throw error;

      const date = $("attendanceDate").value || today();

      await loadAssignments(date);

      renderAttendance();

      if (date === today()) {
        renderDashboard();
        renderSites();
      }

    } catch (error) {
      alert("تعذر تسجيل الحضور: " + error.message);
    }
  }

  function renderAttendance() {
    const container = $("attendanceList");
    if (!container) return;

    if (!assignments.length) {
      container.innerHTML =
        '<p class="empty">لا توجد أسماء في توزيعة هذا اليوم</p>';
      return;
    }

    container.innerHTML = `
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>العامل</th>
              <th>الموقع</th>
              <th>الحالة</th>
              <th>الساعات</th>
              <th>تسجيل الحضور</th>
            </tr>
          </thead>
          <tbody>
            ${assignments.map(a => `
              <tr>
                <td>${escapeHTML(workerName(a.worker_id))}</td>
                <td>${escapeHTML(siteName(a.site_id))}</td>
                <td>${escapeHTML(statusName(a.status))}</td>
                <td>${formatHours(a.actual_hours)}</td>
                <td>
                  <button data-present="${escapeHTML(a.id)}">
                    حاضر
                  </button>
                  <button class="danger" data-absent="${escapeHTML(a.id)}">
                    غائب
                  </button>
                </td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    `;

    container.querySelectorAll("[data-present]").forEach(button => {
      button.addEventListener("click", () =>
        setAttendance(button.dataset.present, "present")
      );
    });

    container.querySelectorAll("[data-absent]").forEach(button => {
      button.addEventListener("click", () =>
        setAttendance(button.dataset.absent, "absent")
      );
    });
  }

  // =====================================
  // 8. DASHBOARD
  // =====================================

  function renderDashboard() {
    const present = assignments.filter(a => a.status === "present");

    const hours = assignments.reduce(
      (sum, a) => sum + Number(a.actual_hours || 0), 0
    );

    if ($("workerCount")) {
      $("workerCount").textContent = workers.length;
    }

    if ($("todayCount")) {
      $("todayCount").textContent = assignments.length;
    }

    if ($("presentCount")) {
      $("presentCount").textContent = present.length;
    }

    if ($("todayHours")) {
      $("todayHours").textContent = formatHours(hours);
    }

    if ($("dashboardMessage")) {
      $("dashboardMessage").textContent =
        "بيانات اليوم: " + today();
    }
  }

  // =====================================
  // 9. SITES
  // =====================================

  function renderSites() {
    [1, 2, 3].forEach((number, index) => {
      const site = sites[index];
      if (!site) return;

      const count = assignments.filter(a =>
        String(a.site_id) === String(site.id)
      ).length;

      const target = $("site" + number + "Count");

      if (target) target.textContent = count;
    });
  }

  // =====================================
  // 10. MONTHLY REPORT
  // =====================================

  async function loadReport() {
    const month = $("reportMonth")?.value;

    if (!month) {
      alert("اختر الشهر أولاً");
      return;
    }

    const start = month + "-01";

    const [year, monthNumber] = month.split("-").map(Number);

    const endDate = new Date(year, monthNumber, 1);

    const end = [
      endDate.getFullYear(),
      String(endDate.getMonth() + 1).padStart(2, "0"),
      "01"
    ].join("-");

    try {
      const { data, error } = await supabaseClient
        .from("assignments")
        .select("*")
        .gte("work_date", start)
        .lt("work_date", end)
        .order("work_date");

      if (error) throw error;

      const rows = data || [];
      const totals = {};

      rows.forEach(a => {
        if (!totals[a.worker_id]) {
          totals[a.worker_id] = {
            hours: 0,
            days: 0,
            absences: 0
          };
        }

        if (a.status === "present") {
          totals[a.worker_id].hours += Number(a.actual_hours || 0);
          totals[a.worker_id].days += 1;
        }

        if (a.status === "absent") {
          totals[a.worker_id].absences += 1;
        }
      });

      const container = $("reportResults");
      if (!container) return;

      const ids = Object.keys(totals);

      if (!ids.length) {
        container.innerHTML =
          '<p class="empty">لا توجد بيانات لهذا الشهر</p>';

        window.currentReport = [];
        return;
      }

      container.innerHTML = `
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>العامل</th>
                <th>أيام الحضور</th>
                <th>أيام الغياب</th>
                <th>مجموع الساعات</th>
              </tr>
            </thead>
            <tbody>
              ${ids.map(id => `
                <tr>
                  <td>${escapeHTML(workerName(id))}</td>
                  <td>${totals[id].days}</td>
                  <td>${totals[id].absences}</td>
                  <td>${formatHours(totals[id].hours)}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      `;

      window.currentReport = ids.map(id => ({
        name: workerName(id),
        days: totals[id].days,
        absences: totals[id].absences,
        hours: totals[id].hours
      }));

    } catch (error) {
      alert("تعذر تحميل التقرير: " + error.message);
    }
  }

  // =====================================
  // 11. EXPORT CSV
  // =====================================

  function exportReport() {
    const rows = window.currentReport || [];

    if (!rows.length) {
      alert("حمّل التقرير أولاً");
      return;
    }

    const content = [
      ["العامل", "أيام الحضور", "أيام الغياب", "الساعات"],
      ...rows.map(r => [
        r.name,
        r.days,
        r.absences,
        r.hours
      ])
    ];

    const csv = "\uFEFF" + content.map(row =>
      row.map(value =>
        '"' + String(value).replace(/"/g, '""') + '"'
      ).join(",")
    ).join("\r\n");

    const blob = new Blob([csv], {
      type: "text/csv;charset=utf-8;"
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = "workers-report.csv";
    link.click();

    URL.revokeObjectURL(url);
  }

  // =====================================
  // 12. NAVIGATION
  // =====================================

  function setupNavigation() {
    document.querySelectorAll("[data-page]").forEach(button => {
      button.addEventListener("click", () => {
        const page = button.dataset.page;

        document.querySelectorAll("[id$='Page']").forEach(section => {
          section.classList.add("hidden");
        });

        const target = $(page + "Page");

        if (target) {
          target.classList.remove("hidden");
        }

        document.querySelectorAll(".nav-button").forEach(nav => {
          nav.classList.remove("active");
        });

        button.classList.add("active");
      });
    });
  }

  // =====================================
  // 13. EVENT LISTENERS
  // =====================================

  function setupEvents() {
    $("loginForm")?.addEventListener("submit", login);

    $("logoutButton")?.addEventListener("click", logout);

    $("workerForm")?.addEventListener("submit", addWorker);

    $("workerSearch")?.addEventListener("input", renderWorkers);

    $("assignmentForm")?.addEventListener("submit", addAssignment);

    $("attendanceDate")?.addEventListener("change", async () => {
      const date = $("attendanceDate").value || today();

      try {
        await loadAssignments(date);
        renderAttendance();

        if (date === today()) {
          renderDashboard();
          renderSites();
        }
      } catch (error) {
        alert("تعذر تحميل الحضور: " + error.message);
      }
    });

    $("assignmentDate")?.addEventListener("change", async () => {
      const date = $("assignmentDate").value || today();

      try {
        await loadAssignments(date);
        renderAssignments();
      } catch (error) {
        alert("تعذر تحميل التوزيعة: " + error.message);
      }
    });

    $("loadReportButton")?.addEventListener("click", loadReport);

    $("exportReportButton")?.addEventListener("click", exportReport);

    $("reportForm")?.addEventListener("submit", event => {
      event.preventDefault();
      loadReport();
    });
  }

  // =====================================
  // 14. START APPLICATION
  // =====================================

  function initializeApp() {
    if (typeof supabaseClient === "undefined") {
      console.error("Supabase client is missing");

      message(
        "loginMessage",
        "تعذر الاتصال بنظام تسجيل الدخول",
        true
      );

      return;
    }

    setupEvents();
    setupNavigation();

    show($("app"), false);
    show($("loginScreen"), true);

    if ($("assignmentDate")) {
      $("assignmentDate").value = today();
    }

    if ($("attendanceDate")) {
      $("attendanceDate").value = today();
    }

    console.log("Worker Manager initialized successfully");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initializeApp);
  } else {
    initializeApp();
  }

})();