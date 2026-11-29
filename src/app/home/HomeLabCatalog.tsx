import type { JSX } from "@solidjs/web";
import { createMemo, createSignal, For, Match, Show, Switch } from "solid-js";
import { LAB_CATEGORY_LABELS, type LabCategory, type LabId } from "../../shared/lab/labMetadata";
import { AppLink } from "../../shared/ui/AppLink";
import { Icon } from "../../shared/ui/Icon";
import { SegmentedPicker } from "../../shared/ui/SegmentedPicker";
import { AtlasPlate } from "../atlas/AtlasPlate";
import { presentHomeCategories } from "./catalog";

export type HomeLabProgress = {
  done: number;
  total: number;
};

export type HomeLabBadge = {
  label: string;
  tone: "hidden" | "scoped";
};

export type HomeLabCatalogItem = {
  id: LabId;
  index: number;
  title: string;
  description: string;
  category: LabCategory;
  progress?: HomeLabProgress | null;
  badge?: HomeLabBadge | null;
  actionLabel?: string;
  lockedMessage?: string;
};

export type HomeLabCatalogProps = {
  labs: readonly HomeLabCatalogItem[];
  hrefFor: (lab: HomeLabCatalogItem) => string | null | undefined;
  onNavigate?: (lab: HomeLabCatalogItem) => void;
  loading?: boolean;
  loadingMessage?: JSX.Element;
  emptyMessage?: JSX.Element;
  gridClass?: string;
};

function StageProgress(props: HomeLabProgress) {
  const percentage = () => `${(props.done / Math.max(props.total, 1)) * 100}%`;
  return (
    <div class="progress-block">
      <div
        aria-label={`已完成 ${props.done} / ${props.total} 关`}
        aria-valuemax={props.total}
        aria-valuemin={0}
        aria-valuenow={props.done}
        class="progress-track"
        role="progressbar"
      >
        <span class="progress-fill" style={{ width: percentage() }} />
      </div>
    </div>
  );
}

function LabCard(props: {
  lab: HomeLabCatalogItem;
  hrefFor: HomeLabCatalogProps["hrefFor"];
  onNavigate?: HomeLabCatalogProps["onNavigate"];
}) {
  const href = () => props.hrefFor(props.lab);
  const completed = () =>
    Boolean(props.lab.progress && props.lab.progress.done >= props.lab.progress.total);

  return (
    <article
      class={`lab-card${href() ? " is-interactive" : ""}`}
      data-category={props.lab.category}
    >
      <AtlasPlate labId={props.lab.id} />
      <div class="lab-card-topline">
        <div class="lab-card-meta">
          <span class="lab-card-index">{String(props.lab.index).padStart(2, "0")}</span>
          <span aria-hidden="true" class="topic-dot" />
          <span class="category-label">{LAB_CATEGORY_LABELS[props.lab.category]}</span>
        </div>
        <Show
          fallback={
            <Show when={props.lab.progress}>
              {(progress) => (
                <span
                  class={`lab-card-badge${
                    completed() ? " is-done" : progress().done > 0 ? " is-progress" : ""
                  }`}
                >
                  <Show fallback={`${progress().done} / ${progress().total} 关`} when={completed()}>
                    <Icon name="check" size={11} /> 已通关
                  </Show>
                </span>
              )}
            </Show>
          }
          when={props.lab.badge}
        >
          {(badge) => <span class={`lab-card-badge is-${badge().tone}`}>{badge().label}</span>}
        </Show>
      </div>
      <h2>{props.lab.title}</h2>
      <p class="lab-card-desc">{props.lab.description}</p>
      <div class="lab-card-footer">
        <Show when={props.lab.progress}>
          {(progress) => <StageProgress done={progress().done} total={progress().total} />}
        </Show>
        <Show
          fallback={<p class="lab-card-locked">{props.lab.lockedMessage ?? "暂时无法进入。"}</p>}
          when={href()}
        >
          {(target) => (
            <AppLink
              class="lab-card-action"
              href={target()}
              onClick={() => props.onNavigate?.(props.lab)}
            >
              <span>{props.lab.actionLabel ?? "进入实验"}</span>
              <Icon name="arrow-right" size={14} />
            </AppLink>
          )}
        </Show>
      </div>
    </article>
  );
}

export function HomeLabCatalog(props: HomeLabCatalogProps) {
  const [activeCategory, setActiveCategory] = createSignal<LabCategory | "all">("all");
  const presentCategories = createMemo(() => presentHomeCategories(props.labs));
  const effectiveCategory = createMemo(() =>
    activeCategory() !== "all" && presentCategories().includes(activeCategory() as LabCategory)
      ? activeCategory()
      : "all",
  );
  const displayedLabs = createMemo(() =>
    effectiveCategory() === "all"
      ? props.labs
      : props.labs.filter((lab) => lab.category === effectiveCategory()),
  );

  return (
    <>
      <Show when={!props.loading && presentCategories().length > 1}>
        <SegmentedPicker
          class="home-filter-bar"
          itemClass="home-filter-pill"
          label="按主题筛选"
          onChange={setActiveCategory}
          options={[
            {
              value: "all" as LabCategory | "all",
              label: (
                <>
                  全部
                  <span class="home-filter-count">{props.labs.length}</span>
                </>
              ),
            },
            ...presentCategories().map((category) => ({
              value: category as LabCategory | "all",
              label: (
                <>
                  <span aria-hidden="true" class="topic-dot" />
                  {LAB_CATEGORY_LABELS[category]}
                  <span class="home-filter-count">
                    {props.labs.filter((lab) => lab.category === category).length}
                  </span>
                </>
              ),
              data: { "data-category": category },
            })),
          ]}
          value={effectiveCategory()}
        />
      </Show>

      <div class={`lab-card-grid lab-catalog-grid${props.gridClass ? ` ${props.gridClass}` : ""}`}>
        <For each={displayedLabs()}>
          {(lab) => <LabCard hrefFor={props.hrefFor} lab={lab} onNavigate={props.onNavigate} />}
        </For>
      </div>

      <Switch>
        <Match when={props.loading}>
          <p class="home-status" role="status">
            {props.loadingMessage ?? "正在载入实验目录…"}
          </p>
        </Match>
        <Match when={props.labs.length === 0}>
          <p class="home-empty">{props.emptyMessage ?? "当前没有可见的实验。"}</p>
        </Match>
      </Switch>
    </>
  );
}
