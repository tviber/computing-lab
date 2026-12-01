import { Button } from "@ui-sdk/solid/button";
import { createMemo, createSignal, For, Show } from "solid-js";
import { api, describeApiError } from "../../shared/api/client";
import { isStaffRole } from "../../shared/auth";
import { Hint, HintButton } from "../../shared/ui/Hint";
import { Icon } from "../../shared/ui/Icon";
import { AdminConfirmDialog } from "./AdminConfirmDialog";
import type { AdminClass, AdminUser } from "./AdminTypes";

type DeleteTarget = {
  label: string;
  description: string;
  endpoint: string;
};

export type AdminAccountsSectionProps = {
  classes: AdminClass[];
  users: AdminUser[];
  total: number;
  page: number;
  pageCount: number;
  search: string;
  searchInput: string;
  jumpPage: string;
  currentUserId: string | undefined;
  onSearchInput: (value: string) => void;
  onSubmitSearch: (event: SubmitEvent) => void;
  onClearSearch: () => void;
  onPageChange: (page: number) => void;
  onJumpPageInput: (value: string) => void;
  onSubmitPageJump: (event: SubmitEvent) => void;
  onReload: () => void;
  onError: (message: string | null) => void;
};

export function AdminAccountsSection(props: AdminAccountsSectionProps) {
  const [busy, setBusy] = createSignal(false);
  const [resetTarget, setResetTarget] = createSignal<string | null>(null);
  const [resetPassword, setResetPassword] = createSignal("");
  const [deleteTarget, setDeleteTarget] = createSignal<DeleteTarget | null>(null);

  const run = async (action: () => Promise<unknown>) => {
    props.onError(null);
    setBusy(true);
    try {
      await action();
      props.onReload();
    } catch (caught) {
      props.onError(describeApiError(caught));
    } finally {
      setBusy(false);
    }
  };

  const cancelReset = () => {
    setResetTarget(null);
    setResetPassword("");
  };

  const submitReset = (user: AdminUser) => {
    const password = resetPassword();
    void run(async () => {
      await api.put(`/api/admin/users/${user.id}/password`, { password });
      setResetTarget(null);
      setResetPassword("");
    });
  };

  const confirmDelete = async () => {
    const target = deleteTarget();
    if (!target) return;
    props.onError(null);
    await api.del(target.endpoint);
    setDeleteTarget(null);
    props.onReload();
  };

  return (
    <section aria-labelledby="users-title" class="profile-card admin-users-card">
      <div class="profile-card-heading">
        <p class="eyebrow">USERS</p>
        <h2 id="users-title">
          {props.search ? "搜索结果" : "全部账号"}（{props.total}）
        </h2>
      </div>
      <div class="admin-users-toolbar">
        <form aria-label="搜索账号" class="admin-search-form" onSubmit={props.onSubmitSearch}>
          <label class="admin-search-field">
            搜索学号或姓名
            <input
              aria-label="搜索学号或姓名"
              onInput={(e) => props.onSearchInput(e.currentTarget.value)}
              placeholder="输入学号或姓名"
              type="search"
              value={props.searchInput}
            />
          </label>
          <span class="admin-search-actions">
            <Button class="button button-primary admin-inline-button" type="submit">
              搜索
            </Button>
            <Button
              class="button button-ghost admin-inline-button"
              disabled={!props.search && !props.searchInput}
              onClick={props.onClearSearch}
              type="button"
            >
              清除
            </Button>
          </span>
        </form>
      </div>
      <div aria-label="账号列表" class="admin-account-table-scroll" role="region" tabindex={0}>
        <table class="admin-table admin-users-table">
          <colgroup>
            <col style={{ width: "15%" }} />
            <col style={{ width: "14%" }} />
            <col style={{ width: "17%" }} />
            <col style={{ width: "36%" }} />
            <col style={{ width: "18%" }} />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">学号</th>
              <th scope="col">姓名</th>
              <th scope="col">角色</th>
              <th scope="col">班级</th>
              <th scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            <For each={props.users} keyed={(item) => item.id}>
              {(user) => {
                const isSelf = () => user().id === props.currentUserId;
                const minPasswordLen = () => (isStaffRole(user().role) ? 8 : 4);
                const availableClasses = createMemo(() =>
                  props.classes.filter(
                    (klass) => !user().classes.some((m) => m.classId === klass.id),
                  ),
                );
                return (
                  <tr>
                    <td>{user().studentNo}</td>
                    <td>{user().name}</td>
                    <td>
                      <Hint
                        as="span"
                        class="ui-hint-anchor"
                        content={isSelf() ? "不能修改自己的角色" : "管理员角色不能在此设置"}
                        tabindex={isSelf() ? 0 : -1}
                      >
                        <select
                          aria-label={`${user().name} 的角色`}
                          class="field-select-native admin-table-select"
                          disabled={busy() || isSelf()}
                          onChange={(e) =>
                            void run(() =>
                              api.put(`/api/admin/users/${user().id}/role`, {
                                role: e.currentTarget.value,
                              }),
                            )
                          }
                          value={user().role}
                        >
                          <option value="user">学生</option>
                          <option value="teacher">教师</option>
                          <option disabled value="admin">
                            管理员
                          </option>
                        </select>
                      </Hint>
                    </td>
                    <td>
                      <span class="admin-class-chips">
                        <Show when={user().classes.length === 0}>{"—"}</Show>
                        <For each={user().classes} keyed={(m) => m.classId}>
                          {(m) => (
                            <span class="admin-class-chip">
                              {m().className}
                              <HintButton
                                aria-label={`把 ${user().name} 移出 ${m().className}`}
                                class="admin-chip-remove"
                                disabled={busy()}
                                hint="移出该班级"
                                onClick={() =>
                                  void run(() =>
                                    api.del(
                                      `/api/admin/classes/${m().classId}/members/${user().id}`,
                                    ),
                                  )
                                }
                                type="button"
                              >
                                <Icon name="x" size={12} />
                              </HintButton>
                            </span>
                          )}
                        </For>
                        <Show when={availableClasses().length > 0}>
                          <select
                            aria-label={`把 ${user().name} 加入班级`}
                            class="field-select-native admin-table-select"
                            disabled={busy()}
                            onChange={(e) => {
                              const classId = e.currentTarget.value;
                              e.currentTarget.value = "";
                              if (classId) {
                                void run(() =>
                                  api.put(`/api/admin/classes/${classId}/members/${user().id}`),
                                );
                              }
                            }}
                            value=""
                          >
                            <option value="">＋ 加入班级</option>
                            <For each={availableClasses()} keyed={(c) => c.id}>
                              {(klass) => <option value={klass().id}>{klass().name}</option>}
                            </For>
                          </select>
                        </Show>
                      </span>
                    </td>
                    <td>
                      <Show
                        fallback={
                          <span class="admin-actions">
                            <HintButton
                              class="button button-ghost admin-inline-button"
                              disabled={busy() || isSelf()}
                              focusableWhenDisabled
                              hint={
                                isSelf()
                                  ? "请在个人设置里修改自己的密码"
                                  : "重置该账号的密码，其登录会话将失效"
                              }
                              onClick={() => setResetTarget(user().id)}
                              type="button"
                            >
                              重置密码
                            </HintButton>
                            <HintButton
                              class="button button-ghost admin-inline-button admin-danger"
                              disabled={busy() || isSelf()}
                              focusableWhenDisabled
                              hint={isSelf() ? "不能删除自己的账号" : "删除该账号及其全部数据"}
                              onClick={() =>
                                setDeleteTarget({
                                  label: `账号「${user().name}」`,
                                  description: `删除后，${user().studentNo} 的班级关系、登录会话和做题记录都会被一并删除。`,
                                  endpoint: `/api/admin/users/${user().id}`,
                                })
                              }
                              type="button"
                            >
                              删除
                            </HintButton>
                          </span>
                        }
                        when={resetTarget() === user().id}
                      >
                        <form
                          class="admin-reset-form"
                          onSubmit={(event) => {
                            event.preventDefault();
                            if (!busy() && resetPassword().length >= minPasswordLen()) {
                              submitReset(user());
                            }
                          }}
                        >
                          <input
                            aria-label={`${user().name} 的新密码`}
                            autocomplete="new-password"
                            class="admin-reset-input"
                            disabled={busy()}
                            onInput={(e) => setResetPassword(e.currentTarget.value)}
                            onKeyDown={(event) => {
                              if (
                                event.key === "Escape" &&
                                !event.isComposing &&
                                event.keyCode !== 229
                              ) {
                                cancelReset();
                              }
                            }}
                            placeholder={`新密码（至少 ${minPasswordLen()} 位）`}
                            type="password"
                            value={resetPassword()}
                          />
                          <Button
                            class="button button-ghost admin-inline-button"
                            disabled={busy() || resetPassword().length < minPasswordLen()}
                            type="submit"
                          >
                            确定
                          </Button>
                          <Button
                            class="button button-ghost admin-inline-button"
                            disabled={busy()}
                            onClick={cancelReset}
                            type="button"
                          >
                            取消
                          </Button>
                        </form>
                      </Show>
                    </td>
                  </tr>
                );
              }}
            </For>
            <Show when={props.users.length === 0}>
              <tr>
                <td colspan={5}>
                  {props.search ? "没有匹配的账号，请更换学号或姓名搜索。" : "还没有账号。"}
                </td>
              </tr>
            </Show>
          </tbody>
        </table>
      </div>
      <div class="admin-pagination">
        <span class="admin-pagination-info">
          共 {props.total} 个账号 · 第 {props.page} / {props.pageCount} 页
        </span>
        <Button
          class="button button-ghost admin-inline-button"
          disabled={busy() || props.page <= 1}
          onClick={() => props.onPageChange(Math.max(1, props.page - 1))}
          type="button"
        >
          上一页
        </Button>
        <Button
          class="button button-ghost admin-inline-button"
          disabled={busy() || props.page >= props.pageCount}
          onClick={() => props.onPageChange(props.page + 1)}
          type="button"
        >
          下一页
        </Button>
        <form aria-label="跳转页码" class="admin-pagination-jump" onSubmit={props.onSubmitPageJump}>
          <label for="admin-page-jump">跳到</label>
          <input
            aria-label="跳转页码"
            class="admin-page-jump-input"
            id="admin-page-jump"
            inputmode="numeric"
            max={props.pageCount}
            min={1}
            onInput={(e) => props.onJumpPageInput(e.currentTarget.value)}
            type="number"
            value={props.jumpPage}
          />
          <Button
            class="button button-ghost admin-inline-button"
            disabled={busy() || props.pageCount <= 1}
            type="submit"
          >
            跳转
          </Button>
        </form>
      </div>
      <Show when={deleteTarget()}>
        {(target) => (
          <AdminConfirmDialog
            confirmLabel="确认删除"
            description={target().description}
            onCancel={() => setDeleteTarget(null)}
            onConfirm={confirmDelete}
            pendingLabel="删除中…"
            title={`确定删除${target().label}？`}
          />
        )}
      </Show>
    </section>
  );
}
