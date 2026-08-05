"use strict";

// ---------- Constants and application state ----------
const STORAGE_KEY = "myTodo.tasks.v1";
const INITIALIZED_KEY = "myTodo.initialized.v1";
const THEME_KEY = "myTodo.theme.v1";

const CATEGORIES = ["宿題", "提出物", "テスト", "学校", "部活", "個人", "その他"];
const PRIORITIES = {
  high: { label: "優先度 高", rank: 3 },
  medium: { label: "優先度 中", rank: 2 },
  low: { label: "優先度 低", rank: 1 }
};
const REPEATS = {
  none: "なし",
  daily: "毎日",
  weekly: "毎週",
  monthly: "毎月"
};
const FILTER_TITLES = {
  all: ["TASKS", "すべてのToDo"],
  today: ["TODAY", "今日のToDo"],
  tomorrow: ["TOMORROW", "明日のToDo"],
  week: ["THIS WEEK", "今週のToDo"],
  overdue: ["OVERDUE", "期限切れのToDo"],
  incomplete: ["OPEN TASKS", "未完了のToDo"],
  completed: ["COMPLETED", "完了済みのToDo"]
};

const state = {
  tasks: [],
  filter: "all",
  category: "all",
  priority: "all",
  sort: "due-asc",
  search: "",
  activeView: "tasks",
  theme: "system",
  pendingConfirmAction: null,
  storageError: false,
  toastTimer: null
};

const elements = {};

document.addEventListener("DOMContentLoaded", initializeApp);

function initializeApp() {
  cacheElements();
  loadTheme();
  state.tasks = loadTasks();
  bindEvents();
  updateTodayLabel();
  updateTimeInputState();
  updateConnectionStatus();
  renderApp();
  registerServiceWorker();

  if (state.storageError) {
    showToast("保存データを読み込めなかったため、安全な状態で起動しました");
  }

  // Keep time-sensitive labels accurate while the app remains open.
  window.setInterval(renderApp, 60 * 1000);
}

function cacheElements() {
  const ids = [
    "today-label", "header-theme-button", "header-theme-icon", "tasks-view", "settings-view",
    "view-kicker", "view-title", "result-count", "search-input", "clear-search-button",
    "category-filter", "priority-filter", "sort-select", "task-list", "empty-state",
    "empty-title", "empty-description", "empty-add-button", "add-button", "storage-summary",
    "completed-delete-summary", "export-button", "import-button", "import-file-input",
    "delete-completed-button", "delete-all-button", "offline-status", "task-dialog",
    "task-form", "task-id", "dialog-title", "cancel-task-button", "title-input", "title-error",
    "details-input", "due-date-input", "due-time-input", "time-field-hint", "category-input",
    "priority-input", "repeat-input", "confirm-dialog", "confirm-title", "confirm-message",
    "confirm-action-button", "strong-confirm-dialog", "strong-confirm-form", "strong-confirm-input",
    "strong-confirm-error", "cancel-strong-confirm", "toast", "toast-message", "toast-action",
    "task-card-template", "stat-incomplete", "stat-today", "stat-overdue", "stat-completed"
  ];
  ids.forEach((id) => { elements[toCamelCase(id)] = document.getElementById(id); });
}

function toCamelCase(value) {
  return value.replace(/-([a-z])/g, (_, character) => character.toUpperCase());
}

