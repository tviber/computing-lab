import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";
import type { LabId } from "../../shared/lab/labMetadata";
import { FeaturedLabDeck } from "../atlas/FeaturedLabDeck";

export function HomeHero(props: {
  eyebrow: string;
  title: string;
  lede: string;
  note?: string;
  children?: JSX.Element;
  labs?: readonly [LabId, ...LabId[]];
}) {
  return (
    <section aria-labelledby="home-title" class="home-hero">
      <div class="home-hero-copy">
        <p class="eyebrow">{props.eyebrow}</p>
        <h1 id="home-title">{props.title}</h1>
        <p class="home-lede">{props.lede}</p>
        <Show when={props.note}>
          <p class="home-availability">{props.note}</p>
        </Show>
        <Show when={props.children}>
          <div class="home-hero-actions">{props.children}</div>
        </Show>
      </div>
      <div class="home-hero-showcase">
        <FeaturedLabDeck labs={props.labs} />
      </div>
    </section>
  );
}
