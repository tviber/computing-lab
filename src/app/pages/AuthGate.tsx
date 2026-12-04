import type { JSX } from "@solidjs/web";
import { Match, Switch } from "solid-js";
import { useAuth } from "../../shared/auth";
import { AppPageLayout } from "../../shared/layout/AppTopbar";
import { Redirect } from "../../shared/ui/AppLink";

export function AuthGate(props: {
  allow: () => boolean;
  eyebrow: string;
  deniedHeading: string;
  deniedClass?: string;
  redirectAnonymous?: boolean;
  children: JSX.Element;
}) {
  const auth = useAuth();
  const redirectAnon = () => props.redirectAnonymous ?? true;
  return (
    <Switch fallback={props.children}>
      <Match when={auth.status === "loading"}>
        <p class="home-loading" role="status">
          正在载入…
        </p>
      </Match>
      <Match when={redirectAnon() && auth.status === "anonymous"}>
        <Redirect replace to="/login" />
      </Match>
      <Match
        when={
          (!redirectAnon() && auth.status === "anonymous") ||
          (auth.status === "authenticated" && !props.allow())
        }
      >
        <AppPageLayout class={props.deniedClass ?? "admin-page"}>
          <main class="not-found" role="status">
            <p class="eyebrow">{props.eyebrow}</p>
            <h1>{props.deniedHeading}</h1>
          </main>
        </AppPageLayout>
      </Match>
    </Switch>
  );
}