function bindEvents() {
  elements.addButton.addEventListener("click", () => openTaskDialog());
  elements.emptyAddButton.addEventListener("click", () => openTaskDialog());
  elements.cancelTaskButton.addEventListener("click", closeTaskDialog);
  elements.taskForm.addEventListener("submit", saveTaskFromForm);
  elements.taskDialog.addEventListener("close", resetTaskForm);
  elements.taskDialog.addEventListener("click", handleDialogBackdropClick);
  elements.dueDateInput.addEventListener("change", updateTimeInputState);
  elements.titleInput.addEventListener("input", clearTitleError);

  document.querySelectorAll("[data-filter]").forEach((button) => {
    button.addEventListener("click", () => setFilter(button.dataset.filter));
  });
  document.querySelectorAll("[data-stat-filter]").forEach((button) => {
    button.addEventListener("click", () => setFilter(button.dataset.statFilter));
  });
  document.querySelectorAll("[data-nav]").forEach((button) => {
    button.addEventListener("click", () => navigateTo(button.dataset.nav));
  });

  elements.searchInput.addEventListener("input", () => {
    state.search = elements.searchInput.value.trim();
    elements.clearSearchButton.hidden = !elements.searchInput.value;
    renderTasks();
  });
  elements.clearSearchButton.addEventListener("click", () => {
    elements.searchInput.value = "";
    state.search = "";
    elements.clearSearchButton.hidden = true;
    elements.searchInput.focus();
    renderTasks();
  });
  elements.categoryFilter.addEventListener("change", () => {
    state.category = elements.categoryFilter.value;
    renderTasks();
  });
  elements.priorityFilter.addEventListener("change", () => {
    state.priority = elements.priorityFilter.value;
    renderTasks();
  });
  elements.sortSelect.addEventListener("change", () => {
    state.sort = elements.sortSelect.value;
    renderTasks();
  });

  elements.headerThemeButton.addEventListener("click", toggleThemeQuickly);
  document.querySelectorAll("[data-theme-choice]").forEach((button) => {
    button.addEventListener("click", () => setTheme(button.dataset.themeChoice));
  });

  elements.exportButton.addEventListener("click", exportTasks);
  elements.importButton.addEventListener("click", () => elements.importFileInput.click());
  elements.importFileInput.addEventListener("change", importTasksFromFile);
  elements.deleteCompletedButton.addEventListener("click", confirmDeleteCompleted);
  elements.deleteAllButton.addEventListener("click", openStrongConfirmDialog);
  elements.cancelStrongConfirm.addEventListener("click", () => elements.strongConfirmDialog.close());
  elements.strongConfirmForm.addEventListener("submit", deleteAllTasks);
  elements.strongConfirmInput.addEventListener("input", () => { elements.strongConfirmError.textContent = ""; });

  elements.confirmDialog.addEventListener("close", handleConfirmDialogClose);
  elements.confirmDialog.addEventListener("click", handleDialogBackdropClick);
  elements.strongConfirmDialog.addEventListener("click", handleDialogBackdropClick);
  document.addEventListener("click", closeOpenTaskMenus);
  document.addEventListener("keydown", handleGlobalKeydown);
  window.addEventListener("online", updateConnectionStatus);
  window.addEventListener("offline", updateConnectionStatus);

  const colorScheme = window.matchMedia("(prefers-color-scheme: dark)");
  colorScheme.addEventListener?.("change", () => {
    if (state.theme === "system") applyTheme();
  });
}

// ---------- Persistence and validation ----------
function loadTasks() {
  const raw = safeStorageGet(STORAGE_KEY);

  if (raw === null) {
    if (safeStorageGet(INITIALIZED_KEY) !== "true") {
      const sample = createSampleTask();
      safeStorageSet(INITIALIZED_KEY, "true");
      persistTasks([sample]);
      return [sample];
    }
    return [];
  }

  try {
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : parsed?.todos;
    if (!Array.isArray(list)) throw new Error("ToDo list is not an array");

    const uniqueIds = new Set();
    return list.reduce((validTasks, item) => {
      const normalized = normalizeTask(item);
      if (normalized && !uniqueIds.has(normalized.id)) {
        uniqueIds.add(normalized.id);
        validTasks.push(normalized);
      }
      return validTasks;
    }, []);
  } catch (error) {
    console.warn("保存されたToDoデータを読み込めませんでした。", error);
    state.storageError = true;
    return [];
  }
}

function persistTasks(tasks = state.tasks) {
  const payload = { version: 1, todos: tasks };
  const success = safeStorageSet(STORAGE_KEY, JSON.stringify(payload));
  safeStorageSet(INITIALIZED_KEY, "true");
  if (!success) showToast("端末への保存に失敗しました。空き容量を確認してください");
  return success;
}

function safeStorageGet(key) {
  try {
    return window.localStorage.getItem(key);
  } catch (error) {
    console.warn("localStorageを読み込めませんでした。", error);
    state.storageError = true;
    return null;
  }
}

function safeStorageSet(key, value) {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch (error) {
    console.warn("localStorageに保存できませんでした。", error);
    return false;
  }
}

function normalizeTask(item, strict = false) {
  if (!item || typeof item !== "object" || typeof item.title !== "string" || !item.title.trim()) return null;

  const dueDate = isValidDateString(item.dueDate) ? item.dueDate : "";
  const dueTime = dueDate && isValidTimeString(item.dueTime) ? item.dueTime : "";
  const categoryIsValid = CATEGORIES.includes(item.category);
  const priorityIsValid = Object.hasOwn(PRIORITIES, item.priority);
  const repeatIsValid = Object.hasOwn(REPEATS, item.repeat);

  if (strict && (
    (item.dueDate && !dueDate) ||
    (item.dueTime && !dueTime) ||
    (item.category && !categoryIsValid) ||
    (item.priority && !priorityIsValid) ||
    (item.repeat && !repeatIsValid)
  )) return null;

  const now = new Date().toISOString();
  const completed = item.completed === true;
  return {
    id: typeof item.id === "string" && item.id ? item.id : createId(),
    title: item.title.trim().slice(0, 120),
    details: typeof item.details === "string" ? item.details.slice(0, 2000) : "",
    category: categoryIsValid ? item.category : "その他",
    priority: priorityIsValid ? item.priority : "medium",
    dueDate,
    dueTime,
    repeat: repeatIsValid ? item.repeat : "none",
    completed,
    createdAt: isValidIsoDate(item.createdAt) ? item.createdAt : now,
    updatedAt: isValidIsoDate(item.updatedAt) ? item.updatedAt : now,
    completedAt: completed && isValidIsoDate(item.completedAt) ? item.completedAt : (completed ? now : null),
    nextTodoId: typeof item.nextTodoId === "string" ? item.nextTodoId : null,
    sourceTodoId: typeof item.sourceTodoId === "string" ? item.sourceTodoId : null,
    seriesId: typeof item.seriesId === "string" ? item.seriesId : null
  };
}

