import { createEffect, createMemo, createSignal, Match, Show, Switch, untrack } from "solid-js";
import { api, describeApiError } from "../../shared/api/client";
import { useAuth } from "../../shared/auth";
import { AppPageLayout } from "../../shared/layout/AppTopbar";
import { Redirect } from "../../shared/ui/AppLink";
import { AdminAccountsSection } from "./AdminAccountsSection";
import { CreateAccountForm, ImportPanel } from "./AdminForms";
import type { AdminClass, AdminUser } from "./AdminTypes";
import "./admin.css";

type UsersPayload = { users: AdminUser[]; total: number; page: number; pageSize: number };

const PAGE_SIZE = 50;

export function AdminPage() {
  const auth = useAuth();
  const [classes, setClasses] = createSignal<AdminClass[]>([]);
  const [users, setUsers] = createSignal<AdminUser[]>([]);
  const [error, setError] = createSignal<string | null>(null);
  const [page, setPage] = createSignal(1);
  const [search, setSearch] = createSignal("");
  const [searchInput, setSearchInput] = createSignal("");
  const [jumpPage, setJumpPage] = createSignal("1");
  const [total, setTotal] = createSignal(0);
  const [reloadTick, setReloadTick] = createSignal(0);

  const reload = () => setReloadTick((n) => n + 1);

  const fetchParams = createMemo(() =>
    auth.status === "authenticated" && auth.role === "admin"
      ? { page: page(), search: search(), tick: reloadTick() }
      : null,
  );
  const fetchKey = createMemo(() => {
    const params = fetchParams();
    return params ? `${params.page}\0${params.search}\0${params.tick}` : "";
  });

  createEffect(fetchKey, (key) => {
    if (!key) return;
    const params = untrack(fetchParams);
    if (!params) return;
    let active = true;
    const query = new URLSearchParams({
      page: String(params.page),
      pageSize: String(PAGE_SIZE),
    });
    if (params.search) query.set("search", params.search);
    void api
      .get<{ classes: AdminClass[] }>("/api/admin/classes")
      .then((payload) => {
        if (active) setClasses(payload.classes);
      })
      .catch((caught) => {
        if (active) setError(describeApiError(caught));
      });
    void api
      .get<UsersPayload>(`/api/admin/users?${query.toString()}`)
      .then((payload) => {
        if (!active) return;
        if (payload.users.length === 0 && payload.page > 1) {
          setPage(payload.page - 1);
          return;
        }
        setUsers(payload.users);
        setTotal(payload.total);
        setPage(payload.page);
        setJumpPage(String(payload.page));
      })
      .catch((caught) => {
        if (active) setError(describeApiError(caught));
      });
    return () => {
      active = false;
    };
  });

  const submitSearch = (event: SubmitEvent) => {
    event.preventDefault();
    setError(null);
    setPage(1);
    setSearch(searchInput().trim());
  };

  const clearSearch = () => {
    setError(null);
    setSearchInput("");
    setSearch("");
    setPage(1);
  };

  const pageCount = createMemo(() => Math.max(1, Math.ceil(total() / PAGE_SIZE)));

  const submitPageJump = (event: SubmitEvent) => {
    event.preventDefault();
    const target = Number(jumpPage());
    const count = pageCount();
    if (!Number.isInteger(target) || target < 1 || target > count) {
      setError(`请输入 1 到 ${count} 之间的页码。`);
      return;
    }
    setError(null);
    setPage(target);
  };

  return (
    <Switch
      fallback={
        <AppPageLayout class="admin-page">
          <main aria-labelledby="admin-title" class="page-content profile-main">
            <section class="profile-intro">
              <p class="eyebrow">管理 / ADMIN</p>
              <h1 id="admin-title">账号管理</h1>
              <p>手动注册已关闭。在这里创建账号、批量导入名单并管理账号角色和密码。</p>
            </section>

            <Show when={error()}>
              {(msg) => (
                <p class="auth-error" role="alert">
                  {msg()}
                </p>
              )}
            </Show>

            <div class="admin-grid">
              <section aria-labelledby="create-account-title" class="profile-card">
                <div class="profile-card-heading">
                  <p class="eyebrow">ACCOUNT</p>
                  <h2 id="create-account-title">创建账号</h2>
                </div>
                <CreateAccountForm classes={classes()} onCreated={reload} />
              </section>

              <section aria-labelledby="import-title" class="profile-card">
                <div class="profile-card-heading">
                  <p class="eyebrow">IMPORT</p>
                  <h2 id="import-title">批量导入账号</h2>
                </div>
                <ImportPanel onImported={reload} />
              </section>

              <AdminAccountsSection
                classes={classes()}
                currentUserId={auth.session?.user.id}
                jumpPage={jumpPage()}
                onClearSearch={clearSearch}
                onError={setError}
                onJumpPageInput={setJumpPage}
                onPageChange={setPage}
                onReload={reload}
                onSearchInput={setSearchInput}
                onSubmitPageJump={submitPageJump}
                onSubmitSearch={submitSearch}
                page={page()}
                pageCount={pageCount()}
                search={search()}
                searchInput={searchInput()}
                total={total()}
                users={users()}
              />
            </div>
          </main>
        </AppPageLayout>
      }
    >
      <Match when={auth.status === "loading"}>
        <p class="home-loading" role="status">
          正在载入…
        </p>
      </Match>
      <Match when={auth.status === "anonymous"}>
        <Redirect replace to="/login" />
      </Match>
      <Match when={auth.role !== "admin"}>
        <AppPageLayout class="admin-page">
          <main class="not-found" role="status">
            <p class="eyebrow">管理 / 无权访问</p>
            <h1>只有管理员可以打开管理页面</h1>
          </main>
        </AppPageLayout>
      </Match>
    </Switch>
  );
}
