(() => {
  "use strict";

  // =====================================
  // 1. APPLICATION STATE
  // =====================================

  let currentUser = null;
  let currentProfile = null;

  let workers = [];
  let allWorkers = [];
  let sites = [];

  let assignments = [];
  let assignmentRows = [];
  let attendanceRows = [];

  let currentReport = [];

  const $ = id => document.getElementById(id);

  const today = () => {
    const d = new Date();
    return [
      d.getFullYear(),
      String(d.getMonth() + 1).padStart(2, "0"),
      String(d.getDate()).padStart(2, "0")
    ].join("-");
  };

  const currentMonth = () => today().slice(0, 7);

  const escapeHTML = value =>
    String(value ?? "").replace(/[&<>"']/g, char => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[char]);

  function message(id, text, error = false) {
    let el = $(id);

    if (!el) {
      const parentId = {
        workerMessage: "workerForm",
        assignmentMessage: "assignmentsContent"
      }[id];

      const parent = $(parentId);
      if (!parent) return;

      el = document.createElement("p");
      el.id = id;
      el.setAttribute("role", "alert");

      if (parentId === "workerForm") {
        parent.insertAdjacentElement("afterend", el);
      } else {
        parent.prepend(el);
      }
    }

    el.textContent = text;
    el.style.color = error ? "#ff7777" : "#70d6a0";
  }

  function show(element, visible) {
    if (element) {
      element.classList.toggle("hidden", !visible);
    }
  }

  function formatHours(value) {
    return Number(value || 0).toFixed(1).replace(".0", "");
  }

  function formatDate(value) {
    if (!value) return "-";
    return new Date(value + "T00:00:00").toLocaleDateString("ar");
  }

  function getSiteName(site) {
    return site.name || site.site_name || site.title || "موقع العمل";
  }

  function workerName(id) {
    const worker = allWorkers.find(w => String(w.id) === String(id));
    return worker ? worker.name : "عامل غير معروف";
  }

  function siteName(id) {
    const site = sites.find(s => String(s.id) === String(id));
    return site ? getSiteName(site) : "موقع غير معروف";
  }

  function statusName(status) {
    return {
      planned: "بانتظار الحضور",
      present: "حاضر",
      absent: "غائب",
      cancelled: "ملغي"
    }[status] || status;
  }

  function showError(prefix, error) {
    console.error(prefix, error);
    alert(prefix + ": " + (error.message || "حدث خطأ غير معروف"));
  }

  // =====================================
  // 2. NEW LOGIN SYSTEM
  // =====================================

  async function login(event) {
    event.preventDefault();

    const name = $("loginUsername")?.value.trim();
    const code = $("loginPassword")?.value;

    if (!name || !code) {
      message("loginMessage", "اكتب الاسم ورمز الدخول", true);
      return;
    }

    const button = $("loginForm")?.querySelector(
      'button[type="submit"]'
    );

    if (button) button.disabled = true;

    message("loginMessage", "جاري التحقق من بيانات الدخول...");

    try {
      const { data, error } = await supabaseClient.functions.invoke(
        "worker-login",
        {
          body: {
            name,
            code
          }
        }
      );

      if (error) {
        let errorText = error.message || "تعذر الاتصال بوظيفة الدخول";

        if (error.context && typeof error.context.json === "function") {
          try {
            const body = await error.context.json();
            if (body.error) errorText = body.error;
          } catch (_) {}
        }

        throw new Error(errorText);
      }

      if (data?.error) {
        throw new Error(data.error);
      }

      if (
        !data?.session?.access_token ||
        !data?.session?.refresh_token
      ) {
        throw new Error("لم يتم استلام جلسة دخول صحيحة");
      }

      const { data: sessionData, error: sessionError } =
        await supabaseClient.auth.setSession({
          access_token: data.session.access_token,
          refresh_token: data.session.refresh_token
        });

      if (sessionError) throw sessionError;

      currentUser = sessionData.user;

      await loadProfile();

      if (
        !currentProfile ||
        !["admin", "tech"].includes(currentProfile.role)
      ) {
        throw new Error("هذا الحساب غير مصرح له بالدخول");
      }

      $("loginPassword").value = "";

      const welcome = $("welcomeMessage") || $("currentUser");

      if (welcome) {
        welcome.textContent =
          currentProfile.display_name || name;
      }

      show($("loginScreen"), false);
      show($("app"), true);

      await loadApplication();

    } catch (error) {
      console.error("Login error:", error);

      try {
        await supabaseClient.auth.signOut();
      } catch (_) {}

      currentUser = null;
      currentProfile = null;

      message(
        "loginMessage",
        error.message || "تعذر تسجيل الدخول",
        true
      );

    } finally {
      if (button) button.disabled = false;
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

  async function restoreSession() {
    try {
      const { data, error } =
        await supabaseClient.auth.getSession();

      if (error) throw error;

      if (!data.session) {
        show($("loginScreen"), true);
        show($("app"), false);
        return;
      }

      currentUser = data.session.user;

      await loadProfile();

      if (
        !currentProfile ||
        !["admin", "tech"].includes(currentProfile.role)
      ) {
        throw new Error("الحساب غير مصرح له");
      }

      const welcome = $("welcomeMessage") || $("currentUser");

      if (welcome) {
        welcome.textContent =
          currentProfile.display_name || "مرحباً";
      }

      show($("loginScreen"), false);
      show($("app"), true);

      await loadApplication();

    } catch (error) {
      console.error("Session restoration error:", error);

      await supabaseClient.auth.signOut();

      currentUser = null;
      currentProfile = null;

      show($("app"), false);
      show($("loginScreen"), true);
    }
  }

  async function logout() {
    try {
      const { error } = await supabaseClient.auth.signOut();
      if (error) throw error;

      currentUser = null;
      currentProfile = null;

      workers = [];
      allWorkers = [];
      sites = [];
      assignments = [];
      assignmentRows = [];
      attendanceRows = [];

      show($("app"), false);
      show($("loginScreen"), true);

      if ($("loginForm")) {
        $("loginForm").reset();
      }

      message("loginMessage", "");

    } catch (error) {
      showError("تعذر تسجيل الخروج", error);
    }
  }

  // =====================================
  // 3. LOAD DATABASE
  // =====================================

  async function loadWorkers() {
    const { data, error } = await supabaseClient
      .from("workers")
      .select("*")
      .order("name");

    if (error) throw error;

    allWorkers = data || [];

    workers = allWorkers.filter(
      worker => worker.is_active === true
    );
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

    return data || [];
  }

  async function loadApplication() {
    try {
      if ($("assignmentDate")) {
        $("assignmentDate").value = today();
      }

      if ($("attendanceDate")) {
        $("attendanceDate").value = today();
      }

      if ($("reportMonth")) {
        $("reportMonth").value = currentMonth();
      }

      await Promise.all([
        loadWorkers(),
        loadSites()
      ]);

      assignments = await loadAssignments(today());
      assignmentRows = [...assignments];
      attendanceRows = [...assignments];

      renderWorkers();
      renderDashboard();
      renderSites();
      renderAssignments();
      renderAttendance();

      fillWorkerOptions();
      fillSiteOptions();

      if ($("connectionStatus")) {
        $("connectionStatus").textContent =
          "متصل بقاعدة البيانات السحابية";
      }

    } catch (error) {
      console.error("Application loading error:", error);

      if ($("connectionStatus")) {
        $("connectionStatus").textContent =
          "خطأ في الاتصال: " + error.message;
      }

      alert("تعذر تحميل البيانات: " + error.message);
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

    const duplicate = allWorkers.find(
      w => w.name.trim().toLowerCase() === name.toLowerCase()
    );

    if (duplicate) {
      message(
        "workerMessage",
        "هذا الاسم موجود مسبقاً، حتى لو كان العامل مؤرشفاً",
        true
      );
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

  async function archiveWorker(id) {
    const worker = allWorkers.find(
      w => String(w.id) === String(id)
    );

    if (!worker) return;

    if (!confirm("هل تريد أرشفة العامل " + worker.name + "؟")) {
      return;
    }

    try {
      const { error } = await supabaseClient
        .from("workers")
        .update({
          is_active: false,
          archived_at: new Date().toISOString()
        })
        .eq("id", id);

      if (error) throw error;

      await loadWorkers();

      fillWorkerOptions();
      renderWorkers();
      renderDashboard();

      message("workerMessage", "تمت أرشفة العامل");

    } catch (error) {
      showError("تعذرت أرشفة العامل", error);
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
              <th>إجراء</th>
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
                <td>
                  <button class="danger"
                    data-archive="${escapeHTML(w.id)}">
                    أرشفة
                  </button>
                </td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    `;

    container.querySelectorAll("[data-archive]").forEach(button => {
      button.addEventListener("click", () => {
        archiveWorker(button.dataset.archive);
      });
    });
  }

  // =====================================
  // 5. SELECT MENUS
  // =====================================

  function fillWorkerOptions() {
    const select = $("assignmentWorker");
    if (!select) return;

    const previous = select.value;

    select.innerHTML =
      '<option value="">اختر العامل</option>' +
      workers.map(w => `
        <option value="${escapeHTML(w.id)}">
          ${escapeHTML(w.name)}
        </option>
      `).join("");

    if (workers.some(w => String(w.id) === previous)) {
      select.value = previous;
    }
  }

  function fillSiteOptions() {
    const select = $("assignmentSite");
    if (!select) return;

    const previous = select.value;

    select.innerHTML =
      '<option value="">اختر الموقع</option>' +
      sites.map(s => `
        <option value="${escapeHTML(s.id)}">
          ${escapeHTML(getSiteName(s))}
        </option>
      `).join("");

    if (sites.some(s => String(s.id) === previous)) {
      select.value = previous;
    }
  }

  // =====================================
  // 6. ASSIGNMENTS
  // =====================================

  function prepareAssignmentInterface() {
    const container = $("assignmentsContent");
    if (!container) return;

    container.innerHTML = `
      <div class="panel">
        <h3>إضافة عامل إلى التوزيعة</h3>

        <form id="assignmentForm">
          <label for="assignmentWorker">العامل</label>
          <select id="assignmentWorker" required>
            <option value="">اختر العامل</option>
          </select>

          <label for="assignmentSite">موقع العمل</label>
          <select id="assignmentSite" required>
            <option value="">اختر الموقع</option>
          </select>

          <button type="submit">إضافة للتوزيعة</button>
        </form>
      </div>

      <div id="assignmentMessage" role="alert"></div>
      <div id="assignmentsList"></div>
    `;

    $("assignmentForm").addEventListener("submit", addAssignment);

    fillWorkerOptions();
    fillSiteOptions();
  }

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
      const { data: existing, error: findError } =
        await supabaseClient
          .from("assignments")
          .select("id")
          .eq("worker_id", workerId)
          .eq("work_date", date)
          .maybeSingle();

      if (findError) throw findError;

      if (existing) {
        const { error } = await supabaseClient
          .from("assignments")
          .update({ site_id: siteId })
          .eq("id", existing.id);

        if (error) throw error;

        message(
          "assignmentMessage",
          "العامل موجود في توزيعة هذا اليوم، تم تحديث موقعه دون تصفير حضوره"
        );

      } else {
        const { error } = await supabaseClient
          .from("assignments")
          .insert({
            worker_id: workerId,
            site_id: siteId,
            work_date: date,
            status: "planned",
            actual_hours: 0,
            hourly_rate: 35,
            attendance_confirmed_at: null,
            created_by: currentUser.id
          });

        if (error) throw error;

        message("assignmentMessage", "تمت إضافة العامل للتوزيعة");
      }

      assignmentRows = await loadAssignments(date);
      renderAssignments();

      if (date === today()) {
        assignments = assignmentRows;
        attendanceRows = [...assignmentRows];

        renderDashboard();
        renderSites();
        renderAttendance();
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

      const date = $("assignmentDate").value || today();

      assignmentRows = await loadAssignments(date);
      renderAssignments();

      if (date === today()) {
        assignments = assignmentRows;
        renderDashboard();
        renderSites();
      }

    } catch (error) {
      showError("تعذر نقل العامل", error);
    }
  }

  function renderAssignments() {
    const container = $("assignmentsList");
    if (!container) return;

    if (!assignmentRows.length) {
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
            ${assignmentRows.map(a => `
              <tr>
                <td>${escapeHTML(workerName(a.worker_id))}</td>
                <td>${escapeHTML(siteName(a.site_id))}</td>
                <td>${escapeHTML(statusName(a.status))}</td>
                <td>
                  <select data-move="${escapeHTML(a.id)}">
                    ${sites.map(s => `
                      <option value="${escapeHTML(s.id)}"
                        ${String(s.id) === String(a.site_id) ? "selected" : ""}>
                        ${escapeHTML(getSiteName(s))}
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
        changeAssignmentSite(select.dataset.move, select.value);
      });
    });
  }

  // =====================================
  // 7. ATTENDANCE
  // =====================================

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

      attendanceRows = await loadAssignments(date);
      renderAttendance();

      if (date === today()) {
        assignments = attendanceRows;
        renderDashboard();
        renderSites();
      }

    } catch (error) {
      showError("تعذر تسجيل الحضور", error);
    }
  }

  function renderAttendance() {
    const container = $("attendanceContent");
    if (!container) return;

    if (!attendanceRows.length) {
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
            ${attendanceRows.map(a => `
              <tr>
                <td>${escapeHTML(workerName(a.worker_id))}</td>
                <td>${escapeHTML(siteName(a.site_id))}</td>
                <td>${escapeHTML(statusName(a.status))}</td>
                <td>${formatHours(a.actual_hours)}</td>
                <td>
                  <button data-present="${escapeHTML(a.id)}"
                    ${a.status === "present" ? "disabled" : ""}>
                    حاضر
                  </button>

                  <button class="danger"
                    data-absent="${escapeHTML(a.id)}"
                    ${a.status === "absent" ? "disabled" : ""}>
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
      button.addEventListener("click", () => {
        setAttendance(button.dataset.present, "present");
      });
    });

    container.querySelectorAll("[data-absent]").forEach(button => {
      button.addEventListener("click", () => {
        setAttendance(button.dataset.absent, "absent");
      });
    });
  }

  // =====================================
  // 8. DASHBOARD
  // =====================================

  function renderDashboard() {
    const present = assignments.filter(a => a.status === "present");
    const absent = assignments.filter(a => a.status === "absent");

    const hours = assignments.reduce(
      (sum, a) => sum + Number(a.actual_hours || 0),
      0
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

    const container = $("dashboardContent");

    if (container) {
      container.innerHTML = `
        <div class="panel">
          <h3>ملخص اليوم: ${escapeHTML(formatDate(today()))}</h3>
          <p>إجمالي العمال النشطين: ${workers.length}</p>
          <p>العمال في التوزيعة: ${assignments.length}</p>
          <p>الحاضرون: ${present.length}</p>
          <p>الغائبون: ${absent.length}</p>
          <p>مجموع الساعات: ${formatHours(hours)}</p>
        </div>
      `;
    }
  }

  // =====================================
  // 9. SITES
  // =====================================

  function renderSites() {
    const container = $("sitesList");
    if (!container) return;

    if (!sites.length) {
      container.innerHTML =
        '<p class="empty">لا توجد مواقع مسجلة</p>';
      return;
    }

    container.innerHTML = sites.map(site => {
      const siteAssignments = assignments.filter(
        a => String(a.site_id) === String(site.id)
      );

      const presentCount = siteAssignments.filter(
        a => a.status === "present"
      ).length;

      return `
        <div class="panel">
          <h3>${escapeHTML(getSiteName(site))}</h3>
          <p>عدد العمال: ${siteAssignments.length}</p>
          <p>الحاضرون: ${presentCount}</p>
        </div>
      `;
    }).join("");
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

    const [year, monthNumber] = month.split("-").map(Number);
    const start = month + "-01";
    const nextMonth = new Date(year, monthNumber, 1);

    const end = [
      nextMonth.getFullYear(),
      String(nextMonth.getMonth() + 1).padStart(2, "0"),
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
          totals[a.worker_id].hours +=
            Number(a.actual_hours || 0);
          totals[a.worker_id].days += 1;
        }

        if (a.status === "absent") {
          totals[a.worker_id].absences += 1;
        }
      });

      const container = $("reportContent");
      if (!container) return;

      const ids = Object.keys(totals);

      if (!ids.length) {
        container.innerHTML =
          '<p class="empty">لا توجد بيانات لهذا الشهر</p>';
        currentReport = [];
        return;
      }

      currentReport = ids.map(id => ({
        name: workerName(id),
        days: totals[id].days,
        absences: totals[id].absences,
        hours: totals[id].hours
      }));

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
              ${currentReport.map(row => `
                <tr>
                  <td>${escapeHTML(row.name)}</td>
                  <td>${row.days}</td>
                  <td>${row.absences}</td>
                  <td>${formatHours(row.hours)}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      `;

    } catch (error) {
      showError("تعذر تحميل التقرير", error);
    }
  }

  // =====================================
  // 11. EXPORT CSV
  // =====================================

  function exportReport() {
    if (!currentReport.length) {
      alert("حمّل التقرير أولاً");
      return;
    }

    const content = [
      ["العامل", "أيام الحضور", "أيام الغياب", "الساعات"],
      ...currentReport.map(row => [
        row.name,
        row.days,
        row.absences,
        row.hours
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

    document.body.appendChild(link);
    link.click();
    link.remove();

    URL.revokeObjectURL(url);
  }

  // =====================================
  // 12. NAVIGATION
  // =====================================

  function setupNavigation() {
    document.querySelectorAll("[data-page]").forEach(button => {
      button.addEventListener("click", () => {
        const page = button.dataset.page;

        document.querySelectorAll("main .page").forEach(section => {
          section.classList.add("hidden");
        });

        const target = $(page + "Page");

        if (target) {
          target.classList.remove("hidden");
        }

        document.querySelectorAll("[data-page]").forEach(nav => {
          nav.classList.remove("active");
        });

        button.classList.add("active");

        if (page === "assignments") {
          fillWorkerOptions();
          fillSiteOptions();
        }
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

    $("attendanceDate")?.addEventListener("change", async () => {
      const date = $("attendanceDate").value || today();

      try {
        attendanceRows = await loadAssignments(date);
        renderAttendance();

        if (date === today()) {
          assignments = attendanceRows;
          renderDashboard();
          renderSites();
        }
      } catch (error) {
        showError("تعذر تحميل الحضور", error);
      }
    });

    $("assignmentDate")?.addEventListener("change", async () => {
      const date = $("assignmentDate").value || today();

      try {
        assignmentRows = await loadAssignments(date);
        renderAssignments();

        if (date === today()) {
          assignments = assignmentRows;
          renderDashboard();
          renderSites();
        }
      } catch (error) {
        showError("تعذر تحميل التوزيعة", error);
      }
    });

    $("loadReport")?.addEventListener("click", loadReport);

    $("exportReport")?.addEventListener("click", exportReport);
  }

  // =====================================
  // 14. INITIALIZE
  // =====================================

  async function initializeApp() {
    if (typeof supabaseClient === "undefined") {
      console.error("Supabase client is missing");

      message(
        "loginMessage",
        "تعذر الاتصال بقاعدة البيانات",
        true
      );

      return;
    }

    prepareAssignmentInterface();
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

    if ($("reportMonth")) {
      $("reportMonth").value = currentMonth();
    }

    console.log("Worker Manager initialized successfully");

    await restoreSession();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initializeApp);
  } else {
    initializeApp();
  }

})();