function createSampleTask() {
  const now = new Date();
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 12);
  const timestamp = now.toISOString();
  return {
    id: createId(),
    title: "数学のワークを提出する",
    details: "最初のサンプルです。チェック、編集、削除を試してみましょう。",
    category: "提出物",
    priority: "high",
    dueDate: toLocalDateString(tomorrow),
    dueTime: "",
    repeat: "none",
    completed: false,
    createdAt: timestamp,
    updatedAt: timestamp,
    completedAt: null,
    nextTodoId: null,
    sourceTodoId: null,
    seriesId: null
  };
}

// ---------- Rendering ----------
function renderApp() {
  renderStats();
  renderTasks();
  renderSettingsSummary();
  updateThemeControls();
}

function renderStats() {
  const today = toLocalDateString(new Date());
  const incomplete = state.tasks.filter((task) => !task.completed).length;
  const dueToday = state.tasks.filter((task) => !task.completed && task.dueDate === today).length;
  const overdue = state.tasks.filter(isTaskOverdue).length;
  const completed = state.tasks.filter((task) => task.completed).length;

  elements.statIncomplete.textContent = String(incomplete);
  elements.statToday.textContent = String(dueToday);
  elements.statOverdue.textContent = String(overdue);
  elements.statCompleted.textContent = String(completed);
}

function renderTasks() {
  if (state.activeView !== "tasks") return;

  const visibleTasks = sortTasks(state.tasks.filter(taskMatchesFilters));
  const [kicker, title] = FILTER_TITLES[state.filter] || FILTER_TITLES.all;
  elements.viewKicker.textContent = kicker;
  elements.viewTitle.textContent = title;
  elements.resultCount.textContent = `${visibleTasks.length}件`;
  elements.taskList.replaceChildren();

  visibleTasks.forEach((task) => elements.taskList.append(createTaskCard(task)));

  const isEmpty = visibleTasks.length === 0;
  elements.emptyState.hidden = !isEmpty;
  elements.taskList.hidden = isEmpty;
  if (isEmpty) updateEmptyState();

  document.querySelectorAll("[data-filter]").forEach((button) => {
    const active = button.dataset.filter === state.filter;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  });
}

function createTaskCard(task) {
  const card = elements.taskCardTemplate.content.firstElementChild.cloneNode(true);
  const due = getDuePresentation(task);
  card.dataset.id = task.id;
  card.dataset.priority = task.priority;
  card.dataset.dueState = due.state;
  card.classList.toggle("is-completed", task.completed);

  const completeButton = card.querySelector(".complete-button");
  const categoryBadge = card.querySelector(".category-badge");
  const priorityBadge = card.querySelector(".priority-badge");
  const repeatBadge = card.querySelector(".repeat-badge");
  const title = card.querySelector(".task-title");
  const details = card.querySelector(".task-details");
  const dueStatus = card.querySelector(".due-status");
  const moreButton = card.querySelector(".more-button");
  const menu = card.querySelector(".task-menu");

  completeButton.setAttribute("aria-label", task.completed ? `${task.title}を未完了に戻す` : `${task.title}を完了にする`);
  completeButton.setAttribute("aria-pressed", String(task.completed));
  completeButton.addEventListener("click", () => toggleTaskCompletion(task.id));

  categoryBadge.textContent = task.category;
  categoryBadge.dataset.category = task.category;
  priorityBadge.textContent = PRIORITIES[task.priority].label;
  priorityBadge.dataset.priority = task.priority;
  if (task.repeat !== "none") {
    repeatBadge.hidden = false;
    repeatBadge.textContent = `↻ ${REPEATS[task.repeat]}`;
  }
  title.textContent = task.title;
  if (task.details) {
    details.hidden = false;
    details.textContent = task.details;
  }
  dueStatus.textContent = due.text;

  moreButton.addEventListener("click", (event) => {
    event.stopPropagation();
    const willOpen = menu.hidden;
    closeOpenTaskMenus();
    menu.hidden = !willOpen;
    moreButton.setAttribute("aria-expanded", String(willOpen));
  });
  menu.addEventListener("click", (event) => event.stopPropagation());
  menu.querySelector('[data-action="edit"]').addEventListener("click", () => openTaskDialog(task));
  menu.querySelector('[data-action="delete"]').addEventListener("click", () => confirmDeleteTask(task));

  enableSwipeActions(card, task.id);
  return card;
}

function updateEmptyState() {
  const hasAnyTasks = state.tasks.length > 0;
  const hasActiveFilters = state.search || state.filter !== "all" || state.category !== "all" || state.priority !== "all";

  if (hasAnyTasks && hasActiveFilters) {
    elements.emptyTitle.textContent = "条件に合うToDoがありません";
    elements.emptyDescription.textContent = "検索語や絞り込み条件を変えてみてください。";
    elements.emptyAddButton.hidden = true;
  } else {
    elements.emptyTitle.textContent = "ToDoはありません";
    elements.emptyDescription.textContent = "右下の＋ボタンから新しいToDoを追加できます。";
    elements.emptyAddButton.hidden = false;
  }
}

function renderSettingsSummary() {
  const completedCount = state.tasks.filter((task) => task.completed).length;
  const byteSize = new Blob([JSON.stringify(state.tasks)]).size;
  elements.storageSummary.textContent = `保存済み ${state.tasks.length}件・約${formatBytes(byteSize)}`;
  elements.completedDeleteSummary.textContent = `対象 ${completedCount}件`;
  elements.deleteCompletedButton.disabled = completedCount === 0;
  elements.exportButton.disabled = state.tasks.length === 0;
}

function taskMatchesFilters(task) {
  const query = state.search.toLocaleLowerCase("ja");
  if (query && !`${task.title}\n${task.details}`.toLocaleLowerCase("ja").includes(query)) return false;
  if (state.category !== "all" && task.category !== state.category) return false;
  if (state.priority !== "all" && task.priority !== state.priority) return false;

  const today = toLocalDateString(new Date());
  const tomorrowDate = new Date();
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const tomorrow = toLocalDateString(tomorrowDate);

  switch (state.filter) {
    case "today": return task.dueDate === today;
    case "tomorrow": return task.dueDate === tomorrow;
    case "week": return taskIsDueThisWeek(task);
    case "overdue": return isTaskOverdue(task);
    case "incomplete": return !task.completed;
    case "completed": return task.completed;
    default: return true;
  }
}

function sortTasks(tasks) {
  return [...tasks].sort((first, second) => {
    const firstDue = getDueTimestamp(first);
    const secondDue = getDueTimestamp(second);
    const firstHasDue = Number.isFinite(firstDue);
    const secondHasDue = Number.isFinite(secondDue);

    if (firstHasDue !== secondHasDue) return firstHasDue ? -1 : 1;

    switch (state.sort) {
      case "due-desc":
        if (firstHasDue && firstDue !== secondDue) return secondDue - firstDue;
        break;
      case "priority": {
        const priorityDifference = PRIORITIES[second.priority].rank - PRIORITIES[first.priority].rank;
        if (priorityDifference) return priorityDifference;
        if (firstHasDue && firstDue !== secondDue) return firstDue - secondDue;
        break;
      }
      case "created-desc": return new Date(second.createdAt) - new Date(first.createdAt);
      case "created-asc": return new Date(first.createdAt) - new Date(second.createdAt);
      default:
        if (firstHasDue && firstDue !== secondDue) return firstDue - secondDue;
    }
    return new Date(second.createdAt) - new Date(first.createdAt);
  });
}

// ---------- Task form and actions ----------
function openTaskDialog(task = null) {
  resetTaskForm();
  if (task) {
    elements.dialogTitle.textContent = "ToDoを編集";
    elements.taskId.value = task.id;
    elements.titleInput.value = task.title;
    elements.detailsInput.value = task.details;
    elements.dueDateInput.value = task.dueDate;
    elements.dueTimeInput.value = task.dueTime;
    elements.categoryInput.value = task.category;
    elements.priorityInput.value = task.priority;
    elements.repeatInput.value = task.repeat;
  } else {
    elements.dialogTitle.textContent = "ToDoを追加";
  }
  updateTimeInputState();
  elements.taskDialog.showModal();
  window.setTimeout(() => elements.titleInput.focus(), 50);
}

function closeTaskDialog() {
  if (elements.taskDialog.open) elements.taskDialog.close();
}

function resetTaskForm() {
  elements.taskForm.reset();
  elements.taskId.value = "";
  elements.categoryInput.value = "宿題";
  elements.priorityInput.value = "medium";
  elements.repeatInput.value = "none";
  clearTitleError();
  updateTimeInputState();
}

function saveTaskFromForm(event) {
  event.preventDefault();
  const title = elements.titleInput.value.trim();
  if (!title) {
    elements.titleError.textContent = "タイトルを入力してください。";
    elements.titleInput.setAttribute("aria-invalid", "true");
    elements.titleInput.focus();
    return;
  }

  const now = new Date().toISOString();
  const existingId = elements.taskId.value;
  const existingTask = state.tasks.find((task) => task.id === existingId);
  const taskValues = {
    title: title.slice(0, 120),
    details: elements.detailsInput.value.trim().slice(0, 2000),
    category: elements.categoryInput.value,
    priority: elements.priorityInput.value,
    dueDate: elements.dueDateInput.value,
    dueTime: elements.dueDateInput.value ? elements.dueTimeInput.value : "",
    repeat: elements.repeatInput.value,
    updatedAt: now
  };

  if (existingTask) {
    Object.assign(existingTask, taskValues);
    showToast("ToDoを更新しました");
  } else {
    state.tasks.push({
      id: createId(),
      ...taskValues,
      completed: false,
      createdAt: now,
      completedAt: null,
      nextTodoId: null,
      sourceTodoId: null,
      seriesId: null
    });
    showToast("ToDoを追加しました");
  }

  persistTasks();
  closeTaskDialog();
  renderApp();
}

function clearTitleError() {
  elements.titleError.textContent = "";
  elements.titleInput.removeAttribute("aria-invalid");
}

function updateTimeInputState() {
  const hasDate = Boolean(elements.dueDateInput?.value);
  if (elements.dueTimeInput) {
    elements.dueTimeInput.disabled = !hasDate;
    if (!hasDate) elements.dueTimeInput.value = "";
  }
  if (elements.timeFieldHint) elements.timeFieldHint.hidden = hasDate;
}

function toggleTaskCompletion(taskId) {
  const task = state.tasks.find((item) => item.id === taskId);
  if (!task) return;

  task.completed = !task.completed;
  task.completedAt = task.completed ? new Date().toISOString() : null;
  task.updatedAt = new Date().toISOString();

  let createdNext = false;
  if (task.completed && task.repeat !== "none") {
    const existingNext = task.nextTodoId && state.tasks.some((item) => item.id === task.nextTodoId);
    if (!existingNext) {
      state.tasks.push(createNextOccurrence(task));
      createdNext = true;
    }
  }

  persistTasks();
  renderApp();
  showToast(createdNext ? "完了しました。次回分を作成しました" : (task.completed ? "完了しました" : "未完了に戻しました"));
}

function createNextOccurrence(task) {
  const baseDate = task.dueDate ? parseLocalDate(task.dueDate) : startOfLocalDay(new Date());
  let nextDate;
  if (task.repeat === "daily") nextDate = addDays(baseDate, 1);
  else if (task.repeat === "weekly") nextDate = addDays(baseDate, 7);
  else nextDate = addOneMonthClamped(baseDate);

  const newId = createId();
  const now = new Date().toISOString();
  const seriesId = task.seriesId || task.id;
  task.seriesId = seriesId;
  task.nextTodoId = newId;
  task.updatedAt = now;

  return {
    id: newId,
    title: task.title,
    details: task.details,
    category: task.category,
    priority: task.priority,
    dueDate: toLocalDateString(nextDate),
    dueTime: task.dueTime,
    repeat: task.repeat,
    completed: false,
    createdAt: now,
    updatedAt: now,
    completedAt: null,
    nextTodoId: null,
    sourceTodoId: task.id,
    seriesId
  };
}

function confirmDeleteTask(task) {
  openConfirmDialog({
    title: "このToDoを削除しますか？",
    message: `「${truncateForMessage(task.title, 35)}」を削除します。数秒間は元に戻せます。`,
    actionLabel: "削除する",
    action: () => deleteTasks([task.id], "ToDoを削除しました")
  });
}

function confirmDeleteCompleted() {
  const ids = state.tasks.filter((task) => task.completed).map((task) => task.id);
  if (!ids.length) return;
  openConfirmDialog({
    title: "完了済みを削除しますか？",
    message: `完了済みのToDo ${ids.length}件を一括削除します。`,
    actionLabel: `${ids.length}件を削除`,
    action: () => deleteTasks(ids, `完了済み ${ids.length}件を削除しました`)
  });
}

function deleteTasks(ids, message) {
  const idSet = new Set(ids);
  const deletedTasks = state.tasks.filter((task) => idSet.has(task.id));
  if (!deletedTasks.length) return;

  state.tasks = state.tasks.filter((task) => !idSet.has(task.id));
  persistTasks();
  renderApp();
  showToast(message, "元に戻す", () => {
    const currentIds = new Set(state.tasks.map((task) => task.id));
    deletedTasks.forEach((task) => { if (!currentIds.has(task.id)) state.tasks.push(task); });
    persistTasks();
    renderApp();
    showToast("削除を元に戻しました");
  });
}

function openConfirmDialog({ title, message, actionLabel, action }) {
  state.pendingConfirmAction = action;
  elements.confirmTitle.textContent = title;
  elements.confirmMessage.textContent = message;
  elements.confirmActionButton.textContent = actionLabel;
  elements.confirmDialog.returnValue = "";
  elements.confirmDialog.showModal();
}

function handleConfirmDialogClose() {
  const action = state.pendingConfirmAction;
  state.pendingConfirmAction = null;
  if (elements.confirmDialog.returnValue === "confirm" && typeof action === "function") action();
}

function openStrongConfirmDialog() {
  if (!state.tasks.length) {
    showToast("削除するデータがありません");
    return;
  }
  elements.strongConfirmInput.value = "";
  elements.strongConfirmError.textContent = "";
  elements.strongConfirmDialog.showModal();
  window.setTimeout(() => elements.strongConfirmInput.focus(), 50);
}

function deleteAllTasks(event) {
  event.preventDefault();
  if (elements.strongConfirmInput.value.trim() !== "削除") {
    elements.strongConfirmError.textContent = "「削除」と入力してください。";
    elements.strongConfirmInput.focus();
    return;
  }

  const deletedTasks = [...state.tasks];
  state.tasks = [];
  persistTasks();
  elements.strongConfirmDialog.close();
  navigateTo("list");
  renderApp();
  showToast("全データを削除しました", "元に戻す", () => {
    state.tasks = deletedTasks;
    persistTasks();
    renderApp();
    showToast("全データを復元しました");
  });
}

// ---------- Search, filters and navigation ----------
function setFilter(filter) {
  if (!Object.hasOwn(FILTER_TITLES, filter)) return;
  state.filter = filter;
  state.activeView = "tasks";
  elements.tasksView.hidden = false;
  elements.settingsView.hidden = true;
  elements.addButton.hidden = false;
  updateNavigation(filter === "today" ? "today" : filter === "completed" ? "completed" : "list");
  renderTasks();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function navigateTo(destination) {
  if (destination === "settings") {
    state.activeView = "settings";
    elements.tasksView.hidden = true;
    elements.settingsView.hidden = false;
    elements.addButton.hidden = true;
    updateNavigation("settings");
    renderSettingsSummary();
  } else {
    setFilter(destination === "today" ? "today" : destination === "completed" ? "completed" : "all");
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function updateNavigation(active) {
  document.querySelectorAll("[data-nav]").forEach((button) => {
    const isActive = button.dataset.nav === active;
    button.classList.toggle("is-active", isActive);
    if (isActive) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
}

// ---------- Backup and restore ----------
function exportTasks() {
  if (!state.tasks.length) return;
  const payload = {
    app: "My ToDo",
    version: 1,
    exportedAt: new Date().toISOString(),
    todos: state.tasks
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `my-todo-backup-${toLocalDateString(new Date())}.json`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
  showToast("バックアップを書き出しました");
}

async function importTasksFromFile() {
  const file = elements.importFileInput.files?.[0];
  if (!file) return;

  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const list = Array.isArray(parsed) ? parsed : parsed?.todos;
    if (!Array.isArray(list)) throw new Error("ToDoの配列がありません");

    const normalized = list.map((item) => normalizeTask(item, true));
    if (normalized.some((task) => task === null)) throw new Error("不正なToDoデータが含まれています");
    if (new Set(normalized.map((task) => task.id)).size !== normalized.length) throw new Error("重複したIDがあります");

    openConfirmDialog({
      title: "バックアップを読み込みますか？",
      message: `現在のデータを置き換え、${normalized.length}件のToDoを読み込みます。`,
      actionLabel: "読み込む",
      action: () => replaceTasksFromImport(normalized)
    });
  } catch (error) {
    console.warn("JSONファイルを読み込めませんでした。", error);
    showToast("読み込みに失敗しました。正しいJSONファイルを選んでください");
  } finally {
    elements.importFileInput.value = "";
  }
}

function replaceTasksFromImport(importedTasks) {
  const previousTasks = [...state.tasks];
  state.tasks = importedTasks;
  persistTasks();
  renderApp();
  showToast(`${importedTasks.length}件を読み込みました`, "元に戻す", () => {
    state.tasks = previousTasks;
    persistTasks();
    renderApp();
    showToast("読み込み前の状態に戻しました");
  });
}

// ---------- Theme ----------
function loadTheme() {
  const stored = safeStorageGet(THEME_KEY);
  state.theme = ["system", "light", "dark"].includes(stored) ? stored : "system";
  applyTheme();
}

function setTheme(theme) {
  if (!["system", "light", "dark"].includes(theme)) return;
  state.theme = theme;
  safeStorageSet(THEME_KEY, theme);
  applyTheme();
  updateThemeControls();
  showToast(`テーマを「${theme === "system" ? "自動" : theme === "light" ? "明るい" : "暗い"}」にしました`);
}

function toggleThemeQuickly() {
  const resolvedDark = document.documentElement.dataset.theme === "dark" ||
    (!document.documentElement.dataset.theme && window.matchMedia("(prefers-color-scheme: dark)").matches);
  setTheme(resolvedDark ? "light" : "dark");
}

function applyTheme() {
  if (state.theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = state.theme;

  const isDark = state.theme === "dark" || (state.theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  themeMeta?.setAttribute("content", isDark ? "#0f1420" : "#f6f8fc");
  if (elements.headerThemeIcon) elements.headerThemeIcon.textContent = isDark ? "☀" : "☾";
  if (elements.headerThemeButton) elements.headerThemeButton.setAttribute("aria-label", isDark ? "明るいテーマに切り替える" : "暗いテーマに切り替える");
}

function updateThemeControls() {
  document.querySelectorAll("[data-theme-choice]").forEach((button) => {
    button.setAttribute("aria-checked", String(button.dataset.themeChoice === state.theme));
  });
}

// ---------- Date and deadline helpers ----------
function updateTodayLabel() {
  const formatter = new Intl.DateTimeFormat("ja-JP", { month: "long", day: "numeric", weekday: "short" });
  elements.todayLabel.textContent = formatter.format(new Date());
}

function getDuePresentation(task) {
  if (task.completed) {
    return { state: "completed", text: task.dueDate ? `完了済み · 締切 ${formatDueDate(task)}` : "完了済み · 締切なし" };
  }
  if (!task.dueDate) return { state: "none", text: "締切なし" };

  const today = toLocalDateString(new Date());
  const tomorrowDate = addDays(startOfLocalDay(new Date()), 1);
  const tomorrow = toLocalDateString(tomorrowDate);

  if (isTaskOverdue(task)) return { state: "overdue", text: `期限切れ · ${formatDueDate(task)}` };
  if (task.dueDate === today) return { state: "today", text: `今日が期限 · ${formatDueDate(task, true)}` };
  if (task.dueDate === tomorrow) return { state: "tomorrow", text: `明日が期限 · ${formatDueDate(task, true)}` };
  return { state: "normal", text: `締切 ${formatDueDate(task)}` };
}

function formatDueDate(task, timeOnlyIfAvailable = false) {
  if (!task.dueDate) return "なし";
  if (timeOnlyIfAvailable && task.dueTime) return task.dueTime;
  if (timeOnlyIfAvailable) return "終日";

  const date = parseLocalDate(task.dueDate);
  const formatted = new Intl.DateTimeFormat("ja-JP", { month: "short", day: "numeric", weekday: "short" }).format(date);
  return task.dueTime ? `${formatted} ${task.dueTime}` : `${formatted} 終日`;
}

function isTaskOverdue(task) {
  if (task.completed || !task.dueDate) return false;
  return getDueTimestamp(task) < Date.now();
}

function getDueTimestamp(task) {
  if (!task.dueDate) return Number.POSITIVE_INFINITY;
  const [hours, minutes] = task.dueTime ? task.dueTime.split(":").map(Number) : [23, 59];
  const date = parseLocalDate(task.dueDate);
  date.setHours(hours, minutes, task.dueTime ? 0 : 59, task.dueTime ? 0 : 999);
  return date.getTime();
}

function taskIsDueThisWeek(task) {
  if (!task.dueDate) return false;
  const today = startOfLocalDay(new Date());
  const weekday = today.getDay();
  const mondayOffset = weekday === 0 ? -6 : 1 - weekday;
  const monday = addDays(today, mondayOffset);
  const sunday = addDays(monday, 6);
  const due = parseLocalDate(task.dueDate);
  return due >= monday && due <= sunday;
}

function parseLocalDate(dateString) {
  const [year, month, day] = dateString.split("-").map(Number);
  return new Date(year, month - 1, day, 12, 0, 0, 0);
}

function toLocalDateString(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function startOfLocalDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0, 0);
}

function addDays(date, amount) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + amount, 12, 0, 0, 0);
}

function addOneMonthClamped(date) {
  const targetMonthStart = new Date(date.getFullYear(), date.getMonth() + 1, 1, 12);
  const lastDay = new Date(targetMonthStart.getFullYear(), targetMonthStart.getMonth() + 1, 0).getDate();
  return new Date(targetMonthStart.getFullYear(), targetMonthStart.getMonth(), Math.min(date.getDate(), lastDay), 12);
}

function isValidDateString(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = parseLocalDate(value);
  return Number.isFinite(date.getTime()) && toLocalDateString(date) === value;
}

function isValidTimeString(value) {
  return typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function isValidIsoDate(value) {
  return typeof value === "string" && Number.isFinite(new Date(value).getTime());
}

// ---------- Swipe, dialogs, toast and misc ----------
function enableSwipeActions(card, taskId) {
  const inner = card.querySelector(".task-card-inner");
  let startX = 0;
  let startY = 0;
  let deltaX = 0;
  let tracking = false;

  card.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "touch" || event.target.closest("button")) return;
    startX = event.clientX;
    startY = event.clientY;
    deltaX = 0;
    tracking = true;
  });
  card.addEventListener("pointermove", (event) => {
    if (!tracking) return;
    const horizontal = event.clientX - startX;
    const vertical = event.clientY - startY;
    if (Math.abs(vertical) > Math.abs(horizontal) && Math.abs(vertical) > 12) {
      tracking = false;
      inner.style.transform = "";
      return;
    }
    deltaX = Math.max(-115, Math.min(115, horizontal));
    inner.style.transform = `translateX(${deltaX}px)`;
  });
  const finishSwipe = () => {
    if (!tracking) return;
    tracking = false;
    inner.style.transform = "";
    if (deltaX > 85) toggleTaskCompletion(taskId);
    else if (deltaX < -85) {
      const task = state.tasks.find((item) => item.id === taskId);
      if (task) confirmDeleteTask(task);
    }
  };
  card.addEventListener("pointerup", finishSwipe);
  card.addEventListener("pointercancel", finishSwipe);
}

function closeOpenTaskMenus(event) {
  if (event?.target.closest?.(".more-button")) return;
  document.querySelectorAll(".task-menu:not([hidden])").forEach((menu) => {
    menu.hidden = true;
    menu.parentElement.querySelector(".more-button")?.setAttribute("aria-expanded", "false");
  });
}

function handleGlobalKeydown(event) {
  if (event.key !== "Escape") return;
  closeOpenTaskMenus();
  if (elements.taskDialog.open) {
    event.preventDefault();
    closeTaskDialog();
  } else if (elements.strongConfirmDialog.open) {
    event.preventDefault();
    elements.strongConfirmDialog.close();
  } else if (elements.confirmDialog.open) {
    event.preventDefault();
    elements.confirmDialog.close("cancel");
  }
}

function showToast(message, actionLabel = "", action = null) {
  window.clearTimeout(state.toastTimer);
  elements.toastMessage.textContent = message;
  elements.toastAction.hidden = !action;
  elements.toastAction.textContent = actionLabel;
  elements.toastAction.onclick = action ? () => {
    action();
    hideToast();
  } : null;
  elements.toast.hidden = false;
  elements.toast.classList.remove("is-showing");
  void elements.toast.offsetWidth;
  elements.toast.classList.add("is-showing");
  state.toastTimer = window.setTimeout(hideToast, action ? 6000 : 3200);
}

function hideToast() {
  window.clearTimeout(state.toastTimer);
  elements.toast.hidden = true;
  elements.toastAction.onclick = null;
}

function handleDialogBackdropClick(event) {
  if (event.target === event.currentTarget) event.currentTarget.close();
}

function updateConnectionStatus() {
  if (!elements.offlineStatus) return;
  const online = navigator.onLine;
  elements.offlineStatus.classList.toggle("is-offline", !online);
  elements.offlineStatus.innerHTML = `<span aria-hidden="true">●</span> ${online ? "オンラインです" : "オフラインでも利用できます"}`;
}

async function registerServiceWorker() {
  if (!("serviceWorker" in navigator) || !/^https?:$/.test(location.protocol)) {
    if (elements.offlineStatus && location.protocol === "file:") {
      elements.offlineStatus.innerHTML = '<span aria-hidden="true">●</span> PWA確認にはローカルサーバーが必要です';
      elements.offlineStatus.classList.add("is-offline");
    }
    return;
  }
  try {
    await navigator.serviceWorker.register("./service-worker.js");
    await navigator.serviceWorker.ready;
    elements.offlineStatus.innerHTML = '<span aria-hidden="true">●</span> オフライン利用の準備ができています';
  } catch (error) {
    console.warn("Service Workerを登録できませんでした。", error);
    elements.offlineStatus.innerHTML = '<span aria-hidden="true">●</span> オフライン準備を完了できませんでした';
    elements.offlineStatus.classList.add("is-offline");
  }
}

function createId() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 11)}`;
}

function truncateForMessage(value, maxLength) {
  return value.length > maxLength ? `${value.slice(0, maxLength - 1)}…` : value;
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes}B`;
  return `${(bytes / 1024).toFixed(1)}KB`;
}
